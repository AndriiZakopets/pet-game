// Game channel 2 (room protocol 2, #69): round trips, one encoding per message, bounded and
// never-throwing decoding, and that each version reads only its own messages.
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  GAME_CHANNEL_VERSION,
  type GameMessage,
  MAX_INPUTS,
  MAX_RELAYED,
  MAX_SEATS,
  MAX_STATE_BYTES,
  MIN_GAME_CHANNEL_VERSION,
  decodeGameMessage,
  encodeGameMessage,
} from "./wire.ts";

const byte = fc.integer({ min: 0, max: 255 });
const u32 = fc.integer({ min: 0, max: 0xffff_ffff });
const finite = fc.double({ noNaN: true, noDefaultInfinity: true });

const inputs: fc.Arbitrary<GameMessage> = fc
  .record({
    buttons: fc.array(byte, { maxLength: MAX_INPUTS }),
    firstTick: u32,
    ack: fc.option(fc.integer({ min: 0, max: 0xffff_fffe }), { nil: undefined }),
  })
  .map(({ buttons, firstTick, ack }) => ({
    type: "inputs" as const,
    firstTick: buttons.length === 0 ? 0 : firstTick,
    buttons,
    ...(ack === undefined ? {} : { ack }),
  }));

/** A relay as snapshotOf makes it: gaps anywhere but at the end. */
const relay = fc
  .array(fc.option(fc.integer({ min: 0, max: 15 }), { nil: null, freq: 4 }), { maxLength: MAX_RELAYED })
  .map((r) => {
    const out = [...r];
    while (out.length > 0 && out.at(-1) === null) out.pop();
    return out;
  });

const snapshot: fc.Arbitrary<GameMessage> = fc
  .record({
    tick: u32,
    back: fc.option(fc.integer({ min: 1, max: 2_000 }), { nil: undefined }),
    seats: fc
      .uniqueArray(fc.record({ seat: fc.integer({ min: 0, max: MAX_SEATS - 1 }), applied: byte, relayed: relay }), {
        maxLength: MAX_SEATS,
        selector: (s) => s.seat,
      })
      .map((seats) => seats.toSorted((a, b) => a.seat - b.seat)),
    state: fc.uint8Array({ maxLength: 256 }),
  })
  .map(({ tick, back, seats, state }) => ({
    type: "snapshot" as const,
    tick,
    seats,
    state,
    ...(back === undefined || back > tick ? {} : { base: tick - back }),
  }));

const message: fc.Arbitrary<GameMessage> = fc.oneof(
  inputs,
  snapshot,
  fc.record({ type: fc.constant("ping" as const), clientTime: finite }),
  fc.record({ type: fc.constant("pong" as const), clientTime: finite, serverTick: finite }),
);

