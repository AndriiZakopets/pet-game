import { describe, expect, it } from "vitest";
import raw from "../firebase.json?raw";

// Firebase Hosting serves the shell in every environment with these headers (ADR-0013 →
// Hardening). The pipelines (#141) deploy this file; the connect-src hosts are the standard pool's
// run.app URLs and the realtime VMs' hostnames (ADR-0007, ADR-0011).
interface Header {
  readonly key: string;
  readonly value: string;
}

function isHeader(value: unknown): value is Header {
  return (
    typeof value === "object" &&
    value !== null &&
    "key" in value &&
    typeof value.key === "string" &&
    "value" in value &&
    typeof value.value === "string"
  );
}

/** The headers firebase.json sets for `"source": "**"`, or none. */
function headersForEveryPath(config: unknown): Header[] {
  if (typeof config !== "object" || config === null || !("hosting" in config)) return [];
  const hosting: unknown = config.hosting;
  if (typeof hosting !== "object" || hosting === null || !("headers" in hosting) || !Array.isArray(hosting.headers))
    return [];
  const rules: unknown[] = hosting.headers;
  for (const rule of rules) {
    if (
      typeof rule === "object" &&
      rule !== null &&
      "source" in rule &&
      rule.source === "**" &&
      "headers" in rule &&
      Array.isArray(rule.headers)
    ) {
      const headers: unknown[] = rule.headers;
      return headers.filter(isHeader);
    }
  }
  return [];
}

const everyPath = headersForEveryPath(JSON.parse(raw));
const header = (key: string): string | undefined => everyPath.find((h) => h.key === key)?.value;
const csp = new Map(
  (header("Content-Security-Policy") ?? "")
    .split(";")
    .map((directive) => directive.trim().split(/\s+/))
    .filter((parts) => parts[0] !== "")
    .map(([name = "", ...values]) => [name, values]),
);

describe("firebase.json security headers", () => {
  it("sets HSTS, nosniff and no-referrer on every path", () => {
    expect(header("Strict-Transport-Security")).toMatch(/^max-age=\d{8,}/);
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("Referrer-Policy")).toBe("no-referrer");
  });

  it("forbids framing and plugins and allows scripts only from the site itself", () => {
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("script-src")).toEqual(["'self'"]);
    expect(csp.get("default-src")).toEqual(["'self'"]);
  });

  it("lets the shell reach only the room servers", () => {
    expect(csp.get("connect-src")).toEqual([
      "'self'",
      "https://*.europe-central2.run.app",
      "wss://*.europe-central2.run.app",
      "https://rt.nonprod.game.snailz3.com",
      "wss://rt.nonprod.game.snailz3.com",
      "https://rt.prod.game.snailz3.com",
      "wss://rt.prod.game.snailz3.com",
    ]);
  });

  it("sets no cookies", () => {
    expect(everyPath.some((h) => h.key.toLowerCase() === "set-cookie")).toBe(false);
  });
});
