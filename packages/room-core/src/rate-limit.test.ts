import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { type Bucket, type Rate, bucketsRefilled, countInWindow, currentWindow, takeToken } from "./index.ts";

const PER_MINUTE: Rate = { capacity: 10, perMs: 60_000 };
const PER_HOUR: Rate = { capacity: 60, perMs: 3_600_000 };

/** Takes `n` tokens at time `now`; returns how many were allowed and the buckets. */
function takeMany(n: number, buckets: readonly (Bucket | undefined)[], rates: readonly Rate[], now: number) {
  let allowed = 0;
  let current = buckets;
  for (let i = 0; i < n; i++) {
    const taken = takeToken(current, rates, now);
    if (taken.allowed) allowed++;
    current = taken.buckets;
  }
  return { allowed, buckets: current };
}

describe("takeToken", () => {
  it("allows a full bucket's worth at once, then refuses", () => {
    expect(takeMany(11, [], [PER_MINUTE], 0).allowed).toBe(10);
  });

  it("refills evenly over the period", () => {
    const { buckets } = takeMany(10, [], [PER_MINUTE], 0);
    expect(takeToken(buckets, [PER_MINUTE], 5_999).allowed).toBe(false);
    expect(takeToken(buckets, [PER_MINUTE], 6_000).allowed).toBe(true);
    expect(takeMany(11, buckets, [PER_MINUTE], 60_000).allowed).toBe(10);
  });

  it("never holds more than the capacity", () => {
    expect(takeMany(20, [{ tokens: 3, updatedAt: 0 }], [PER_MINUTE], 10 * 3_600_000).allowed).toBe(10);
  });

  it("needs a token in every bucket and takes none when one is empty", () => {
    let buckets: readonly (Bucket | undefined)[] = [];
    let allowed = 0;
    for (let minute = 0; minute < 10; minute++) {
      const taken = takeMany(10, buckets, [PER_MINUTE, PER_HOUR], minute * 60_000);
      allowed += taken.allowed;
      buckets = taken.buckets;
    }
    // 10 a minute for 6 minutes uses up the hour (plus what refilled meanwhile).
    expect(allowed).toBeLessThan(70);
    // A minute later the minute bucket is full again but the hour bucket has only its refill.
    const later = takeMany(10, buckets, [PER_MINUTE, PER_HOUR], 11 * 60_000);
    expect(later.allowed).toBe(2);
    const refused = takeToken(later.buckets, [PER_MINUTE, PER_HOUR], 11 * 60_000);
    expect(refused.allowed).toBe(false);
    expect(refused.buckets[0]?.tokens).toBeGreaterThanOrEqual(1);
  });

  it("does not refill backwards when the clock goes back", () => {
    const { buckets } = takeMany(10, [], [PER_MINUTE], 60_000);
    expect(takeToken(buckets, [PER_MINUTE], 0).allowed).toBe(false);
  });

  test.prop([fc.array(fc.integer({ min: 0, max: 1_000 }), { maxLength: 200 })])(
    "never allows more than capacity plus the refill over the elapsed time",
    (steps) => {
      let buckets: readonly (Bucket | undefined)[] = [];
      let now = 0;
      let allowed = 0;
      for (const dt of steps) {
        now += dt;
        const taken = takeToken(buckets, [PER_MINUTE], now);
        if (taken.allowed) allowed++;
        buckets = taken.buckets;
      }
      expect(allowed).toBeLessThanOrEqual(
        PER_MINUTE.capacity + Math.floor((now * PER_MINUTE.capacity) / PER_MINUTE.perMs),
      );
    },
  );
});

describe("window counts", () => {
  const HOUR = 3_600_000;

  it("counts within a window and resets at its boundary", () => {
    let w = countInWindow(undefined, HOUR, 10);
    w = countInWindow(w, HOUR, HOUR - 1);
    expect(w).toEqual({ windowStart: 0, count: 2 });
    expect(countInWindow(w, HOUR, HOUR)).toEqual({ windowStart: HOUR, count: 1 });
  });

  it("reads the current window without counting", () => {
    const w = countInWindow(undefined, HOUR, 10);
    expect(currentWindow(w, HOUR, 20)).toBe(w);
    expect(currentWindow(w, HOUR, HOUR + 5)).toEqual({ windowStart: HOUR, count: 0 });
    expect(currentWindow(undefined, HOUR, 5)).toEqual({ windowStart: 0, count: 0 });
  });
});

describe("bucketsRefilled", () => {
  it("is false until every bucket has had its full refill time since the last take", () => {
    const { buckets } = takeMany(10, [], [PER_MINUTE, PER_HOUR], 0);
    expect(bucketsRefilled(buckets, [PER_MINUTE, PER_HOUR], 0)).toBe(false);
    expect(bucketsRefilled(buckets, [PER_MINUTE, PER_HOUR], 60_000)).toBe(false);
    expect(bucketsRefilled(buckets, [PER_MINUTE, PER_HOUR], 3_600_000)).toBe(true);
    expect(bucketsRefilled([], [PER_MINUTE], 0)).toBe(true);
  });

  test.prop([fc.integer({ min: 0, max: 80 }), fc.integer({ min: 0, max: 7_200_000 })])(
    "forgetting refilled buckets changes no later decision",
    (taken, later) => {
      const rates = [PER_MINUTE, PER_HOUR];
      const { buckets } = takeMany(taken, [], rates, 0);
      if (!bucketsRefilled(buckets, rates, later)) return;
      expect(takeToken(buckets, rates, later)).toEqual(takeToken([], rates, later));
    },
  );
});