describe("game channel 2", () => {
  it("is the version this build writes, with version 1 still read (N-1)", () => {
    expect(GAME_CHANNEL_VERSION).toBe(2);
    expect(MIN_GAME_CHANNEL_VERSION).toBe(1);
  });

  test.prop([message])("decode ∘ encode = identity", (m) => {
    expect(decodeGameMessage(encodeGameMessage(m, 2), 2)).toEqual(m);
  });

  test.prop([fc.uint8Array({ maxLength: 300 })])(
    "any bytes decode to null or to the message that encodes back to them, never a throw",
    (bytes) => {
      const decoded = decodeGameMessage(bytes, 2);
      expect(decoded === null ? bytes : encodeGameMessage(decoded, 2)).toEqual(bytes);
    },
  );

  test.prop([message, fc.nat(), byte])(
    "a message with one byte changed or cut decodes to null or to a message that encodes back to it",
    (m, at, value) => {
      const bytes = encodeGameMessage(m, 2);
      const changed = bytes.slice();
      changed[at % bytes.length] = value;
      for (const b of [changed, bytes.subarray(0, at % bytes.length)]) {
        const decoded = decodeGameMessage(b, 2);
        expect(decoded === null ? b : encodeGameMessage(decoded, 2)).toEqual(b);
      }
    },
  );

  test.prop([message, byte])("a message with a byte too many is null", (m, extra) => {
    const bytes = encodeGameMessage(m, 2);
    expect(decodeGameMessage(Uint8Array.from([...bytes, extra]), 2)).toBeNull();
  });

  it("relays held inputs as runs: a steady input over the whole window is one run of three bytes", () => {
    const held = Array<number>(MAX_RELAYED).fill(6);
    const steady = encodeGameMessage(
      { type: "snapshot", tick: 1, seats: [{ seat: 0, applied: 6, relayed: held }], state: new Uint8Array() },
      2,
    );
    // type, tick, base, seat count, seat, applied, span, one run (a two-byte header, value), state length
    const header = (MAX_RELAYED << 1) | 1;
    expect([...steady]).toEqual([6, 1, 0, 1, 0, 6, MAX_RELAYED, (header & 0x7f) | 0x80, header >> 7, 6, 0]);
    const v1 = encodeGameMessage({
      type: "snapshot",
      tick: 1,
      seats: [{ seat: 0, applied: 6, relayed: held }],
      state: new Uint8Array(),
    });
    // Version 1 sends the 64 inputs one byte each, plus a presence bitmap of 8 bytes.
    expect([v1.length, steady.length]).toEqual([83, 11]);
  });

  it("carries the acknowledgement and the delta base", () => {
    expect([...encodeGameMessage({ type: "inputs", firstTick: 0, buttons: [], ack: 0 }, 2)]).toEqual([5, 1, 0, 0]);
    expect([...encodeGameMessage({ type: "inputs", firstTick: 3, buttons: [1] }, 2)]).toEqual([5, 0, 3, 1, 1]);
    const delta = encodeGameMessage({ type: "snapshot", tick: 10, base: 8, seats: [], state: new Uint8Array([7]) }, 2);
    expect([...delta]).toEqual([6, 10, 2, 0, 1, 7]);
  });

  it.each([
    ["an empty message", []],
    ["a version 1 inputs message", [1, 0, 0, 0, 0, 1, 0]],
    ["a version 1 snapshot", [4, 0, 0, 0, 0, 0, 0, 0]],
    ["an unknown type", [9]],
    ["inputs with no buttons but a first tick", [5, 0, 3, 0]],
    ["inputs claiming too many buttons", [5, 0, 0, MAX_INPUTS + 1, ...Array<number>(MAX_INPUTS + 1).fill(0)]],
    ["a padded varint", [5, 0x80, 0, 0, 0]],
    ["a varint past 32 bits", [5, 0xff, 0xff, 0xff, 0xff, 0x10, 0, 0]],
    ["a varint of six bytes", [5, 0x80, 0x80, 0x80, 0x80, 0x80, 0, 0, 0]],
    ["a delta base before tick 0", [6, 1, 2, 0, 0]],
    ["too many seats", [6, 0, 0, MAX_SEATS + 1]],
    ["a seat past MAX_SEATS", [6, 0, 0, 1, MAX_SEATS, 0, 0, 0]],
    ["a seat twice", [6, 0, 0, 2, 3, 0, 0, 3, 0, 0, 0]],
    ["a relay past MAX_RELAYED", [6, 0, 0, 1, 0, 0, MAX_RELAYED + 1]],
    ["an empty run", [6, 0, 0, 1, 0, 0, 1, 1, 4, 0]],
    ["a run past the span", [6, 0, 0, 1, 0, 0, 1, 5, 4, 0]],
    ["two gap runs in a row", [6, 0, 0, 1, 0, 0, 3, 2, 2, 3, 4, 0]],
    ["the same input in two runs", [6, 0, 0, 1, 0, 0, 2, 3, 4, 3, 4, 0]],
    ["a relay that ends in a gap", [6, 0, 0, 1, 0, 0, 2, 3, 4, 2, 0]],
    ["a run cut short", [6, 0, 0, 1, 0, 0, 1, 3]],
    ["a state past MAX_STATE_BYTES", [6, 0, 0, 0, 0x81, 0x20]],
    ["a state cut short", [6, 0, 0, 0, 2, 7]],
  ])("rejects %s", (_name, bytes) => {
    expect(decodeGameMessage(new Uint8Array(bytes), 2)).toBeNull();
  });

  it("reads ping and pong as version 1 does, and nothing of an unknown version", () => {
    const ping = encodeGameMessage({ type: "ping", clientTime: 3 }, 2);
    expect(ping).toEqual(encodeGameMessage({ type: "ping", clientTime: 3 }));
    expect(decodeGameMessage(ping, 3)).toBeNull();
    expect(decodeGameMessage(encodeGameMessage({ type: "inputs", firstTick: 1, buttons: [1] }, 2))).toBeNull();
  });

  it.each<[GameMessage, number]>([
    [{ type: "inputs", firstTick: 1, buttons: [] }, 2],
    [{ type: "inputs", firstTick: 0, buttons: [256] }, 2],
    [{ type: "inputs", firstTick: 0, buttons: Array<number>(MAX_INPUTS + 1).fill(0) }, 2],
    [{ type: "inputs", firstTick: 0, buttons: [0], ack: 0xffff_ffff }, 2],
    [{ type: "inputs", firstTick: 0, buttons: [0], ack: 0 }, 1],
    [{ type: "snapshot", tick: 5, base: 5, seats: [], state: new Uint8Array() }, 2],
    [{ type: "snapshot", tick: 5, base: 1, seats: [], state: new Uint8Array() }, 1],
    [{ type: "snapshot", tick: 1.5, seats: [], state: new Uint8Array() }, 2],
    [{ type: "snapshot", tick: 0, seats: [], state: new Uint8Array(MAX_STATE_BYTES + 1) }, 2],
    [{ type: "snapshot", tick: 0, seats: [{ seat: 0, applied: 0, relayed: [1, null] }], state: new Uint8Array() }, 2],
    [{ type: "snapshot", tick: 0, seats: [{ seat: 0, applied: 300, relayed: [] }], state: new Uint8Array() }, 2],
    [{ type: "snapshot", tick: 0, seats: [{ seat: MAX_SEATS, applied: 0, relayed: [] }], state: new Uint8Array() }, 2],
    [
      {
        type: "snapshot",
        tick: 0,
        seats: [
          { seat: 2, applied: 0, relayed: [] },
          { seat: 1, applied: 0, relayed: [] },
        ],
        state: new Uint8Array(),
      },
      2,
    ],
    [
      {
        type: "snapshot",
        tick: 0,
        seats: [
          { seat: 1, applied: 0, relayed: [] },
          { seat: 1, applied: 0, relayed: [] },
        ],
        state: new Uint8Array(),
      },
      2,
    ],
    [{ type: "ping", clientTime: 0 }, 3],
  ])("refuses to encode %j in version %i", (m, version) => {
    expect(() => encodeGameMessage(m, version)).toThrow(RangeError);
  });
});
