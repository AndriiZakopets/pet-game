import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  type GuardConfig,
  KILL_SWITCH_BUDGET,
  decide,
  decodeMessage,
  describeShape,
  detachStep,
  flagFields,
  parseNotification,
  reportedError,
  simulateDeactivation,
} from "./guard.ts";

const config: GuardConfig = { prodProject: "pg-prod", nonprodProject: "pg-nonprod", simulate: true };

function notification(budgetDisplayName: string, costAmount: number, budgetAmount: number, extra = {}): unknown {
  return {
    budgetDisplayName,
    costAmount,
    budgetAmount,
    currencyCode: "USD",
    costIntervalStart: "2026-12-01T08:00:00Z",
    budgetAmountType: "SPECIFIED_AMOUNT",
    ...extra,
  };
}

function decided(raw: unknown, c: GuardConfig = config) {
  const parsed = parseNotification(raw);
  if ("error" in parsed) throw new Error(parsed.error);
  return decide(parsed, c);
}

describe("simulateDeactivation", () => {
  it("stays on unless the value is exactly `false`", () => {
    expect(simulateDeactivation(undefined)).toBe(true);
    expect(simulateDeactivation("")).toBe(true);
    expect(simulateDeactivation("true")).toBe(true);
    expect(simulateDeactivation("FALSE")).toBe(true);
    expect(simulateDeactivation("0")).toBe(true);
    expect(simulateDeactivation("false")).toBe(false);
  });
});

describe("parseNotification", () => {
  it("reads the fields of a budget notification (schema 1.0)", () => {
    expect(parseNotification(notification("prod", 7.01, 7))).toEqual({
      budgetDisplayName: "prod",
      costAmount: 7.01,
      budgetAmount: 7,
      currencyCode: "USD",
      costIntervalStart: "2026-12-01T08:00:00Z",
    });
  });

  it("rejects a notification without a name or amounts", () => {
    expect(parseNotification(null)).toHaveProperty("error");
    expect(parseNotification([])).toHaveProperty("error");
    expect(parseNotification({ costAmount: 1, budgetAmount: 1 })).toHaveProperty("error");
    expect(parseNotification(notification("prod", Number.NaN, 7))).toHaveProperty("error");
    expect(parseNotification(notification("prod", 1, 7, { budgetAmount: "7" }))).toHaveProperty("error");
    expect(parseNotification(notification("prod", 1, 0))).toHaveProperty("error");
  });

  test.prop([fc.anything()])("never throws, whatever arrives", (raw) => {
    const parsed = parseNotification(raw);
    expect("error" in parsed || typeof parsed.budgetDisplayName === "string").toBe(true);
  });
});

