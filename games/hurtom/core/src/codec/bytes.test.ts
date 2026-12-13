import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { ByteReader, ByteWriter, MAX_U32, decoded, refused, unzigzag, zigzag } from "./bytes.ts";

const varintBytes = (value: number): number[] => {
  const out = new ByteWriter(5);
  out.varint(value);
  return [...out.bytes()];
};

const readVarint = (bytes: number[]): { value: number; error: string | null } => {
  const read = new ByteReader(new Uint8Array(bytes));
  const value = read.varint();
  return { value, error: read.end() };
};

describe("varint", () => {
  test.prop([fc.integer({ min: 0, max: MAX_U32 })])("reads back every unsigned 32-bit value", (n) => {
    expect(readVarint(varintBytes(n))).toEqual({ value: n, error: null });
  });

  it("takes 1 byte below 128, 2 below 16,384 and 5 at the top", () => {
    expect(varintBytes(0)).toEqual([0]);
    expect(varintBytes(127)).toEqual([127]);
    expect(varintBytes(128)).toEqual([0x80, 1]);
    expect(varintBytes(16_383)).toEqual([0xff, 0x7f]);
    expect(varintBytes(MAX_U32)).toEqual([0xff, 0xff, 0xff, 0xff, 0x0f]);
  });

  it("refuses a padded varint, one past 32 bits and one with a sixth byte", () => {
    expect(readVarint([0x80, 0]).error).toBe("malformed");
    expect(readVarint([0xff, 0xff, 0xff, 0xff, 0x10]).error).toBe("malformed");
    expect(readVarint([0x80, 0x80, 0x80, 0x80, 0x80, 0]).error).toBe("malformed");
    expect(readVarint([0x80]).error).toBe("truncated");
  });

  it("throws on a value the format cannot hold", () => {
    const out = new ByteWriter(8);
    expect(() => out.varint(-1)).toThrow(RangeError);
    expect(() => out.varint(MAX_U32 + 1)).toThrow(RangeError);
    expect(() => out.varint(1.5)).toThrow(RangeError);
  });
});

describe("zigzag", () => {
  test.prop([fc.integer({ min: -0x8000_0000, max: 0x7fff_ffff })])("round-trips every signed 32-bit value", (n) => {
    expect(unzigzag(zigzag(n))).toBe(n);
    const out = new ByteWriter(5);
    out.signed(n);
    const read = new ByteReader(out.bytes());
    expect(read.signed()).toBe(n);
  });

  it("keeps small magnitudes small", () => {
    expect([0, -1, 1, -2, 2].map(zigzag)).toEqual([0, 1, 2, 3, 4]);
    expect(zigzag(-0x8000_0000)).toBe(MAX_U32);
  });
});

describe("ByteWriter and ByteReader", () => {
  it("throws past the writer's capacity", () => {
    const out = new ByteWriter(1);
    out.byte(1);
    expect(() => out.byte(2)).toThrow(RangeError);
  });

  it("keeps the first error and reads 0 after it", () => {
    const read = new ByteReader(new Uint8Array([1]));
    expect(read.byte()).toBe(1);
    expect(read.byte()).toBe(0);
    expect(read.error).toBe("truncated");
    expect(read.varint()).toBe(0);
    expect(read.end()).toBe("truncated");
  });

  it("reports bytes left over", () => {
    const read = new ByteReader(new Uint8Array([1, 2]));
    read.byte();
    expect(read.end()).toBe("trailing");
  });

  it("builds results", () => {
    expect(decoded(3)).toEqual({ ok: true, value: 3 });
    expect(refused("range")).toEqual({ ok: false, error: "range" });
  });
});
