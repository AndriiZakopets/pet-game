import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  BRAKE_STOP_MS,
  type Caps,
  type GuardInput,
  WIND_DOWN_HOURS,
  counterOf,
  countFrom,
  flagSince,
  guardState,
  guardStop,
  incrementWrites,
  monthKey,
  sentBytes,
  sentDelta,
  vmHours,
} from "./guards.ts";

const GIB = 1024 ** 3;
const caps: Caps = { vmHours: 80, egressBytes: 160 * GIB };
const now = Date.parse("2026-12-11T10:00:00Z");
const input = (over: Partial<GuardInput> = {}): GuardInput => ({
  vmHours: 0,
  egressBytes: 0,
  brakeSince: null,
  now,
  ...over,
});

describe("monthKey", () => {
  it("is the UTC month", () => {
    expect(monthKey(Date.parse("2026-12-31T23:59:59Z"))).toBe("2026-12");
    expect(monthKey(Date.parse("2027-01-01T00:00:00Z"))).toBe("2027-01");
    expect(monthKey(Date.parse("2027-09-05T12:00:00Z"))).toBe("2027-09");
  });
});

describe("vmHours (V1)", () => {
  it("counts running time in hours, twice until a room has played on this boot", () => {
    expect(vmHours(3_600_000, true)).toBe(1);
    expect(vmHours(60_000, false)).toBeCloseTo(2 / 60);
    expect(vmHours(0, false)).toBe(0);
    expect(vmHours(-5, true)).toBe(0);
  });
});

describe("sentBytes and sentDelta (V2)", () => {
  const netDev = [
    "Inter-|   Receive                                                |  Transmit",
    " face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed",
    "    lo: 9000 10 0 0 0 0 0 0 9000 10 0 0 0 0 0 0",
    "  ens4: 5000 20 0 0 0 0 0 0 123456 30 0 0 0 0 0 0",
    "docker0: 100 1 0 0 0 0 0 0 777 1 0 0 0 0 0 0",
    "vethabc: 100 1 0 0 0 0 0 0 888 1 0 0 0 0 0 0",
    "br-1234: 100 1 0 0 0 0 0 0 999 1 0 0 0 0 0 0",
  ].join("\n");

  it("sums the bytes sent on the VM's external interfaces only", () => {
    expect(sentBytes(netDev)).toBe(123_456);
    expect(sentBytes("")).toBe(0);
  });

  it("is the growth since the last reading, or all of it after a counter reset", () => {
    expect(sentDelta(null, 500)).toBe(0);
    expect(sentDelta(100, 500)).toBe(400);
    expect(sentDelta(800, 300)).toBe(300);
  });
});

describe("guardState (V3)", () => {
  it("is ok below every cap", () => {
    expect(guardState(input({ vmHours: 79.2, egressBytes: 159 * GIB }), caps)).toEqual({ state: "ok", reasons: [] });
  });

  it("winds down from the VM-hour cap − 0.75 h and stops at the cap", () => {
    expect(guardState(input({ vmHours: 80 - WIND_DOWN_HOURS }), caps)).toEqual({
      state: "wind-down",
      reasons: ["vm-hour-cap"],
    });
    expect(guardState(input({ vmHours: 80 }), caps)).toEqual({ state: "stop", reasons: ["vm-hour-cap"] });
  });

  it("takes no new rooms at the egress share; running ones go on", () => {
    expect(guardState(input({ egressBytes: 160 * GIB }), caps)).toEqual({ state: "closed", reasons: ["egress"] });
  });

  it("winds down while the brake is on and stops 30 minutes after it was set", () => {
    expect(guardState(input({ brakeSince: now - 60_000 }), caps)).toEqual({ state: "wind-down", reasons: ["brake"] });
    expect(guardState(input({ brakeSince: now - BRAKE_STOP_MS }), caps)).toEqual({
      state: "stop",
      reasons: ["brake"],
    });
  });

  it("takes the strongest state and lists every reason", () => {
    expect(guardState(input({ vmHours: 80, egressBytes: 200 * GIB, brakeSince: now }), caps)).toEqual({
      state: "stop",
      reasons: ["vm-hour-cap", "egress", "brake"],
    });
  });

  test.prop([fc.double({ min: 0, max: 200, noNaN: true }), fc.double({ min: 0, max: 200, noNaN: true })])(
    "never gets weaker as VM hours grow",
    (a, b) => {
      const rank = { ok: 0, closed: 1, "wind-down": 2, stop: 3 } as const;
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      expect(rank[guardState(input({ vmHours: hi }), caps).state]).toBeGreaterThanOrEqual(
        rank[guardState(input({ vmHours: lo }), caps).state],
      );
    },
  );
});

describe("guardStop", () => {
  it("stops the VM at once when a guard is on and it holds no rooms", () => {
    expect(guardStop("ok", false)).toBe(false);
    expect(guardStop("closed", false)).toBe(true);
    expect(guardStop("wind-down", false)).toBe(true);
    expect(guardStop("stop", false)).toBe(true);
  });

  it("lets rooms play on until the stop", () => {
    expect(guardStop("closed", true)).toBe(false);
    expect(guardStop("wind-down", true)).toBe(false);
    expect(guardStop("stop", true)).toBe(true);
  });
});

describe("Firestore values", () => {
  it("reads a counter as an integer or a double, 0 when absent", () => {
    expect(counterOf({ fields: { bytes: { integerValue: "1234" } } }, "bytes")).toBe(1234);
    expect(counterOf({ fields: { hours: { doubleValue: 1.5 } } }, "hours")).toBe(1.5);
    expect(counterOf({ fields: {} }, "hours")).toBe(0);
    expect(counterOf(null, "hours")).toBe(0);
    expect(counterOf({ fields: { hours: { stringValue: "x" } } }, "hours")).toBe(0);
  });

  it("reads when a flag was set, null when it is absent or off", () => {
    expect(
      flagSince({ fields: { on: { booleanValue: true }, since: { timestampValue: "2026-12-11T09:00:00Z" } } }),
    ).toBe(Date.parse("2026-12-11T09:00:00Z"));
    expect(flagSince({ fields: { on: { booleanValue: false } } })).toBeNull();
    expect(flagSince(null)).toBeNull();
    // On without a readable time: treated as set long ago, so the stop is not delayed.
    expect(flagSince({ fields: { on: { booleanValue: true } } })).toBe(0);
  });

  it("adds to the month's counters with atomic increments", () => {
    expect(incrementWrites("pg", "2026-12", 0.25, 4096)).toEqual([
      {
        transform: {
          document: "projects/pg/databases/(default)/documents/ops/vm-hours-2026-12",
          fieldTransforms: [{ fieldPath: "hours", increment: { doubleValue: 0.25 } }],
        },
      },
      {
        transform: {
          document: "projects/pg/databases/(default)/documents/ops/egress-2026-12",
          fieldTransforms: [{ fieldPath: "bytes", increment: { integerValue: "4096" } }],
        },
      },
    ]);
  });
});

describe("countFrom", () => {
  it("counts from the boot, or from the last flush of this boot after a supervisor restart", () => {
    expect(countFrom(1_000, null)).toBe(1_000);
    expect(countFrom(1_000, 5_000)).toBe(5_000);
    // A flush recorded before this boot belongs to the previous one.
    expect(countFrom(1_000, 500)).toBe(1_000);
  });
});
