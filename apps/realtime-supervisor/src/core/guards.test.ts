import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  BRAKE_STOP_MS,
  type Caps,
  type GuardInput,
  WIND_DOWN_HOURS,
  GUARD_EMPTY_STOP_MS,
  counterOf,
  flushStep,
  guardAlert,
  parseCap,
  parseFlushRecord,
  reportFailure,
  resumeFlush,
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
    expect(sentDelta(0, 500)).toBe(500);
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
  it("never stops while the guards allow everything", () => {
    expect(guardStop("ok", 10 * GUARD_EMPTY_STOP_MS)).toBe(false);
  });

  it("keeps a guarded VM through a round or two that read no rooms (a failed listing, a slow /health)", () => {
    for (const state of ["closed", "wind-down"] as const) {
      expect(guardStop(state, 0)).toBe(false);
      expect(guardStop(state, 5_000)).toBe(false);
      expect(guardStop(state, GUARD_EMPTY_STOP_MS - 1)).toBe(false);
    }
  });

  it("stops a guarded VM once it has had no rooms for the grace period, so a guarded boot stops within a minute", () => {
    expect(guardStop("closed", GUARD_EMPTY_STOP_MS)).toBe(true);
    expect(guardStop("wind-down", GUARD_EMPTY_STOP_MS)).toBe(true);
    expect(GUARD_EMPTY_STOP_MS).toBeLessThanOrEqual(60_000);
  });

  it("stops at once at `stop`, rooms or not", () => {
    expect(guardStop("stop", 0)).toBe(true);
  });
});

describe("guardAlert and reportFailure", () => {
  it("emails when a guard starts acting or gets stronger, not on repeats or on ok", () => {
    expect(guardAlert("ok", "closed")).toBe(true);
    expect(guardAlert("wind-down", "stop")).toBe(true);
    expect(guardAlert("stop", "stop")).toBe(false);
    expect(guardAlert("closed", "ok")).toBe(false);
  });

  it("reports the first failed check of a boot and the first after a success, not repeats", () => {
    expect(reportFailure("boot")).toBe(true);
    expect(reportFailure("ok")).toBe(true);
    expect(reportFailure("failed")).toBe(false);
  });
});

describe("parseCap", () => {
  it("takes a positive number", () => {
    expect(parseCap("rt-vm-hour-cap", { kind: "value", text: "80" })).toEqual({ cap: 80, alert: null });
    expect(parseCap("rt-egress-cap-gib", { kind: "value", text: " 20\n" })).toEqual({ cap: 20, alert: null });
  });

  it("is no cap without an alert when the attribute is missing (a VM from before the caps)", () => {
    expect(parseCap("rt-vm-hour-cap", { kind: "missing" })).toEqual({ cap: Number.POSITIVE_INFINITY, alert: null });
  });

  it("is no cap with an alert when the value is unusable or unreadable", () => {
    for (const text of ["", "abc", "0", "-3", "Infinity", "NaN"]) {
      const parsed = parseCap("rt-vm-hour-cap", { kind: "value", text });
      expect(parsed.cap).toBe(Number.POSITIVE_INFINITY);
      expect(parsed.alert).toMatch(/^cost guards: cap rt-vm-hour-cap not enforced/);
    }
    expect(parseCap("rt-egress-cap-gib", { kind: "error", error: "metadata 503" }).alert).toMatch(
      /cap rt-egress-cap-gib not enforced \(unreadable: metadata 503\)/,
    );
  });
});

describe("flushing", () => {
  it("reads the flush record, null when absent or garbled", () => {
    expect(parseFlushRecord('{"countedTo":5000,"lastSent":123}')).toEqual({ countedTo: 5_000, lastSent: 123 });
    expect(parseFlushRecord("")).toBeNull();
    expect(parseFlushRecord("12345")).toBeNull();
    expect(parseFlushRecord('{"countedTo":"x","lastSent":1}')).toBeNull();
  });

  it("starts a fresh boot at the boot with 0 bytes, so the boot's own traffic counts", () => {
    expect(resumeFlush(1_000, null)).toEqual({ countedTo: 1_000, lastSent: 0 });
    // A record from before this boot belongs to the previous one.
    expect(resumeFlush(1_000, { countedTo: 500, lastSent: 999 })).toEqual({ countedTo: 1_000, lastSent: 0 });
  });

  it("goes on from the last flush after a supervisor restart in the same boot", () => {
    expect(resumeFlush(1_000, { countedTo: 5_000, lastSent: 777 })).toEqual({ countedTo: 5_000, lastSent: 777 });
  });

  it("adds the time and bytes since the last flush, and keeps the reading for the next", () => {
    const step = flushStep("pg", { countedTo: now - 60_000, lastSent: 1_000 }, now, 5_000, true);
    expect(step.month).toBe("2026-12");
    expect(step.writes).toEqual(incrementWrites("pg", "2026-12", 60_000 / 3_600_000, 4_000));
    expect(step.next).toEqual({ countedTo: now, lastSent: 5_000 });
  });

  it("counts a failed flush's stretch at the next one", () => {
    const state = { countedTo: now - 60_000, lastSent: 1_000 };
    flushStep("pg", state, now, 5_000, true); // its commit failed: the shell keeps `state`
    const retry = flushStep("pg", state, now + 60_000, 9_000, true);
    expect(retry.writes).toEqual(incrementWrites("pg", "2026-12", 120_000 / 3_600_000, 8_000));
  });

  it("counts time twice until a room has played on the boot", () => {
    const step = flushStep("pg", { countedTo: now - 60_000, lastSent: 0 }, now, 0, false);
    expect(step.writes).toEqual(incrementWrites("pg", "2026-12", 120_000 / 3_600_000, 0));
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