describe("decide", () => {
  it("sets the brake in a project that reaches its budget (G1)", () => {
    expect(decided(notification("prod", 7, 7)).action).toEqual({ kind: "brake", project: "pg-prod", budget: "prod" });
    expect(decided(notification("nonprod", 1.6, 1.5)).action).toEqual({
      kind: "brake",
      project: "pg-nonprod",
      budget: "nonprod",
    });
  });

  it("sets the Cloud Run spend cap in a project that reaches its Cloud Run budget (G2)", () => {
    expect(decided(notification("prod-cloud-run", 1, 1)).action).toEqual({
      kind: "cloud-run-cap",
      project: "pg-prod",
      budget: "prod-cloud-run",
    });
    expect(decided(notification("nonprod-cloud-run", 0.5, 0.5)).action).toEqual({
      kind: "cloud-run-cap",
      project: "pg-nonprod",
      budget: "nonprod-cloud-run",
    });
  });

  it("detaches billing from nonprod first, then prod, at G (G3)", () => {
    expect(decided(notification(KILL_SWITCH_BUDGET, 10, 10)).action).toEqual({
      kind: "detach-billing",
      projects: ["pg-nonprod", "pg-prod"],
      simulate: true,
    });
    expect(decided(notification(KILL_SWITCH_BUDGET, 10.5, 10), { ...config, simulate: false }).action).toEqual({
      kind: "detach-billing",
      projects: ["pg-nonprod", "pg-prod"],
      simulate: false,
    });
  });

  it("does nothing below the budget, for a forecast or for an unknown budget (G5)", () => {
    const below = decided(notification("prod", 6.99, 7));
    expect(below.action).toBeNull();
    expect(below.reason).toMatch(/below/);
    // A forecast at 100 % comes with the actual cost still below: it must not act.
    expect(decided(notification(KILL_SWITCH_BUDGET, 4, 10, { forecastThresholdExceeded: 1 })).action).toBeNull();
    const unknown = decided(notification("someone-else", 100, 1));
    expect(unknown.action).toBeNull();
    expect(unknown.reason).toMatch(/not a guarded budget/);
    // Names that are keys of every object never count as an environment.
    for (const name of ["toString", "constructor", "__proto__", "hasOwnProperty-cloud-run"])
      expect(decided(notification(name, 100, 1)).action).toBeNull();
  });

  test.prop([
    fc.constantFrom("prod", "nonprod", "prod-cloud-run", "nonprod-cloud-run", KILL_SWITCH_BUDGET, "other"),
    fc.double({ min: 0, max: 1_000, noNaN: true }),
    fc.double({ min: 0.01, max: 1_000, noNaN: true }),
  ])("acts only when the actual cost reaches the budget", (name, cost, amount) => {
    const { action } = decided(notification(name, cost, amount));
    if (cost < amount || name === "other") expect(action).toBeNull();
    else expect(action).not.toBeNull();
  });
});

describe("flagFields", () => {
  it("records why and when a flag was set, as Firestore fields", () => {
    const parsed = parseNotification(notification("prod", 7.2, 7));
    if ("error" in parsed) throw new Error(parsed.error);
    expect(flagFields(parsed, new Date("2026-12-11T10:00:00Z"))).toEqual({
      on: { booleanValue: true },
      since: { timestampValue: "2026-12-11T10:00:00.000Z" },
      budget: { stringValue: "prod" },
      costAmount: { doubleValue: 7.2 },
      budgetAmount: { doubleValue: 7 },
      currencyCode: { stringValue: "USD" },
      costIntervalStart: { stringValue: "2026-12-01T08:00:00Z" },
    });
  });
});

describe("reportedError", () => {
  it("is an ERROR line Error Reporting picks up, so it sends an email (G7)", () => {
    expect(reportedError("cost brake on", { project: "pg-prod" })).toEqual({
      severity: "ERROR",
      "@type": "type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent",
      serviceContext: { service: "budget-guard" },
      message: "cost brake on",
      component: "budget-guard",
      project: "pg-prod",
    });
  });
});

describe("detachStep", () => {
  it("skips a project whose billing is already off (G3)", () => {
    expect(detachStep(false, true)).toBe("skip");
    expect(detachStep(false, false)).toBe("skip");
  });

  it("only checks the permission while simulating, and detaches when armed (G4)", () => {
    expect(detachStep(true, true)).toBe("check-permission");
    expect(detachStep(true, false)).toBe("detach");
  });
});

const wrap = (data: unknown): unknown => ({ data: { message: { data, attributes: { schemaVersion: "1.0" } } } });
const encode = (text: string): string => Buffer.from(text, "utf8").toString("base64");

