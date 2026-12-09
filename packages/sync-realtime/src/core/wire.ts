/**
 * The game channel's binary messages (ADR-0005 → Decision 3–4; engineering.md → Netcode: no JSON
 * on the hot path). Little-endian, with a one-byte type first. The same bytes travel over the
 * WebRTC DataChannel and, as binary frames, over the WebSocket. Decoding is strict and bounded:
 * anything malformed is `null`, never an exception.
 */

export const MESSAGE_TYPE = { inputs: 1, ping: 2, pong: 3, snapshot: 4 } as const;

/** At most this many ticks of inputs in one message: covers the redundancy window at 256 Hz. */
export const MAX_INPUTS = 64;
/** At most this many relayed inputs per seat in one snapshot. */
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
  /** Inputs the server already holds for the ticks after the snapshot, from `tick + 1` on. */
  readonly relayed: readonly number[];
}

/** Server → client: a netcode snapshot (a keyframe: the full state) with relayed inputs. */
export interface SnapshotMessage {
  readonly type: "snapshot";
  readonly tick: number;
  readonly seats: readonly SeatInputsView[];
  readonly state: Uint8Array;
}

export type ClientGameMessage = InputsMessage | PingMessage;
export type ServerGameMessage = PongMessage | SnapshotMessage;
export type GameMessage = ClientGameMessage | ServerGameMessage;

const isByte = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= 0xff;
const isU32 = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= MAX_U32;

/** Encodes a message; throws on values outside the format (a bug in the caller, never input). */
export function encodeGameMessage(message: GameMessage): Uint8Array {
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
    if (!isByte(s.seat) || !isByte(s.applied) || s.relayed.length > MAX_RELAYED || !s.relayed.every(isByte)) {
      throw new RangeError("snapshot seat out of range");
    }
    size += 3 + s.relayed.length;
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
    out.set(s.relayed, at + 3);
    at += 3 + s.relayed.length;
  }
  view.setUint16(at, state.length, true);
  out.set(state, at + 2);
  return out;
}

/** Decodes a message, or `null` when the bytes are not exactly one valid message. */
export function decodeGameMessage(bytes: Uint8Array): GameMessage | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = bytes[0];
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
    const relayedCount = bytes[at + 2] ?? 0;
    if (relayedCount > MAX_RELAYED || at + 3 + relayedCount > bytes.length) return null;
    seats.push({
      seat: bytes[at] ?? 0,
      applied: bytes[at + 1] ?? 0,
      relayed: [...bytes.subarray(at + 3, at + 3 + relayedCount)],
    });
    at += 3 + relayedCount;
  }
  if (at + 2 > bytes.length) return null;
  const length = view.getUint16(at, true);
  if (length > MAX_STATE_BYTES || at + 2 + length !== bytes.length) return null;
  return { type: "snapshot", tick, seats, state: bytes.slice(at + 2) };
}
