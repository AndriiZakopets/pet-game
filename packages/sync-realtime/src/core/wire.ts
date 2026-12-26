/**
 * The game channel's binary messages (ADR-0005 → Decision 3–4; engineering.md → Netcode: no JSON
 * on the hot path). Little-endian, with a one-byte type first. The same bytes travel over the
 * WebRTC DataChannel and, as binary frames, over the WebSocket. Decoding is strict and bounded:
 * anything malformed is `null`, never an exception.
 *
 * Versioned with the room protocol (live-compatibility.md rule 2): a connection speaks the game
 * channel version of the protocol its handshake negotiated. Version 1 is this file's layout;
 * version 2 (`wire-v2.ts`, #69) adds acknowledgements, the delta base and a run-length relay.
 */
import { MESSAGE_TYPE_V2, decodeInputsV2, decodeSnapshotV2, encodeInputsV2, encodeSnapshotV2 } from "./wire-v2.ts";

export const MESSAGE_TYPE = { inputs: 1, ping: 2, pong: 3, snapshot: 4 } as const;

/** The game channel version this build writes; it is the room protocol version (`PROTOCOL_VERSION`). */
export const GAME_CHANNEL_VERSION = 2;
/** The oldest game channel version this build still reads and writes (N-1). */
export const MIN_GAME_CHANNEL_VERSION = 1;

/** At most this many ticks of inputs in one message: covers the redundancy window at 256 Hz. */
export const MAX_INPUTS = 64;
/** A snapshot relays a seat's inputs for at most this many ticks after its own. */
export const MAX_RELAYED = 64;
export const MAX_SEATS = 16;
/** A game's encoded state is at most this long. */
export const MAX_STATE_BYTES = 4_096;
const MAX_U32 = 0xffff_ffff;

/** Client → server: the client's own inputs for ticks `firstTick`, `firstTick + 1`, … */
export interface InputsMessage {
  readonly type: "inputs";
  readonly firstTick: number;
  readonly buttons: readonly number[];
  /**
   * Version 2: the tick of the latest snapshot the client applied, which the server may delta
   * against; absent before the first. Version 1 carries none.
   */
  readonly ack?: number;
}

/** Client → server: a clock-sync probe; `clientTime` comes back unchanged in the pong. */
export interface PingMessage {
  readonly type: "ping";
  readonly clientTime: number;
}

/** Server → client: the answer to a ping, with the server's tick (fractional) when it answered. */
export interface PongMessage {
  readonly type: "pong";
  readonly clientTime: number;
  readonly serverTick: number;
}

export interface SeatInputsView {
  readonly seat: number;
  /** The input the server applied at the snapshot's tick. */
  readonly applied: number;
  /**
   * Every input the server already holds for the ticks after the snapshot (ADR-0005 → Decision 4):
   * `relayed[i]` is for tick `tick + 1 + i`, `null` where none arrived yet. A gap never hides
   * the inputs after it.
   */
  readonly relayed: readonly (number | null)[];
}

/**
 * Server → client: a netcode snapshot with relayed inputs. Version 1, a keyframe (the full state);
 * per seat: seat, applied, span (ticks covered), a presence bitmap of `ceil(span / 8)` bytes (bit
 * i: tick + 1 + i), then one byte per present input. Version 2 (`wire-v2.ts`) adds the delta base
 * and relays the inputs as runs; the server sends deltas when the game has a delta codec (`core/delta.ts`).
 */
export interface SnapshotMessage {
  readonly type: "snapshot";
  readonly tick: number;
  readonly seats: readonly SeatInputsView[];
  readonly state: Uint8Array;
  /**
   * Version 2: the tick of the snapshot `state` is a delta against (the game reads it against that
   * state); absent for a keyframe. Version 1 has only keyframes.
   */
  readonly base?: number;
}

export type ClientGameMessage = InputsMessage | PingMessage;
export type ServerGameMessage = PongMessage | SnapshotMessage;
export type GameMessage = ClientGameMessage | ServerGameMessage;

const isByte = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= 0xff;
const isU32 = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= MAX_U32;

const LIMITS = { maxInputs: MAX_INPUTS, maxRelayed: MAX_RELAYED, maxSeats: MAX_SEATS, maxStateBytes: MAX_STATE_BYTES };

/**
 * Encodes a message in game channel `version` (1 by default); throws on values outside the format
 * or the version (a bug in the caller, never input): version 1 carries no `ack` or `base`.
 */
