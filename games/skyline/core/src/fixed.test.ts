import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  FX_MAX,
  FX_MIN,
  type Fx,
  HALF,
  ONE,
  abs,
  add,
  ceil,
  clamp,
  div,
  divInt,
  floor,
  fromRaw,
  fx,
  max,
  min,
  mul,
  mulInt,
  neg,
  perTick,
  ratio,
  round,
  sign,
  sub,
  toNumber,
} from "./fixed.ts";

// Reference arithmetic in BigInt: exact, so every result below is compared with the true value.
const SCALE = 65536n;
/** Floor division (BigInt `/` truncates toward zero). */
function floorDiv(n: bigint, d: bigint): bigint {
  const q = n / d;
  return n % d !== 0n && n < 0n !== d < 0n ? q - 1n : q;
}
/** Wraps to a signed 32-bit integer, as `| 0` does. */
const wrap = (n: bigint): number => Number(BigInt.asIntN(32, n));

const raw = fc.integer({ min: FX_MIN, max: FX_MAX });
const nonZero = raw.filter((n) => n !== 0);
const fxOf = (n: number): Fx => fromRaw(n);

describe("constants", () => {
  it("are Q16.16", () => {
    expect(ONE).toBe(65536);
    expect(HALF).toBe(32768);
    expect(FX_MAX).toBe(2 ** 31 - 1);
    expect(FX_MIN).toBe(-(2 ** 31));
  });
});

describe("fx", () => {
  it.each([
    [0, 0],
    [1, 65536],
    [-1, -65536],
    [32767, 32767 * 65536],
    [-32768, -(2 ** 31)],
  ])("fx(%i) is %i", (n, expected) => {
    expect(fx(n)).toBe(expected);
  });

  it.each([32768, -32769, 0.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects %d", (n) => {
    expect(() => fx(n)).toThrow(new RangeError(`fx: ${n} is not an integer in range`));
  });
});

describe("fromRaw", () => {
  it("keeps a 32-bit integer as it is", () => {
    expect(fromRaw(FX_MIN)).toBe(FX_MIN);
    expect(fromRaw(FX_MAX)).toBe(FX_MAX);
    expect(fromRaw(-5)).toBe(-5);
  });

  it.each([2 ** 31, -(2 ** 31) - 1, 1.5, Number.NaN])("rejects %d", (n) => {
    expect(() => fromRaw(n)).toThrow(new RangeError(`fromRaw: ${n} is not a 32-bit integer`));
  });
});

describe("ratio", () => {
  it.each([
    [1, 2, 32768],
    [3, 2, 98304],
    [-1, 2, -32768],
    [1, 3, 21845], // floor(65536 / 3)
    [-1, 3, -21846], // floor rounds toward minus infinity
    [1, -3, -21846],
    [-1, -3, 21845],
    [0, -3, 0], // not -0
    [32767, 1, 32767 * 65536],
  ])("ratio(%i, %i) is %i", (num, den, expected) => {
    expect(ratio(num, den)).toBe(expected);
  });

  it.each([
    [1, 0],
    [0.5, 1],
    [1, 0.5],
    [32768, 1],
    [-32769, 1],
    [-32768, -1], // 32,768 does not fit
  ])("rejects ratio(%d, %d)", (num, den) => {
    expect(() => ratio(num, den)).toThrow(RangeError);
  });

  it.each([0, 0.5])("names a bad denominator %d", (den) => {
    expect(() => ratio(1, den)).toThrow(new RangeError(`ratio: bad denominator ${den}`));
  });

  test.prop([fc.integer({ min: -32768, max: 32767 }), fc.integer({ min: 1, max: 1_000_000 })])(
    "is floor(num / den) in 1/65536 steps",
    (num, den) => {
      expect(ratio(num, den)).toBe(Number(floorDiv(BigInt(num) * SCALE, BigInt(den))));
    },
  );
});

describe("perTick", () => {
  it("divides a per-second value by the tick rate", () => {
    expect(perTick(fx(256), 256)).toBe(ONE);
    expect(perTick(fx(1), 256)).toBe(256);
    expect(perTick(fx(-1), 3)).toBe(-21846);
  });

  it.each([0, -1, 1.5])("rejects the tick rate %d", (hz) => {
    expect(() => perTick(ONE, hz)).toThrow(new RangeError(`perTick: bad tick rate ${hz}`));
  });
});

