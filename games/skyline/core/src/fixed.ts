/**
 * Fixed-point numbers for the simulation (ADR-0005 → Decision 2, ADR-0006 → Shared code: integer or
 * fixed-point math, so every engine computes the same bits). Pure.
 *
 * Format: **Q16.16 in a signed 32-bit integer.** A value `v` stands for `v / 65536`: 16 integer
 * bits (−32,768 to 32,767.99998) and 16 fraction bits (steps of 1/65,536). In pixels that is a
 * world up to 32,768 px wide at 1/65,536 px precision. At 256 Hz an acceleration of 1,800 px/s²
 * is exactly 1,800 units per tick² (1800 / 256² px × 65,536); in steps of 1/256 px it would be 7.
 *
 * Rules every function follows:
 * - **Rounding is floor** (toward minus infinity), as an arithmetic right shift rounds.
 * - **Overflow wraps** to 32 bits, as integer arithmetic in C or `| 0` does. Wrapping is
 *   deterministic in every engine; a game keeps its values in range rather than relying on it.
 * - **No floating-point error.** Products and quotients are computed from integers that stay below
 *   2^53, where doubles are exact, so `mul` and `div` give the exactly rounded result.
 * - Only the `Math` functions the ECMAScript spec defines exactly (`floor`, `abs`) are used.
 */

declare const fxBrand: unique symbol;

/** A Q16.16 fixed-point value. Make one with `fx`, `ratio` or `fromRaw`, never with a cast. */
export type Fx = number & { readonly [fxBrand]: true };

/** The one place a number becomes an `Fx`; every caller has made sure it is a 32-bit integer. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the brand's constructor: callers wrap or check the range first
const asFx = (n: number): Fx => n as Fx;

const FRACTION_BITS = 16;
const SCALE = 1 << FRACTION_BITS; // 65536

/** 1.0 */
export const ONE = asFx(SCALE);
/** 0.5 */
export const HALF = asFx(SCALE >> 1);
/** The largest value, 32,767.99998. */
export const FX_MAX = asFx(0x7fffffff);
/** The smallest value, −32,768. */
export const FX_MIN = asFx(-0x80000000);

const INT_MAX = 32767;
const INT_MIN = -32768;

const isInt32 = (n: number): boolean => Number.isInteger(n) && n >= FX_MIN && n <= FX_MAX;

/**
 * `floor(n / d)` for integers with |n| < 2^53 and d ≠ 0, exactly. A double division is correctly
 * rounded, so its error is at most |n / d| × 2^-53, which is below 1 / |d|; a quotient that is not
 * an integer is at least 1 / |d| away from the next one, so rounding never lands on it and
 * `Math.floor` sees the right side. Every caller keeps |n| below 2^48. `+ 0` turns −0 into 0.
 */
const floorDiv = (n: number, d: number): number => Math.floor(n / d) + 0;

/** The integer `n` as a fixed-point value. Throws unless `n` is an integer from −32,768 to 32,767. */
export function fx(n: number): Fx {
  if (!Number.isInteger(n) || n < INT_MIN || n > INT_MAX) throw new RangeError(`fx: ${n} is not an integer in range`);
  return asFx(n * SCALE);
}

/** A raw 32-bit integer (for example from a snapshot) read as a fixed-point value. */
export function fromRaw(n: number): Fx {
  if (!isInt32(n)) throw new RangeError(`fromRaw: ${n} is not a 32-bit integer`);
  return asFx(n);
}

/** `num / den`, rounded down to 1/65,536: the way to write a constant such as 1.5 (`ratio(3, 2)`). */
export function ratio(num: number, den: number): Fx {
  if (!Number.isInteger(den) || den === 0) throw new RangeError(`ratio: bad denominator ${den}`);
  return fromRaw(floorDiv(fx(num), den));
}

/** A per-second value as a per-tick value at `hz` ticks a second (speeds; apply twice for accelerations). */
export function perTick(perSecond: Fx, hz: number): Fx {
  if (!Number.isInteger(hz) || hz <= 0) throw new RangeError(`perTick: bad tick rate ${hz}`);
  return divInt(perSecond, hz);
}

export const add = (a: Fx, b: Fx): Fx => asFx((a + b) | 0);
export const sub = (a: Fx, b: Fx): Fx => asFx((a - b) | 0);
export const neg = (a: Fx): Fx => asFx((0 - a) | 0);

/** `a × b`, rounded down. */
export function mul(a: Fx, b: Fx): Fx {
  // a = high × 65536 + low with 0 ≤ low < 65536, so a × b / 65536 = high × b + low × b / 65536.
  // Both products stay below 2^47, where doubles are exact; dividing by 65536 is exact too.
  const high = a >> FRACTION_BITS;
  const low = a & (SCALE - 1);
  return asFx((high * b + Math.floor((low * b) / SCALE)) | 0);
}

/** `a × n` for a 32-bit integer `n`, wrapped to 32 bits. */
export function mulInt(a: Fx, n: number): Fx {
  if (!isInt32(n)) throw new RangeError(`mulInt: ${n} is not a 32-bit integer`);
  // Split as in `mul` so every partial product stays below 2^48, where doubles are exact.
  const high = a >> FRACTION_BITS;
  const low = a & (SCALE - 1);
  return asFx((((high * n) | 0) * SCALE + low * n) | 0);
}

/** `a / b`, rounded down. Throws on division by zero. */
export function div(a: Fx, b: Fx): Fx {
  if (b === 0) throw new RangeError("div: division by zero");
  return asFx(floorDiv(a * SCALE, b) | 0);
}

/** `a / n` for a non-zero 32-bit integer `n`, rounded down. */
export function divInt(a: Fx, n: number): Fx {
  if (!isInt32(n) || n === 0) throw new RangeError(`divInt: bad divisor ${n}`);
  return asFx(floorDiv(a, n) | 0);
}

/** The largest integer ≤ `a`. */
export const floor = (a: Fx): number => a >> FRACTION_BITS;
/** The smallest integer ≥ `a`. */
export const ceil = (a: Fx): number => Math.ceil(a / SCALE) | 0; // | 0: never -0
/** The nearest integer; halves round up. */
export const round = (a: Fx): number => Math.floor((a + HALF) / SCALE) | 0;

/** |a|, wrapped (|FX_MIN| is FX_MIN, as with 32-bit integers). */
export const abs = (a: Fx): Fx => asFx(Math.abs(a) | 0);
export const sign = (a: Fx): number => (a > 0 ? 1 : a < 0 ? -1 : 0);
export const min = (a: Fx, b: Fx): Fx => asFx(Math.min(a, b));
export const max = (a: Fx, b: Fx): Fx => asFx(Math.max(a, b));

/** `a` held within `[lo, hi]`. Throws when `lo > hi`. */
export function clamp(a: Fx, lo: Fx, hi: Fx): Fx {
  if (lo > hi) throw new RangeError("clamp: empty range");
  return min(max(a, lo), hi);
}

/** The exact value as a float, for rendering and display only; never feed it back into the simulation. */
export const toNumber = (a: Fx): number => a / SCALE;
