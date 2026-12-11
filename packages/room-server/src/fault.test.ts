import { describe, expect, it } from "vitest";
import { faultFails, parseFaultInjection } from "./fault.ts";

describe("parseFaultInjection", () => {
  it("reads <gameId>:<rooms>, and nothing when unset", () => {
    expect(parseFaultInjection("probe-event:1", "staging")).toEqual({ gameId: "probe-event", rooms: 1 });
    expect(parseFaultInjection("probe-event:0", "local")).toEqual({ gameId: "probe-event", rooms: 0 });
    expect(parseFaultInjection(undefined, "staging")).toBeNull();
    expect(parseFaultInjection("", "production")).toBeNull();
  });

  it("refuses production and malformed values", () => {
    expect(() => parseFaultInjection("probe-event:1", "production")).toThrow(/refused on production/);
    for (const bad of ["probe-event", "probe-event:", ":1", "probe-event:-1", "probe-event:01", "Probe:1", "a:1:2"])
      expect(() => parseFaultInjection(bad, "staging")).toThrow(/invalid FAULT_INJECTION/);
  });
});

describe("faultFails", () => {
  it("fails that game's creation from the count on, never another game's or without a fault", () => {
    const fault = { gameId: "probe-event", rooms: 1 };
    expect(faultFails(fault, "probe-event", 0)).toBe(false);
    expect(faultFails(fault, "probe-event", 1)).toBe(true);
    expect(faultFails(fault, "probe-event", 5)).toBe(true);
    expect(faultFails(fault, "probe-realtime", 5)).toBe(false);
    expect(faultFails(null, "probe-event", 5)).toBe(false);
    expect(faultFails(undefined, "probe-event", 5)).toBe(false);
  });
});
