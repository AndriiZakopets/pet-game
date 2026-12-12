// The shell over a fake `fetch`: which Google APIs it calls, in which order, and what it logs.
import { describe, expect, it } from "vitest";
import { createGuard } from "./index.ts";

interface Call {
  readonly method: string;
  readonly url: string;
}

function event(body: unknown): unknown {
  const data = Buffer.from(JSON.stringify(body), "utf8").toString("base64");
  return { data: { message: { data, attributes: { schemaVersion: "1.0" } } } };
}

function notification(budgetDisplayName: string, costAmount: number, budgetAmount: number): unknown {
  return {
    budgetDisplayName,
    costAmount,
    budgetAmount,
    currencyCode: "USD",
    costIntervalStart: "2026-12-01T08:00:00Z",
  };
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fake Google: every project bills, the guard holds the detach permission, Firestore answers `firestoreStatus`. */
function fakeGoogle(firestoreStatus = 200) {
  const calls: Call[] = [];
  const lines: Record<string, unknown>[] = [];
  const fetch = (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? "GET";
    calls.push({ method, url });
    if (url.includes("/service-accounts/default/token")) return Promise.resolve(json({ access_token: "t" }));
    if (url.includes("/billingInfo") && method === "GET") return Promise.resolve(json({ billingEnabled: true }));
    if (url.includes(":testIamPermissions"))
      return Promise.resolve(json({ permissions: ["resourcemanager.projects.deleteBillingAssignment"] }));
    if (url.includes("firestore.googleapis.com")) return Promise.resolve(json({}, firestoreStatus));
    if (url.includes("/billingInfo") && method === "PUT") return Promise.resolve(json({}));
    return Promise.resolve(json({ error: "unexpected" }, 500));
  };
  return { calls, lines, fetch, log: (line: Record<string, unknown>) => lines.push(line) };
}

const env = { PROD_PROJECT: "pg-prod", NONPROD_PROJECT: "pg-nonprod" };
const now = () => new Date("2026-12-11T10:00:00Z");
const google = (calls: readonly Call[]) => calls.filter((c) => !c.url.includes("metadata.google.internal"));

describe("budgetGuard shell", () => {
  it("while SIMULATE_DEACTIVATION is unset, sends no billing PUT and checks nonprod, then prod (G3, G4)", async () => {
    const g = fakeGoogle();
    await createGuard({ fetch: g.fetch, log: g.log, env, now })(event(notification("infra-total", 10, 10)));
    expect(google(g.calls)).toEqual([
      { method: "GET", url: "https://cloudbilling.googleapis.com/v1/projects/pg-nonprod/billingInfo" },
      { method: "POST", url: "https://cloudresourcemanager.googleapis.com/v1/projects/pg-nonprod:testIamPermissions" },
      { method: "GET", url: "https://cloudbilling.googleapis.com/v1/projects/pg-prod/billingInfo" },
      { method: "POST", url: "https://cloudresourcemanager.googleapis.com/v1/projects/pg-prod:testIamPermissions" },
    ]);
    expect(g.calls.some((c) => c.method === "PUT")).toBe(false);
    const errors = g.lines.filter((l) => l["severity"] === "ERROR");
    expect(errors.map((l) => [l["project"], l["simulated"], l["holdsDetachPermission"]])).toEqual([
      ["pg-nonprod", true, true],
      ["pg-prod", true, true],
    ]);
  });

  it("detaches billing, nonprod first, only when SIMULATE_DEACTIVATION is exactly false", async () => {
    const g = fakeGoogle();
    await createGuard({ fetch: g.fetch, log: g.log, env: { ...env, SIMULATE_DEACTIVATION: "false" }, now })(
      event(notification("infra-total", 10, 10)),
    );
    expect(google(g.calls).filter((c) => c.method === "PUT")).toEqual([
      { method: "PUT", url: "https://cloudbilling.googleapis.com/v1/projects/pg-nonprod/billingInfo" },
      { method: "PUT", url: "https://cloudbilling.googleapis.com/v1/projects/pg-prod/billingInfo" },
    ]);
  });

  it("sets the brake once and reports it (G1, G7)", async () => {
    const g = fakeGoogle();
    await createGuard({ fetch: g.fetch, log: g.log, env, now })(event(notification("nonprod", 1.5, 1.5)));
    expect(google(g.calls)).toEqual([
      {
        method: "POST",
        url: "https://firestore.googleapis.com/v1/projects/pg-nonprod/databases/(default)/documents/ops?documentId=brake",
      },
    ]);
    expect(g.lines.filter((l) => l["severity"] === "ERROR").map((l) => l["message"])).toEqual([
      "cost brake on in pg-nonprod: nonprod reached its budget; only the owner lifts it (delete ops/brake)",
    ]);
  });

  it("logs 'already set' and no ERROR when the brake exists (Firestore 409)", async () => {
    const g = fakeGoogle(409);
    await createGuard({ fetch: g.fetch, log: g.log, env, now })(event(notification("prod", 7, 7)));
    expect(g.lines.some((l) => l["message"] === "ops/brake already set")).toBe(true);
    expect(g.lines.some((l) => l["severity"] === "ERROR")).toBe(false);
  });

  it("calls nothing for a message below its budget or one that does not decode (G5)", async () => {
    const g = fakeGoogle();
    const guard = createGuard({ fetch: g.fetch, log: g.log, env, now });
    await guard(event(notification("prod", 3, 7)));
    await guard({ data: { message: { data: "not base64!" } } });
    expect(g.calls).toEqual([]);
    expect(g.lines.map((l) => l["message"])).toEqual([
      "prod below its budget (3 of 7)",
      "ignored a message: not a JSON object",
    ]);
  });

  it("names the received argument's keys, never its values, when it ignores a message (#143)", async () => {
    const g = fakeGoogle();
    const data = Buffer.from(JSON.stringify(notification("prod", 7, 7)), "utf8").toString("base64");
    // The legacy `event` signature passes the bare Pub/Sub message instead of the CloudEvent.
    await createGuard({ fetch: g.fetch, log: g.log, env, now })({ data, attributes: { budgetId: "b-1" } });
    expect(g.calls).toEqual([]);
    expect(g.lines).toEqual([
      {
        severity: "WARNING",
        message: "ignored a message: not a JSON object",
        component: "budget-guard",
        receivedType: "object",
        receivedKeys: ["attributes", "data"],
      },
    ]);
    expect(JSON.stringify(g.lines)).not.toContain(data);
  });

  it("throws on a failed Firestore write, so Eventarc delivers the message again", async () => {
    const g = fakeGoogle(503);
    await expect(
      createGuard({ fetch: g.fetch, log: g.log, env, now })(event(notification("prod", 7, 7))),
    ).rejects.toThrow(/set ops\/brake in pg-prod: 503/);
  });
});