describe("add, sub, neg", () => {
  it("add and subtract", () => {
    expect(add(fx(3), fx(1))).toBe(fx(4));
    expect(sub(fx(3), fx(1))).toBe(fx(2));
    expect(add(fxOf(FX_MAX), fxOf(1))).toBe(FX_MIN);
    expect(sub(fxOf(FX_MIN), fxOf(1))).toBe(FX_MAX);
  });

  test.prop([raw, raw])("wrap to 32 bits like integer arithmetic", (a, b) => {
    expect(add(fxOf(a), fxOf(b))).toBe(wrap(BigInt(a) + BigInt(b)));
    expect(sub(fxOf(a), fxOf(b))).toBe(wrap(BigInt(a) - BigInt(b)));
  });

  it("negates, and FX_MIN wraps to itself", () => {
    expect(neg(ONE)).toBe(-65536);
    expect(neg(fxOf(0))).toBe(0);
    expect(neg(fxOf(FX_MIN))).toBe(FX_MIN);
  });
});

describe("mul", () => {
  it.each([
    [ONE, ONE, ONE],
    [fx(3), HALF, ratio(3, 2)],
    [fx(-3), HALF, ratio(-3, 2)],
    [fxOf(1), HALF, 0], // 1/65536 × 1/2 rounds down to 0
    [fxOf(-1), HALF, -1], // and toward minus infinity below zero
    [fxOf(FX_MAX), fxOf(FX_MAX), wrap((BigInt(FX_MAX) * BigInt(FX_MAX)) / SCALE)],
    [fxOf(FX_MIN), fxOf(FX_MIN), wrap((BigInt(FX_MIN) * BigInt(FX_MIN)) / SCALE)],
  ])("mul(%i, %i) is %i", (a, b, expected) => {
    expect(mul(a, b)).toBe(expected);
  });

  test.prop([raw, raw])("is floor(a × b / 65536), wrapped to 32 bits, with no floating-point error", (a, b) => {
    expect(mul(fxOf(a), fxOf(b))).toBe(wrap(floorDiv(BigInt(a) * BigInt(b), SCALE)));
  });
});

describe("mulInt", () => {
  test.prop([raw, fc.integer({ min: -(2 ** 20), max: 2 ** 20 })])("is a × n wrapped to 32 bits", (a, n) => {
    expect(mulInt(fxOf(a), n)).toBe(wrap(BigInt(a) * BigInt(n)));
  });

  test.prop([raw, raw])("is exact for any 32-bit factor", (a, n) => {
    expect(mulInt(fxOf(a), n)).toBe(wrap(BigInt(a) * BigInt(n)));
  });

  it.each([0.5, 2 ** 31, Number.NaN])("rejects the factor %d", (n) => {
    expect(() => mulInt(ONE, n)).toThrow(new RangeError(`mulInt: ${n} is not a 32-bit integer`));
  });
});

describe("div", () => {
  it.each([
    [ONE, fx(2), HALF],
    [fx(3), fx(2), ratio(3, 2)],
    [fx(1), fx(3), ratio(1, 3)],
    [fx(-1), fx(3), ratio(-1, 3)],
    [fx(1), fx(-3), ratio(-1, 3)],
    [fx(-1), fx(-3), ratio(1, 3)],
    [fxOf(0), fx(7), 0],
  ])("div(%i, %i) is %i", (a, b, expected) => {
    expect(div(a, b)).toBe(expected);
  });

  it("is exact at the ends of the range, where a × 65536 nears 2^47", () => {
    for (const [a, b] of [
      [FX_MAX, 3],
      [FX_MIN, 3],
      [FX_MAX, -3],
      [FX_MIN, -7],
      [FX_MAX, FX_MAX],
      [FX_MIN, FX_MAX],
    ] as const) {
      expect(div(fxOf(a), fxOf(b))).toBe(wrap(floorDiv(BigInt(a) * SCALE, BigInt(b))));
    }
  });

  test.prop([raw, nonZero])("is floor(a × 65536 / b), wrapped to 32 bits, with no floating-point error", (a, b) => {
    expect(div(fxOf(a), fxOf(b))).toBe(wrap(floorDiv(BigInt(a) * SCALE, BigInt(b))));
  });

  it("rejects division by zero", () => {
    expect(() => div(ONE, fxOf(0))).toThrow(new RangeError("div: division by zero"));
  });
});

