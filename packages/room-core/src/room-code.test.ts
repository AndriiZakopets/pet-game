import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type RoomCode,
  drawRoomCode,
  formatRoomCode,
  isRoomCode,
  parseRoomCode,
} from "./index.ts";

function code(value: string): RoomCode {
  if (!isRoomCode(value)) throw new Error(`not a room code: ${value}`);
  return value;
}

const byte = fc.integer({ min: 0, max: 255 });
const roomCode = fc
  .array(fc.constantFrom(...ROOM_CODE_ALPHABET.split("")), { minLength: ROOM_CODE_LENGTH, maxLength: ROOM_CODE_LENGTH })
  .map((chars) => code(chars.join("")));

describe("ROOM_CODE_ALPHABET", () => {
  it("has 31 distinct characters and no look-alikes", () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(31);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(31);
    for (const lookAlike of "01OIL") expect(ROOM_CODE_ALPHABET).not.toContain(lookAlike);
  });
});

describe("drawRoomCode", () => {
  it("maps each accepted byte to one character", () => {
    expect(drawRoomCode([0, 1, 30, 31, 61, 247])).toBe("23Z2ZZ");
  });

  it("skips bytes that would bias the draw", () => {
    expect(drawRoomCode([248, 0, 255, 1, 2, 3, 4, 5])).toBe("234567");
  });

  it("returns null when the bytes run out", () => {
    expect(drawRoomCode([])).toBeNull();
    expect(drawRoomCode([0, 1, 2, 3, 4])).toBeNull();
    expect(drawRoomCode([0, 1, 2, 3, 4, 250])).toBeNull();
  });

  it("stops after six characters", () => {
    expect(drawRoomCode([0, 1, 2, 3, 4, 5, 6, 7])).toBe("234567");
  });

  test.prop([fc.array(byte, { maxLength: 40 })])("draws only valid codes", (bytes) => {
    const drawn = drawRoomCode(bytes);
    if (drawn !== null) expect(parseRoomCode(drawn)).toBe(drawn);
  });

  test.prop([
    fc.array(
      byte.filter((b) => b < 248),
      { minLength: ROOM_CODE_LENGTH },
    ),
  ])("always succeeds on six unbiased bytes", (bytes) => {
    expect(drawRoomCode(bytes)).not.toBeNull();
  });

  it("gives every character the same number of byte values", () => {
    const counts = new Map<string, number>();
    for (let b = 0; b < 256; b++) {
      const char = drawRoomCode([b, 0, 0, 0, 0, 0])?.[0];
      if (char !== undefined) counts.set(char, (counts.get(char) ?? 0) + 1);
    }
    expect(counts.size).toBe(31);
    expect(new Set(counts.values())).toEqual(new Set([8]));
  });
});

describe("parseRoomCode", () => {
  it("accepts a canonical code", () => {
    expect(parseRoomCode("K7MQ4X")).toBe("K7MQ4X");
  });

  it("ignores case, spaces and hyphens", () => {
    expect(parseRoomCode(" k7m-q4x ")).toBe("K7MQ4X");
    expect(parseRoomCode("k7m q4x")).toBe("K7MQ4X");
  });

  it.each(["", "K7MQ4", "K7MQ4XX", "K7MQ4O", "K7MQ41", "K7MQ4I", "K7MQ4L", "K7MQ4_", "K7MQ4X\n1"])(
    "rejects %j",
    (input) => {
      expect(parseRoomCode(input)).toBeNull();
    },
  );

  test.prop([roomCode])("reads back what formatRoomCode shows", (drawn) => {
    expect(parseRoomCode(formatRoomCode(drawn))).toBe(drawn);
  });
});

describe("isRoomCode", () => {
  it("accepts only the canonical form", () => {
    expect(isRoomCode("K7MQ4X")).toBe(true);
    expect(isRoomCode("k7mq4x")).toBe(false);
    expect(isRoomCode("K7M-Q4X")).toBe(false);
  });
});

describe("formatRoomCode", () => {
  it("splits the code into two groups of three", () => {
    expect(formatRoomCode(code("K7MQ4X"))).toBe("K7M-Q4X");
  });
});
