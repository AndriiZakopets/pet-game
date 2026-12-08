/**
 * Rate limits as pure functions over a clock passed in (research 010 → section 3; the limits
 * themselves live in the room-server shell's config). A token bucket per rate; an action is
 * allowed only when every rate that applies to it has a token left.
 */

/** `capacity` tokens, refilled evenly over `perMs`: "10 a minute" is `{ capacity: 10, perMs: 60_000 }`. */
export interface Rate {
  readonly capacity: number;
  readonly perMs: number;
}

export interface Bucket {
  readonly tokens: number;
  readonly updatedAt: number;
}

export interface Taken {
  readonly allowed: boolean;
  /** The buckets to keep, one per rate; unchanged token counts (after refill) when refused. */
  readonly buckets: readonly Bucket[];
}

function refill(bucket: Bucket | undefined, rate: Rate, now: number): Bucket {
  if (bucket === undefined) return { tokens: rate.capacity, updatedAt: now };
  const elapsed = Math.max(0, now - bucket.updatedAt);
  return { tokens: Math.min(rate.capacity, bucket.tokens + (elapsed * rate.capacity) / rate.perMs), updatedAt: now };
}

/** Takes one token from each bucket if all of them have one; otherwise takes none. */
export function takeToken(buckets: readonly (Bucket | undefined)[], rates: readonly Rate[], now: number): Taken {
  const filled = rates.map((rate, i) => refill(buckets[i], rate, now));
  const allowed = filled.every((b) => b.tokens >= 1);
  return { allowed, buckets: allowed ? filled.map((b) => ({ ...b, tokens: b.tokens - 1 })) : filled };
}

/**
 * Whether every bucket is full again at `now` (a bucket refills completely within its `perMs`), so
 * forgetting the buckets would change no later decision.
 */
export function bucketsRefilled(
  buckets: readonly (Bucket | undefined)[],
  rates: readonly Rate[],
  now: number,
): boolean {
  return rates.every((rate, i) => {
    const bucket = buckets[i];
    return bucket === undefined || now - bucket.updatedAt >= rate.perMs;
  });
}

/** A count that resets at fixed window boundaries, e.g. "failed lookups this hour". */
export interface WindowCount {
  readonly windowStart: number;
  readonly count: number;
}

/** The count for the window that holds `now`, without adding to it. */
export function currentWindow(window: WindowCount | undefined, windowMs: number, now: number): WindowCount {
  const windowStart = now - (now % windowMs);
  return window !== undefined && window.windowStart === windowStart ? window : { windowStart, count: 0 };
}

/** Adds one to the window that holds `now`. */
export function countInWindow(window: WindowCount | undefined, windowMs: number, now: number): WindowCount {
  const current = currentWindow(window, windowMs, now);
  return { ...current, count: current.count + 1 };
}
