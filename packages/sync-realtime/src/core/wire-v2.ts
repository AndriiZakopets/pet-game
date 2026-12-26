/**
 * Game channel version 2 (room protocol 2, #69): the v1 messages plus an acknowledgement in the
 * client's inputs, a delta base in the snapshot and a run-length relay of scheduled inputs.
 * `ping` and `pong` are the same bytes as in version 1. Decoding is strict and bounded: anything
 * malformed is `null`, never an exception, and every message has exactly one encoding.
 *
 * - **inputs** (type 5): `ack` (varint: the snapshot tick + 1, 0 for none), the first tick
 *   (varint; 0 when there are no inputs), the count (one byte, 0 to `MAX_INPUTS`; 0 is an
 *   acknowledgement alone, which a spectator sends), then one byte per tick.
 * - **snapshot** (type 6): the tick (varint), the delta base (varint: ticks back to the base, 0
 *   for a keyframe), the seat count (one byte), per seat its seat, its applied input (one byte
 *   each), the relay span (varint, at most `MAX_RELAYED`) and the relay as runs: a varint
 *   `length << 1 | present`, then one byte when present. Runs fill the span exactly, a run
 *   never repeats the run before it (two gaps, or the same input twice) and the last is present.
 *   Then the state's length (varint, at most `MAX_STATE_BYTES`) and the state bytes, which the
 *   game reads (against the base for a delta).
 */
import type { InputsMessage, SeatInputsView, SnapshotMessage } from "./wire.ts";

export const MESSAGE_TYPE_V2 = { inputs: 5, snapshot: 6 } as const;

const MAX_U32 = 0xffff_ffff;

/** Bytes appended to a growing list; sizes here are small and bounded by the callers. */
class Writer {
  readonly out: number[] = [];
  byte(value: number): void {
    this.out.push(value);
  }
  varint(value: number): void {
    let rest = value;
    while (rest > 0x7f) {
      this.out.push((rest & 0x7f) | 0x80);
      rest = Math.floor(rest / 128);
    }
    this.out.push(rest);
  }
  bytes(): Uint8Array<ArrayBuffer> {
    return Uint8Array.from(this.out);
  }
}

/** Reads front to back; a read past the end or a padded or oversized varint sets `failed`. */
class Reader {
  private readonly input: Uint8Array;
  private at = 0;
  failed = false;
  constructor(input: Uint8Array) {
    this.input = input;
  }
  byte(): number {
    const value = this.input[this.at];
    if (value === undefined) {
      this.failed = true;
      return 0;
    }
    this.at++;
    return value;
  }
  varint(): number {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const b = this.byte();
      if (this.failed) return 0;
      value += (b & 0x7f) * 2 ** (7 * i);
      if ((b & 0x80) === 0) {
        if ((i > 0 && b === 0) || value > MAX_U32) this.failed = true;
        return this.failed ? 0 : value;
      }
    }
    this.failed = true;
    return 0;
  }
  slice(length: number): Uint8Array {
    if (this.at + length > this.input.length) {
      this.failed = true;
      return new Uint8Array();
    }
    const out = this.input.slice(this.at, this.at + length);
    this.at += length;
    return out;
  }
  get done(): boolean {
    return !this.failed && this.at === this.input.length;
  }
}

const isByte = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= 0xff;
const isU32 = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= MAX_U32;

/** Limits shared with version 1, passed in so this file does not import values from `wire.ts`. */
export interface Limits {
  readonly maxInputs: number;
  readonly maxRelayed: number;
  readonly maxSeats: number;
  readonly maxStateBytes: number;
}

export function encodeInputsV2(message: InputsMessage, limits: Limits): Uint8Array<ArrayBuffer> {
  const { firstTick, buttons } = message;
  const ack = message.ack ?? null;
  const empty = buttons.length === 0;
  if (
    !isU32(firstTick) ||
    (empty && firstTick !== 0) ||
    buttons.length > limits.maxInputs ||
    !buttons.every(isByte) ||
    (ack !== null && !(isU32(ack) && ack < MAX_U32))
  ) {
    throw new RangeError("inputs message out of range");
  }
  const out = new Writer();
  out.byte(MESSAGE_TYPE_V2.inputs);
  out.varint(ack === null ? 0 : ack + 1);
  out.varint(firstTick);
  out.byte(buttons.length);
  for (const b of buttons) out.byte(b);
  return out.bytes();
}

