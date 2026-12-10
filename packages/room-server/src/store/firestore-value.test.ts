import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { type Json, decodeFields, decodeValue, encodeFields, encodeValue } from "./firestore-value.ts";

const json: fc.Arbitrary<Json> = fc.letrec<{ value: Json }>((tie) => ({
  value: fc.oneof(
    { depthSize: "small" },
    fc.constant(null),
    fc.boolean(),
    fc.maxSafeInteger(),
    fc.double({ noNaN: true, noDefaultInfinity: true }).filter((n) => !Number.isSafeInteger(n) && !Object.is(n, -0)),
    fc.string(),
    fc.array(tie("value"), { maxLength: 4 }),
    fc.dictionary(fc.string(), tie("value"), { maxKeys: 4 }),
  ),
})).value;

describe("Firestore values", () => {
  test.prop([json])("decode(encode(x)) is x", (value) => {
    expect(decodeValue(encodeValue(value))).toEqual(value);
  });

  it("encodes integers as decimal strings, other numbers as doubles, dates as timestamps", () => {
    expect(encodeFields({ epoch: 3, ratio: 0.5, at: new Date(Date.UTC(2026, 11, 10)), none: null })).toEqual({
      epoch: { integerValue: "3" },
      ratio: { doubleValue: 0.5 },
      at: { timestampValue: "2026-12-10T00:00:00.000Z" },
      none: { nullValue: null },
    });
  });

  it("reads what Firestore leaves out: an empty array or map has no values or fields", () => {
    expect(decodeFields({ a: { arrayValue: {} }, m: { mapValue: {} } })).toEqual({ a: [], m: {} });
    expect(decodeFields(undefined)).toEqual({});
  });

  it.each([
    [null],
    [{}],
    [{ integerValue: "9007199254740993" }],
    [{ geoPointValue: {} }],
    [{ arrayValue: { values: 1 } }],
  ])("refuses %j", (value) => {
    expect(() => decodeValue(value)).toThrow(/Firestore|integer/);
  });

  it("refuses numbers Firestore cannot hold", () => {
    expect(() => encodeValue(Number.NaN)).toThrow(/finite/);
    expect(() => encodeValue(Number.POSITIVE_INFINITY)).toThrow(/finite/);
  });
});