describe("decodeMessage", () => {
  it("decodes a schema 1.0 notification from Eventarc's messagePublished event", () => {
    const n = {
      budgetDisplayName: "infra-total",
      alertThresholdExceeded: 1.0,
      costAmount: 10.02,
      costIntervalStart: "2026-12-01T08:00:00Z",
      budgetAmount: 10,
      budgetAmountType: "SPECIFIED_AMOUNT",
      currencyCode: "USD",
    };
    const decoded = decodeMessage(wrap(encode(JSON.stringify(n))));
    expect(decoded).toEqual(n);
    expect(parseNotification(decoded)).toMatchObject({ budgetDisplayName: "infra-total", costAmount: 10.02 });
  });

  it("is undefined when the event, its message or its data is missing", () => {
    expect(decodeMessage(undefined)).toBeUndefined();
    expect(decodeMessage({})).toBeUndefined();
    expect(decodeMessage({ data: {} })).toBeUndefined();
    expect(decodeMessage({ data: { message: {} } })).toBeUndefined();
    expect(decodeMessage(wrap(""))).toBeUndefined();
    expect(decodeMessage(wrap(42))).toBeUndefined();
  });

  it("is undefined for data that is not base64 or not JSON", () => {
    expect(decodeMessage(wrap("not base64!"))).toBeUndefined();
    expect(decodeMessage(wrap(encode("{not json")))).toBeUndefined();
  });

  it("decodes the CloudEvent the Functions Framework builds from Eventarc's binary-mode request", () => {
    // `cloudevent` signature: the ce-* headers become the attributes, the JSON body becomes `data`.
    const n = { budgetDisplayName: "nonprod", costAmount: 1.5, budgetAmount: 1.5 };
    const data = encode(JSON.stringify(n));
    const cloudEvent = {
      specversion: "1.0",
      type: "google.cloud.pubsub.topic.v1.messagePublished",
      source: "//pubsub.googleapis.com/projects/pg-prod/topics/budget-alerts",
      id: "1",
      time: "2026-12-12T10:00:00Z",
      datacontenttype: "application/json",
      data: {
        message: {
          attributes: { schemaVersion: "1.0", budgetId: "test" },
          data,
          messageId: "1",
          message_id: "1",
          publishTime: "2026-12-12T10:00:00Z",
          publish_time: "2026-12-12T10:00:00Z",
        },
        subscription: "projects/pg-prod/subscriptions/eventarc-sub",
      },
    };
    expect(decodeMessage(cloudEvent)).toEqual(n);
  });

  it("is undefined for the legacy `event` signature's first argument, the bare Pub/Sub message (#143)", () => {
    // What the guard got on 2026-12-12 before it registered as a CloudEvent function.
    const data = encode(JSON.stringify({ budgetDisplayName: "nonprod", costAmount: 1.5, budgetAmount: 1.5 }));
    expect(decodeMessage({ "@type": "type.googleapis.com/google.pubsub.v1.PubsubMessage", data, attributes: {} })).toBe(
      undefined,
    );
  });

  test.prop([fc.anything()])("never throws, whatever arrives", (event) => {
    expect(() => decodeMessage(event)).not.toThrow();
    expect(() => decodeMessage(wrap(event))).not.toThrow();
  });

  test.prop([fc.string()])("never throws on any string as data", (data) => {
    expect(() => decodeMessage(wrap(data))).not.toThrow();
  });
});

describe("describeShape", () => {
  it("names the top-level keys and those of `data`, sorted, never a value", () => {
    const secret = encode(JSON.stringify({ budgetDisplayName: "prod" }));
    const shape = describeShape({ data: secret, attributes: { budgetId: "b-1" }, "@type": "t" });
    expect(shape).toEqual({ receivedType: "object", receivedKeys: ["@type", "attributes", "data"] });
    expect(JSON.stringify(shape)).not.toContain(secret);
    expect(JSON.stringify(shape)).not.toContain("b-1");
    expect(describeShape({ id: "1", data: { subscription: "s", message: {} } })).toEqual({
      receivedType: "object",
      receivedKeys: ["data", "id"],
      dataKeys: ["message", "subscription"],
    });
  });

  it("names only the type of anything that is not an object", () => {
    expect(describeShape(undefined)).toEqual({ receivedType: "undefined" });
    expect(describeShape(null)).toEqual({ receivedType: "null" });
    expect(describeShape([1, 2])).toEqual({ receivedType: "array" });
    expect(describeShape("text")).toEqual({ receivedType: "string" });
  });

  test.prop([fc.anything()])("never throws", (value) => {
    expect(() => describeShape(value)).not.toThrow();
  });
});