export function decodeInputsV2(bytes: Uint8Array, limits: Limits): InputsMessage | null {
  const read = new Reader(bytes.subarray(1));
  const ack = read.varint();
  const firstTick = read.varint();
  const count = read.byte();
  if (read.failed || count > limits.maxInputs || (count === 0 && firstTick !== 0)) return null;
  const buttons = Array.from(read.slice(count));
  if (!read.done) return null;
  return ack === 0 ? { type: "inputs", firstTick, buttons } : { type: "inputs", firstTick, buttons, ack: ack - 1 };
}

/** A relay as runs of equal values (`null` for a gap). */
function runsOf(relayed: readonly (number | null)[]): { length: number; value: number | null }[] {
  const runs: { length: number; value: number | null }[] = [];
  for (const value of relayed) {
    const last = runs.at(-1);
    if (last !== undefined && last.value === value) last.length++;
    else runs.push({ length: 1, value });
  }
  return runs;
}

export function encodeSnapshotV2(message: SnapshotMessage, limits: Limits): Uint8Array<ArrayBuffer> {
  const { tick, seats, state } = message;
  const base = message.base ?? null;
  if (
    !isU32(tick) ||
    seats.length > limits.maxSeats ||
    state.length > limits.maxStateBytes ||
    (base !== null && !(isU32(base) && base < tick))
  ) {
    throw new RangeError("snapshot out of range");
  }
  const out = new Writer();
  out.byte(MESSAGE_TYPE_V2.snapshot);
  out.varint(tick);
  out.varint(base === null ? 0 : tick - base);
  out.byte(seats.length);
  let previousSeat = -1;
  for (const s of seats) {
    const present = s.relayed.filter((bits) => bits !== null);
    // What the decoder refuses, the encoder never writes: seats below maxSeats, in increasing order.
    if (
      !Number.isInteger(s.seat) ||
      s.seat <= previousSeat ||
      s.seat >= limits.maxSeats ||
      !isByte(s.applied) ||
      s.relayed.length > limits.maxRelayed ||
      !present.every(isByte) ||
      (s.relayed.length > 0 && s.relayed.at(-1) === null)
    ) {
      throw new RangeError("snapshot seat out of range");
    }
    previousSeat = s.seat;
    out.byte(s.seat);
    out.byte(s.applied);
    out.varint(s.relayed.length);
    for (const run of runsOf(s.relayed)) {
      out.varint(run.length * 2 + (run.value === null ? 0 : 1));
      if (run.value !== null) out.byte(run.value);
    }
  }
  out.varint(state.length);
  for (const b of state) out.byte(b);
  return out.bytes();
}

export function decodeSnapshotV2(bytes: Uint8Array, limits: Limits): SnapshotMessage | null {
  const read = new Reader(bytes.subarray(1));
  const tick = read.varint();
  const gap = read.varint();
  const count = read.byte();
  if (read.failed || count > limits.maxSeats || gap > tick) return null;
  const seats: SeatInputsView[] = [];
  for (let i = 0; i < count; i++) {
    const seat = read.byte();
    const applied = read.byte();
    const span = read.varint();
    if (read.failed || span > limits.maxRelayed) return null;
    // Seats come in increasing order (snapshotOf sorts them), so a seat appears at most once.
    if (seat >= limits.maxSeats || seat <= (seats.at(-1)?.seat ?? -1)) return null;
    const relayed: (number | null)[] = [];
    let previous: number | null | undefined;
    while (relayed.length < span) {
      const header = read.varint();
      const length = Math.floor(header / 2);
      const value = header % 2 === 1 ? read.byte() : null;
      // Runs are at least one tick, fit the span and never repeat the run before them.
      if (read.failed || length === 0 || relayed.length + length > span || value === previous) return null;
      for (let t = 0; t < length; t++) relayed.push(value);
      previous = value;
    }
    if (span > 0 && previous === null) return null;
    seats.push({ seat, applied, relayed });
  }
  const length = read.varint();
  if (read.failed || length > limits.maxStateBytes) return null;
  const state = read.slice(length);
  if (!read.done) return null;
  const snapshot: SnapshotMessage = { type: "snapshot", tick, seats, state };
  return gap === 0 ? snapshot : { ...snapshot, base: tick - gap };
}
