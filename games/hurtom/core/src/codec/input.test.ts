import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { INPUT, INPUT_MASK } from "../input.ts";
import { MAX_U32 } from "./bytes.ts";
import {
  INPUT_CODEC_VERSION,
  type InputFrame,
  MAX_FRAME_INPUTS,
  MAX_INPUT_BYTES,
  decodeInputs,
  encodeInputs,
} from "./input.ts";

const frameArb: fc.Arbitrary<InputFrame> = fc
  .array(fc.integer({ min: 0, max: INPUT_MASK }), { minLength: 1, maxLength: MAX_FRAME_INPUTS })
  .chain((inputs) =>
    fc.integer({ min: 0, max: MAX_U32 - inputs.length + 1 }).map((firstTick) => ({ firstTick, inputs })),
  );

const bytes = (...b: number[]) => new Uint8Array(b);

describe("input codec", () => {
  test.prop([frameArb])("decode(encode(frame)) is the frame, within the size bound", (frame) => {
    const encoded = encodeInputs(frame);
    expect(encoded.length).toBeLessThanOrEqual(MAX_INPUT_BYTES);
    expect(decodeInputs(encoded)).toEqual({ ok: true, value: frame });
  });

  test.prop([fc.uint8Array({ maxLength: MAX_INPUT_BYTES + 8 })])(
    "any bytes decode to a frame that re-encodes to them, or a typed error",
    (input) => {
      const result = decodeInputs(input);
      if (result.ok) expect(encodeInputs(result.value)).toEqual(input);
      else expect(typeof result.error).toBe("string");
    },
  );

  test.prop([frameArb, fc.nat(), fc.integer({ min: 0, max: 255 })])(
    "a valid message with one byte changed or cut still decodes or is refused, never throws",
    (frame, at, value) => {
      const encoded = encodeInputs(frame);
      const changed = encoded.slice();
      changed[at % encoded.length] = value;
      for (const b of [changed, encoded.subarray(0, at % encoded.length)]) {
        const result = decodeInputs(b);
        if (result.ok) expect(encodeInputs(result.value)).toEqual(b);
      }
    },
  );

  it("packs a frame of 4 ticks at tick 100,000 into 7 bytes", () => {
    const frame = { firstTick: 100_000, inputs: [INPUT.right, INPUT.right | INPUT.jump, INPUT.left, 0] };
    expect([...encodeInputs(frame)]).toEqual([INPUT_CODEC_VERSION, 0xa0, 0x8d, 0x06, 4, 0x62, 0x01]);
    expect(encodeInputs({ firstTick: 0, inputs: [INPUT.jump] })).toEqual(bytes(1, 0, 1, 4));
  });

  it("refuses each malformed message with its reason", () => {
    expect(decodeInputs(new Uint8Array(MAX_INPUT_BYTES + 1))).toEqual({ ok: false, error: "too-long" });
    expect(decodeInputs(bytes())).toEqual({ ok: false, error: "truncated" });
    expect(decodeInputs(bytes(2, 0, 1, 0))).toEqual({ ok: false, error: "version" });
    expect(decodeInputs(bytes(1, 0, 0))).toEqual({ ok: false, error: "range" });
    expect(decodeInputs(bytes(1, 0, MAX_FRAME_INPUTS + 1))).toEqual({ ok: false, error: "range" });
    expect(decodeInputs(bytes(1, 0xff, 0xff, 0xff, 0xff, 0x0f, 2, 0))).toEqual({ ok: false, error: "range" });
    expect(decodeInputs(bytes(1, 0, 1, 0x10))).toEqual({ ok: false, error: "malformed" });
    expect(decodeInputs(bytes(1, 0, 3, 0))).toEqual({ ok: false, error: "truncated" });
    expect(decodeInputs(bytes(1, 0, 1, 0, 0))).toEqual({ ok: false, error: "trailing" });
    expect(decodeInputs(bytes(1, 0x80, 0, 1, 0))).toEqual({ ok: false, error: "malformed" });
  });

  it("throws on a frame outside the format", () => {
    expect(() => encodeInputs({ firstTick: 0, inputs: [] })).toThrow(RangeError);
    expect(() => encodeInputs({ firstTick: 0, inputs: Array.from({ length: 65 }, () => 0) })).toThrow(RangeError);
    expect(() => encodeInputs({ firstTick: -1, inputs: [0] })).toThrow(RangeError);
    expect(() => encodeInputs({ firstTick: 0.5, inputs: [0] })).toThrow(RangeError);
    expect(() => encodeInputs({ firstTick: MAX_U32, inputs: [0, 0] })).toThrow(RangeError);
    expect(() => encodeInputs({ firstTick: 0, inputs: [16] })).toThrow(RangeError);
    expect(() => encodeInputs({ firstTick: 0, inputs: [1.5] })).toThrow(RangeError);
  });
});