export function encodeGameMessage(message: GameMessage, version = MIN_GAME_CHANNEL_VERSION): Uint8Array<ArrayBuffer> {
  if (version !== 1 && version !== 2) throw new RangeError(`game channel version ${version}`);
  if (version === 2 && message.type === "inputs") return encodeInputsV2(message, LIMITS);
  if (version === 2 && message.type === "snapshot") return encodeSnapshotV2(message, LIMITS);
  if (
    (message.type === "inputs" && message.ack !== undefined) ||
    (message.type === "snapshot" && message.base !== undefined)
  ) {
    throw new RangeError("game channel version 1 carries no ack or delta base");
  }
  if (message.type === "inputs") {
    const { firstTick, buttons } = message;
    if (!isU32(firstTick) || buttons.length === 0 || buttons.length > MAX_INPUTS || !buttons.every(isByte)) {
      throw new RangeError("inputs message out of range");
    }
    const out = new Uint8Array(6 + buttons.length);
    const view = new DataView(out.buffer);
    out[0] = MESSAGE_TYPE.inputs;
    view.setUint32(1, firstTick, true);
    out[5] = buttons.length;
    out.set(buttons, 6);
    return out;
  }
  if (message.type === "ping") {
    const out = new Uint8Array(9);
    out[0] = MESSAGE_TYPE.ping;
    new DataView(out.buffer).setFloat64(1, message.clientTime, true);
    return out;
  }
  if (message.type === "pong") {
    const out = new Uint8Array(17);
    const view = new DataView(out.buffer);
    out[0] = MESSAGE_TYPE.pong;
    view.setFloat64(1, message.clientTime, true);
    view.setFloat64(9, message.serverTick, true);
    return out;
  }
  const { tick, seats, state } = message;
  if (!isU32(tick) || seats.length > MAX_SEATS || state.length > MAX_STATE_BYTES) {
    throw new RangeError("snapshot out of range");
  }
  let size = 6 + 2 + state.length;
  for (const s of seats) {
    const present = s.relayed.filter((bits) => bits !== null);
    if (!isByte(s.seat) || !isByte(s.applied) || s.relayed.length > MAX_RELAYED || !present.every(isByte)) {
      throw new RangeError("snapshot seat out of range");
    }
    size += 3 + Math.ceil(s.relayed.length / 8) + present.length;
  }
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out[0] = MESSAGE_TYPE.snapshot;
  view.setUint32(1, tick, true);
  out[5] = seats.length;
  let at = 6;
  for (const s of seats) {
    out[at] = s.seat;
    out[at + 1] = s.applied;
    out[at + 2] = s.relayed.length;
    const mask = at + 3;
    let value = mask + Math.ceil(s.relayed.length / 8);
    s.relayed.forEach((bits, i) => {
      if (bits === null) return;
      out[mask + (i >> 3)] = (out[mask + (i >> 3)] ?? 0) | (1 << (i & 7));
      out[value++] = bits;
    });
    at = value;
  }
  view.setUint16(at, state.length, true);
  out.set(state, at + 2);
  return out;
}

/**
 * Decodes a message of game channel `version` (1 by default), or `null` when the bytes are not
 * exactly one valid message of that version.
 */
export function decodeGameMessage(bytes: Uint8Array, version = MIN_GAME_CHANNEL_VERSION): GameMessage | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = bytes[0];
  if (version === 2) {
    if (type === MESSAGE_TYPE_V2.inputs) return decodeInputsV2(bytes, LIMITS);
    if (type === MESSAGE_TYPE_V2.snapshot) return decodeSnapshotV2(bytes, LIMITS);
    if (type !== MESSAGE_TYPE.ping && type !== MESSAGE_TYPE.pong) return null;
  } else if (version !== 1) return null;
  if (type === MESSAGE_TYPE.inputs) {
    if (bytes.length < 7) return null;
    const count = bytes[5] ?? 0;
    if (count === 0 || count > MAX_INPUTS || bytes.length !== 6 + count) return null;
    return { type: "inputs", firstTick: view.getUint32(1, true), buttons: [...bytes.subarray(6)] };
  }
  if (type === MESSAGE_TYPE.ping) {
    if (bytes.length !== 9) return null;
    const clientTime = view.getFloat64(1, true);
    return Number.isFinite(clientTime) ? { type: "ping", clientTime } : null;
  }
  if (type === MESSAGE_TYPE.pong) {
    if (bytes.length !== 17) return null;
    const clientTime = view.getFloat64(1, true);
    const serverTick = view.getFloat64(9, true);
    return Number.isFinite(clientTime) && Number.isFinite(serverTick) ? { type: "pong", clientTime, serverTick } : null;
  }
  if (type === MESSAGE_TYPE.snapshot) return decodeSnapshot(bytes, view);
  return null;
}

function decodeSnapshot(bytes: Uint8Array, view: DataView): SnapshotMessage | null {
  if (bytes.length < 8) return null;
  const tick = view.getUint32(1, true);
  const count = bytes[5] ?? 0;
  if (count > MAX_SEATS) return null;
  const seats: SeatInputsView[] = [];
  let at = 6;
  for (let i = 0; i < count; i++) {
    if (at + 3 > bytes.length) return null;
    const span = bytes[at + 2] ?? 0;
    const maskBytes = Math.ceil(span / 8);
    if (span > MAX_RELAYED || at + 3 + maskBytes > bytes.length) return null;
    const mask = at + 3;
    // Bits past the span must be clear, so every snapshot has exactly one encoding.
    if (span % 8 !== 0 && (bytes[mask + maskBytes - 1] ?? 0) >> (span % 8) !== 0) return null;
    let value = mask + maskBytes;
    const relayed: (number | null)[] = [];
    for (let t = 0; t < span; t++) {
      if ((((bytes[mask + (t >> 3)] ?? 0) >> (t & 7)) & 1) === 0) relayed.push(null);
      else {
        const bits = bytes[value++];
        if (bits === undefined) return null;
        relayed.push(bits);
      }
    }
    // Seats come in increasing order (snapshotOf sorts them), so a seat appears at most once.
    const seat = bytes[at] ?? 0;
    if (seat >= MAX_SEATS || seat <= (seats.at(-1)?.seat ?? -1)) return null;
    seats.push({ seat, applied: bytes[at + 1] ?? 0, relayed });
    at = value;
  }
  if (at + 2 > bytes.length) return null;
  const length = view.getUint16(at, true);
  if (length > MAX_STATE_BYTES || at + 2 + length !== bytes.length) return null;
  return { type: "snapshot", tick, seats, state: bytes.slice(at + 2) };
}