describe("divInt", () => {
  it.each([
    [fx(1), 2, HALF],
    [fxOf(-1), 2, -1],
    [fxOf(7), -2, -4],
  ])("divInt(%i, %i) is %i", (a, n, expected) => {
    expect(divInt(a, n)).toBe(expected);
  });

  test.prop([raw, fc.integer({ min: -(2 ** 31), max: 2 ** 31 - 1 }).filter((n) => n !== 0)])(
    "is floor(a / n)",
    (a, n) => {
      expect(divInt(fxOf(a), n)).toBe(wrap(floorDiv(BigInt(a), BigInt(n))));
    },
  );

  it.each([0, 0.5, 2 ** 31])("rejects the divisor %d", (n) => {
    expect(() => divInt(ONE, n)).toThrow(new RangeError(`divInt: bad divisor ${n}`));
  });
});

describe("floor, ceil, round", () => {
  it.each([
    // value, floor, ceil, round (halves round up)
    [ratio(3, 2), 1, 2, 2],
    [ratio(-3, 2), -2, -1, -1],
    [ratio(5, 4), 1, 2, 1],
    [ratio(-5, 4), -2, -1, -1],
    [fx(2), 2, 2, 2],
    [fx(-2), -2, -2, -2],
    [fxOf(1), 0, 1, 0],
    [fxOf(-1), -1, 0, 0],
    [fxOf(FX_MAX), 32767, 32768, 32768],
    [fxOf(FX_MIN), -32768, -32768, -32768],
  ])("%i → floor %i, ceil %i, round %i", (value, f, c, r) => {
    expect(floor(value)).toBe(f);
    expect(ceil(value)).toBe(c);
    expect(round(value)).toBe(r);
  });

  test.prop([raw])("agree with the exact value", (a) => {
    const exact = a / 65536;
    expect(floor(fxOf(a))).toBe(Math.floor(exact));
    expect(ceil(fxOf(a))).toBe(Math.ceil(exact) | 0); // | 0: an integer, never -0
    expect(round(fxOf(a))).toBe(Math.floor(exact + 0.5) | 0);
  });
});

describe("abs, sign, min, max, clamp", () => {
  it("abs and sign", () => {
    expect(abs(fx(-3))).toBe(fx(3));
    expect(abs(fx(3))).toBe(fx(3));
    expect(abs(fxOf(FX_MIN))).toBe(FX_MIN); // wraps, like integer abs
    expect(sign(fx(-3))).toBe(-1);
    expect(sign(fxOf(0))).toBe(0);
    expect(sign(fxOf(1))).toBe(1);
  });

  it("min, max and clamp", () => {
    expect(min(ONE, HALF)).toBe(HALF);
    expect(min(HALF, ONE)).toBe(HALF);
    expect(max(ONE, HALF)).toBe(ONE);
    expect(max(HALF, ONE)).toBe(ONE);
    expect(clamp(fx(5), fx(0), fx(3))).toBe(fx(3));
    expect(clamp(fx(-5), fx(0), fx(3))).toBe(fx(0));
    expect(clamp(fx(2), fx(0), fx(3))).toBe(fx(2));
  });

  it("clamp rejects an empty range", () => {
    expect(() => clamp(ONE, fx(3), fx(0))).toThrow(new RangeError("clamp: empty range"));
    expect(clamp(ONE, fx(3), fx(3))).toBe(fx(3)); // a one-value range is not empty
  });
});

describe("toNumber", () => {
  it("gives the value as a float", () => {
    expect(toNumber(ratio(3, 2))).toBe(1.5);
    expect(toNumber(fxOf(-1))).toBe(-1 / 65536);
  });

  test.prop([raw])("is the exact value as a float, for rendering", (a) => {
    expect(toNumber(fxOf(a))).toBe(a / 65536);
  });
});
