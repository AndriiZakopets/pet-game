import { fc, test } from "@fast-check/vitest";
import { AIR, BUTTON, EMPTY, FLOOR, type SquaresState, addSquare, step } from "@pet-game/probe-core";
import { describe, expect, it } from "vitest";
import { decodeSquares, encodeSquares } from "./state.ts";

const int32 = fc.integer({ min: -0x8000_0000, max: 0x7fff_ffff });

const state: fc.Arbitrary<SquaresState> = fc
  .uniqueArray(fc.integer({ min: 0, max: 7 }), { maxLength: 8 })
  .chain((seats) =>
    fc.tuple(
      ...seats
        .toSorted((a, b) => a - b)
        .map((seat) =>
          fc.record({
            seat: fc.constant(seat),
            x: int32,
            y: int32,
            vy: int32,
            jumpHeld: fc.boolean(),
            ground: fc.integer({ min: AIR, max: 7 }).filter((g) => g !== seat),
          }),
        ),
    ),
  )
  .map((squares) => ({ squares }));

describe("probe state codec", () => {
  test.prop([state])("decode ∘ encode = identity", (s) => {
    expect(decodeSquares(encodeSquares(s))).toEqual(s);
  });

  it("encodes a played state in 15 bytes per square", () => {
    let s = addSquare(addSquare(EMPTY, 0), 1);
    for (let t = 0; t < 40; t++) s = step(s, [BUTTON.right | BUTTON.jump, BUTTON.left]);
    expect(encodeSquares(s)).toHaveLength(31);
    expect(decodeSquares(encodeSquares(s))).toEqual(s);
  });

  const valid = encodeSquares(addSquare(addSquare(EMPTY, 2), 5));
  const corrupt = (at: number, value: number) => {
    const bytes = valid.slice();
    bytes[at] = value;
    return bytes;
  };

  it.each([
    ["empty bytes", new Uint8Array()],
    ["a wrong count", corrupt(0, 3)],
    ["too many squares", new Uint8Array([9, ...Array<number>(9 * 15).fill(0)])],
    ["a seat out of range", corrupt(1, 8)],
    ["seats out of order", corrupt(16, 1)],
    ["unknown flags", corrupt(14, 2)],
    ["standing on itself", corrupt(15, 2)],
    ["ground below air", corrupt(15, 0xfd)],
    ["ground out of range", corrupt(15, 8)],
  ])("rejects %s", (_name, bytes) => {
    expect(decodeSquares(bytes)).toBeNull();
  });

  it("keeps floor and air", () => {
    const s: SquaresState = {
      squares: [
        { seat: 0, x: 1, y: 2, vy: 3, jumpHeld: false, ground: FLOOR },
        { seat: 1, x: 1, y: 2, vy: 3, jumpHeld: true, ground: AIR },
      ],
    };
    expect(decodeSquares(encodeSquares(s))).toEqual(s);
  });
});
