import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  type GameMessage,
  MAX_INPUTS,
  MAX_RELAYED,
  MAX_SEATS,
  MAX_STATE_BYTES,
  decodeGameMessage,
  encodeGameMessage,
} from "./wire.ts";

const byte = fc.integer({ min: 0, max: 255 });
const u32 = fc.integer({ min: 0, max: 0xffff_ffff });
const finite = fc.double({ noNaN: true, noDefaultInfinity: true });

const message: fc.Arbitrary<GameMessage> = fc.oneof(
  fc.record({
    type: fc.constant("inputs" as const),
    firstTick: u32,
    buttons: fc.array(byte, { minLength: 1, maxLength: MAX_INPUTS }),
  }),
  fc.record({ type: fc.constant("ping" as const), clientTime: finite }),
  fc.record({ type: fc.constant("pong" as const), clientTime: finite, serverTick: finite }),
  fc.record({
    type: fc.constant("snapshot" as const),
    tick: u32,
    seats: fc
      .uniqueArray(
        fc.record({
          seat: fc.integer({ min: 0, max: MAX_SEATS - 1 }),
          applied: byte,
          relayed: fc.array(fc.option(byte, { nil: null }), { maxLength: MAX_RELAYED }),
        }),
        { maxLength: MAX_SEATS, selector: (s) => s.seat },
      )
      .map((seats) => seats.toSorted((a, b) => a.seat - b.seat)),
    state: fc.uint8Array({ maxLength: 256 }),
  }),
);

describe("game messages", () => {
  test.prop([message])("decode ∘ encode = identity", (m) => {
    expect(decodeGameMessage(encodeGameMessage(m))).toEqual(m);
  });

  test.prop([message, fc.integer({ min: 1, max: 8 })])("a truncated message is null", (m, cut) => {
    const bytes = encodeGameMessage(m);
    expect(decodeGameMessage(bytes.subarray(0, Math.max(0, bytes.length - cut)))).toBeNull();
  });

  test.prop([message, byte])("a message with a byte too many is null", (m, extra) => {
    const bytes = encodeGameMessage(m);
    const longer = new Uint8Array(bytes.length + 1);
    longer.set(bytes);
    longer[bytes.length] = extra;
    expect(decodeGameMessage(longer)).toBeNull();
  });

  test.prop([fc.uint8Array({ maxLength: 300 })])("decoding random bytes never throws", (bytes) => {
    expect(() => decodeGameMessage(bytes)).not.toThrow();
  });

  it("decodes from a view into a larger buffer", () => {
    const bytes = encodeGameMessage({ type: "inputs", firstTick: 7, buttons: [1, 2] });
    const buffer = new Uint8Array(bytes.length + 10);
    buffer.set(bytes, 5);
    expect(decodeGameMessage(buffer.subarray(5, 5 + bytes.length))).toEqual({
      type: "inputs",
      firstTick: 7,
      buttons: [1, 2],
    });
  });

  it("relays inputs after a gap: span, a presence bitmap and only the present inputs", () => {
    const bytes = encodeGameMessage({
      type: "snapshot",
      tick: 9,
      seats: [{ seat: 1, applied: 0, relayed: [null, 4, 4] }],
      state: new Uint8Array(),
    });
    expect([...bytes.subarray(6, 6 + 6)]).toEqual([1, 0, 3, 0b110, 4, 4]);
  });

  it("keeps inputs small: one byte per tick plus six", () => {
    expect(encodeGameMessage({ type: "inputs", firstTick: 1, buttons: [1, 2, 3] })).toHaveLength(9);
  });

  it.each([
    ["an empty message", []],
    ["an unknown type", [9, 0, 0]],
    ["inputs with no buttons", [1, 0, 0, 0, 0, 0]],
    ["inputs claiming too many buttons", [1, 0, 0, 0, 0, MAX_INPUTS + 1, ...Array<number>(MAX_INPUTS + 1).fill(0)]],
    ["a snapshot with too many seats", [4, 0, 0, 0, 0, MAX_SEATS + 1, 0, 0]],
    ["a snapshot seat with too many relayed inputs", [4, 0, 0, 0, 0, 1, 0, 0, MAX_RELAYED + 1, 0, 0]],
    ["a snapshot seat cut short", [4, 0, 0, 0, 0, 1, 0]],
    ["a relayed input marked present but missing", [4, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]],
    ["presence bits past the span", [4, 0, 0, 0, 0, 1, 0, 0, 1, 0b10, 0, 0]],
    ["a snapshot seat past MAX_SEATS", [4, 0, 0, 0, 0, 1, MAX_SEATS, 0, 0, 0, 0]],
    ["a snapshot with a seat twice", [4, 0, 0, 0, 0, 2, 3, 0, 0, 3, 0, 0, 0, 0]],
    ["snapshot seats out of order", [4, 0, 0, 0, 0, 2, 3, 0, 0, 2, 0, 0, 0, 0]],
  ])("rejects %s", (_name, bytes) => {
    expect(decodeGameMessage(new Uint8Array(bytes))).toBeNull();
  });

  it("rejects a snapshot whose state is too long", () => {
    const bytes = new Uint8Array(8 + MAX_STATE_BYTES + 1);
    bytes[0] = 4;
    new DataView(bytes.buffer).setUint16(6, MAX_STATE_BYTES + 1, true);
    expect(decodeGameMessage(bytes)).toBeNull();
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])("rejects a ping or pong with time %s", (time) => {
    const ping = encodeGameMessage({ type: "ping", clientTime: 0 });
    new DataView(ping.buffer).setFloat64(1, time, true);
    expect(decodeGameMessage(ping)).toBeNull();
    const pong = encodeGameMessage({ type: "pong", clientTime: 0, serverTick: 0 });
    new DataView(pong.buffer).setFloat64(9, time, true);
    expect(decodeGameMessage(pong)).toBeNull();
  });

  it.each<GameMessage>([
    { type: "inputs", firstTick: -1, buttons: [0] },
    { type: "inputs", firstTick: 0, buttons: [] },
    { type: "inputs", firstTick: 0, buttons: [256] },
    { type: "inputs", firstTick: 0, buttons: Array<number>(MAX_INPUTS + 1).fill(0) },
    { type: "snapshot", tick: 1.5, seats: [], state: new Uint8Array() },
    { type: "snapshot", tick: 0, seats: [{ seat: 0, applied: 300, relayed: [] }], state: new Uint8Array() },
    { type: "snapshot", tick: 0, seats: [], state: new Uint8Array(MAX_STATE_BYTES + 1) },
  ])("refuses to encode %j", (m) => {
    expect(() => encodeGameMessage(m)).toThrow(RangeError);
  });
});
