/**
 * The snapshot codec (#69): the game state as a keyframe, or as a delta against a base state the
 * caller names (the `sync-realtime` kit picks the last snapshot the client acknowledged). Pure.
 *
 * Values stay exact: the client re-simulates from a snapshot and its state hash must match the
 * server's, so nothing is rounded. Integers shrink instead: each value is a varint of its
 * difference from a prediction, a zigzag so small differences in either direction are small.
 *
 * Layout (every number a varint unless it says a byte; "signed" is a zigzag varint):
 *
 * - **Header** (one byte): `SNAPSHOT_CODEC_VERSION << 1 | kind`, kind 0 a keyframe, 1 a delta.
 * - **Keyframe:** the tick; the level id (its length as a byte, 1 to `MAX_ID`, then each UTF-16
 *   code unit); the camera's x (signed); the number of seats (a byte); per seat every field of
 *   `SEAT_FIELDS` in order, signed; the number of objects (a byte, at most `MAX_OBJECTS`); each
 *   object's value (#70: a plate or button 0 or 1, a gate's opening 0 to `gateTicks`); the level's
 *   start tick and done tick (#73; the done tick 0 while the level is played, otherwise after the
 *   start tick; both at most the tick).
 * - **Delta:** the ticks since the base (1 to `MAX_DELTA_GAP`); a change mask (bit 0 the camera,
 *   bit `1 + i` seat `i`, bit `1 + seats` the objects, bit `2 + seats` the level's ticks); the camera's change if its bit is set
 *   (signed); per changed seat a field mask over `SEAT_FIELDS` and, for each field in it, the value's
 *   difference from the field's prediction (signed, never 0); if the objects' bit is set, the number
 *   of changed objects (at least 1) and per changed object, in index order, the index's gap after
 *   the one before (the first: the index itself) and the value's difference (signed, never 0); if
 *   the level's bit is set, a mask (bit 0 the start tick, bit 1 the done tick, never 0) and each
 *   changed value's difference modulo 2^32 (signed, never 0). A delta keeps the base's level, seats and objects count; anything else is a keyframe
 *   (`encodeSnapshot` picks).
 *
 * Predictions: a position moves by the mean of the base's and the new speed over the gap; a vertical
 * speed other than 0 gains gravity each tick up to the terminal speed; a fallen body's wait other
 * than 0 grows by the gap; every other value, an object's and the level's ticks included, is
 * predicted unchanged. So a body at rest or running at top speed costs
 * nothing, and one falling freely costs at most a small position correction.
 *
 * Every byte string has at most one meaning and every state one encoding: the decoder refuses a
 * padded varint, a mask bit for an unchanged value, an unknown kind or bytes left over.
 *
 * A mechanic adds its state here (README.md → Wire codecs): a seat field is a row of
 * `SEAT_FIELDS`, and either change is a new `SNAPSHOT_CODEC_VERSION`. The objects part (#70), the
 * seats' `seated`, `fallen` and `respawns` and the level's ticks (#73) were added to version 1
 * before it first shipped, so they are not a new version.
 */
import { fromRaw } from "../fixed.ts";
import { INPUT_MASK } from "../input.ts";
import { MAX_ID, MAX_OBJECTS } from "../level.ts";
import { type HurtomState, MAX_COUNT, type SeatState, TICK_TUNING } from "../sim.ts";
import { MAX_COLS, MAX_SEATS, TILE_RAW, VIEW_COLS } from "../world.ts";
import {
  ByteReader,
  ByteWriter,
  type DecodeError,
  type Decoded,
  MAX_U32,
  MAX_VARINT_BYTES,
  decoded,
  refused,
} from "./bytes.ts";

/** The snapshot codec's version; the high seven bits of every snapshot's first byte. */
export const SNAPSHOT_CODEC_VERSION = 1;
/** A delta's base is at most this many ticks older than its state (4 s at the 256 Hz tick). */
export const MAX_DELTA_GAP = 1024;

const KEYFRAME = 0;
const DELTA = 1;
const I32_MIN = -0x8000_0000;
const I32_MAX = 0x7fff_ffff;
/** The camera's largest left edge: the widest level's end. */
const MAX_CAMERA_X = (MAX_COLS - VIEW_COLS) * TILE_RAW;
/** A body's left edge stays inside the widest level. */
const MAX_BODY_X = MAX_COLS * TILE_RAW;

type SeatKey = keyof SeatState;

/** One field of a seat on the wire. */
interface SeatField {
  readonly key: SeatKey;
  /** The smallest and largest value the state can hold. */
  readonly min: number;
  readonly max: number;
  /** The value predicted from the base seat, the seat's fields decoded so far and the gap in ticks. */
  readonly predict?: (base: SeatState, next: Readonly<Record<SeatKey, number>>, gap: number) => number;
}

/**
 * The vertical speed `gap` ticks after `vy`: unchanged at 0 (a body on the ground or a head, the
 * common case), otherwise gravity added each tick up to the terminal speed (a body in the air).
 */
const falling = (vy: number, gap: number): number =>
  vy === 0 ? 0 : Math.min((vy + Math.imul(gap, TICK_TUNING.gravity)) | 0, TICK_TUNING.maxFallSpeed);

/**
 * A position `gap` ticks on, moving from speed `from` to speed `to` at a steady rate: the mean of
 * the two speeds over the gap, exact for a constant speed and close for a constant acceleration.
 */
const travelled = (at: number, from: number, to: number, gap: number): number =>
  (at + (Math.imul(gap, (from + to) | 0) >> 1)) | 0;

/**
 * A seat's fields in wire order. A prediction may read only fields above its own, which the decoder
 * has by then: the velocities come before the positions they predict.
 */
export const SEAT_FIELDS: readonly SeatField[] = [
  { key: "input", min: 0, max: INPUT_MASK },
  { key: "vx", min: I32_MIN, max: I32_MAX },
  { key: "vy", min: I32_MIN, max: I32_MAX, predict: (base, _next, gap) => falling(base.vy, gap) },
  { key: "x", min: 0, max: MAX_BODY_X, predict: (base, next, gap) => travelled(base.x, base.vx, next.vx, gap) },
  { key: "y", min: I32_MIN, max: I32_MAX, predict: (base, next, gap) => travelled(base.y, base.vy, next.vy, gap) },
  { key: "coyote", min: 0, max: TICK_TUNING.coyoteTicks },
  { key: "buffer", min: 0, max: TICK_TUNING.bufferTicks },
  { key: "seated", min: 0, max: 1 },
  {
    key: "fallen",
    min: 0,
    max: MAX_COUNT,
    predict: (base, _next, gap) => (base.fallen === 0 ? 0 : Math.min(base.fallen + gap, MAX_COUNT)),
  },
  { key: "respawns", min: 0, max: MAX_COUNT },
];

/** An object's largest value: a gate fully open. */
const MAX_OBJECT_VALUE = TICK_TUNING.gateTicks;

/** The largest keyframe: header, tick, level id, camera, seat count, every seat field at full width, object count and values, the level's ticks. */
export const MAX_SNAPSHOT_BYTES =
  1 +
  MAX_VARINT_BYTES +
  1 +
  MAX_ID * 3 +
  MAX_VARINT_BYTES +
  1 +
  MAX_SEATS * SEAT_FIELDS.length * MAX_VARINT_BYTES +
  1 +
  MAX_OBJECTS * MAX_VARINT_BYTES +
  2 * MAX_VARINT_BYTES;

/** Whether the level's ticks fit the state's tick: started by then, done after the start or not yet (0). */
const ticksValid = (tick: number, startTick: number, doneTick: number): boolean =>
  inRange(startTick, 0, tick) && (doneTick === 0 || (doneTick > startTick && doneTick <= tick));

const inRange = (value: number, min: number, max: number): boolean =>
  Number.isInteger(value) && value >= min && value <= max;

/** `RangeError` unless `state` is one the codec can carry: a caller's bug, never input. */
function checkState(state: HurtomState): void {
  const id = state.levelId;
  if (!inRange(state.tick, 0, MAX_U32)) throw new RangeError(`snapshot: tick ${state.tick}`);
  if (id.length === 0 || id.length > MAX_ID) throw new RangeError(`snapshot: level id ${id}`);
  if (!inRange(state.camera.x, 0, MAX_CAMERA_X)) throw new RangeError(`snapshot: camera ${state.camera.x}`);
  if (state.seats.length > MAX_SEATS) throw new RangeError(`snapshot: ${state.seats.length} seats`);
  for (const seat of state.seats) {
    for (const f of SEAT_FIELDS) {
      if (!inRange(seat[f.key], f.min, f.max)) throw new RangeError(`snapshot: seat ${f.key} ${seat[f.key]}`);
    }
  }
  if (state.objects.length > MAX_OBJECTS) throw new RangeError(`snapshot: ${state.objects.length} objects`);
  for (const value of state.objects) {
    if (!inRange(value, 0, MAX_OBJECT_VALUE)) throw new RangeError(`snapshot: object ${value}`);
  }
  if (!Number.isInteger(state.doneTick) || !ticksValid(state.tick, state.startTick, state.doneTick)) {
    throw new RangeError(`snapshot: level ticks ${state.startTick}, ${state.doneTick} at tick ${state.tick}`);
  }
}

/** The full state; throws a `RangeError` on a state outside the format. */
export function encodeKeyframe(state: HurtomState): Uint8Array {
  checkState(state);
  const out = new ByteWriter(MAX_SNAPSHOT_BYTES);
  out.byte((SNAPSHOT_CODEC_VERSION << 1) | KEYFRAME);
  out.varint(state.tick);
  out.byte(state.levelId.length);
  for (let i = 0; i < state.levelId.length; i++) out.varint(state.levelId.charCodeAt(i));
  out.signed(state.camera.x);
  out.byte(state.seats.length);
  for (const seat of state.seats) for (const f of SEAT_FIELDS) out.signed(seat[f.key]);
  out.byte(state.objects.length);
  for (const value of state.objects) out.varint(value);
  out.varint(state.startTick);
  out.varint(state.doneTick);
  return out.bytes();
}

/** Why `state` cannot be a delta against `base`, or `null` when it can. */
function deltaProblem(base: HurtomState, state: HurtomState): string | null {
  const gap = state.tick - base.tick;
  if (gap < 1 || gap > MAX_DELTA_GAP) return `tick ${state.tick} against base tick ${base.tick}`;
  if (base.levelId !== state.levelId) return "another level";
  if (base.seats.length !== state.seats.length) return "another seat count";
  if (base.objects.length !== state.objects.length) return "another object count";
  return null;
}

/** The predicted value of field `f` of a seat. */
const predicted = (f: SeatField, base: SeatState, next: Record<SeatKey, number>, gap: number): number =>
  f.predict === undefined ? base[f.key] : f.predict(base, next, gap);

/**
 * `state` as a delta against `base`. Throws a `RangeError` when it cannot be one (another level or
 * seat count, a gap outside 1 to `MAX_DELTA_GAP`) or either state is outside the format.
 */
export function encodeDelta(base: HurtomState, state: HurtomState): Uint8Array {
  checkState(base);
  checkState(state);
  const problem = deltaProblem(base, state);
  if (problem !== null) throw new RangeError(`encodeDelta: ${problem}`);
  const gap = state.tick - base.tick;
  const camera = (state.camera.x - base.camera.x) | 0;
  const seats = state.seats.map((seat, i) => {
    // `deltaProblem` checked that the base has this seat.
    const from = base.seats[i] ?? seat;
    const next = blankSeat();
    const diffs = SEAT_FIELDS.map((f) => {
      const diff = (seat[f.key] - predicted(f, from, next, gap)) | 0;
      next[f.key] = seat[f.key];
      return diff;
    });
    return { mask: diffs.reduce((m, d, bit) => (d === 0 ? m : m | (1 << bit)), 0), diffs };
  });
  const objects = state.objects.flatMap((value, i) => {
    const diff = (value - (base.objects[i] ?? value)) | 0;
    return diff === 0 ? [] : [{ i, diff }];
  });
  const ticks = [(state.startTick - base.startTick) | 0, (state.doneTick - base.doneTick) | 0];
  const ticksMask = ticks.reduce((m, d, bit) => (d === 0 ? m : m | (1 << bit)), 0);
  const seatChanges = seats.reduce((m, s, i) => (s.mask === 0 ? m : m | (1 << (i + 1))), camera === 0 ? 0 : 1);
  const objectChanges = objects.length === 0 ? seatChanges : seatChanges | (1 << (seats.length + 1));
  const changes = ticksMask === 0 ? objectChanges : objectChanges + 2 ** (seats.length + 2);

  const out = new ByteWriter(MAX_SNAPSHOT_BYTES);
  out.byte((SNAPSHOT_CODEC_VERSION << 1) | DELTA);
  out.varint(gap);
  out.varint(changes);
  if (camera !== 0) out.signed(camera);
  for (const s of seats) {
    if (s.mask === 0) continue;
    out.varint(s.mask);
    for (const d of s.diffs) if (d !== 0) out.signed(d);
  }
  if (objects.length > 0) {
    out.varint(objects.length);
    let next = 0;
    for (const { i, diff } of objects) {
      out.varint(i - next);
      out.signed(diff);
      next = i + 1;
    }
  }
  if (ticksMask !== 0) {
    out.varint(ticksMask);
    for (const d of ticks) if (d !== 0) out.signed(d);
  }
  return out.bytes();
}

/** A delta against `base` when it can be one, a keyframe otherwise (no base, another level, seat or object count, too old). */
export function encodeSnapshot(state: HurtomState, base: HurtomState | null = null): Uint8Array {
  return base !== null && deltaProblem(base, state) === null ? encodeDelta(base, state) : encodeKeyframe(state);
}

/** Whether the bytes are a delta (so they need a base to decode); `null` when not a snapshot of this version. */
export function snapshotIsDelta(bytes: Uint8Array): boolean | null {
  const header = bytes[0];
  if (header === undefined || header >> 1 !== SNAPSHOT_CODEC_VERSION) return null;
  return (header & 1) === DELTA;
}

function decodeKeyframe(read: ByteReader): Decoded<HurtomState> {
  const tick = read.varint();
  const idLength = read.byte();
  if (read.error === null && (idLength === 0 || idLength > MAX_ID)) return refused("range");
  const codes: number[] = [];
  for (let i = 0; i < idLength; i++) {
    const code = read.varint();
    if (code > 0xffff) return refused("range");
    codes.push(code);
  }
  const cameraX = read.signed();
  if (!inRange(cameraX, 0, MAX_CAMERA_X)) return refused("range");
  const count = read.byte();
  if (count > MAX_SEATS) return refused("range");
  const seats: SeatState[] = [];
  for (let s = 0; s < count; s++) {
    const seat = blankSeat();
    for (const f of SEAT_FIELDS) {
      seat[f.key] = read.signed();
      if (!inRange(seat[f.key], f.min, f.max)) return refused("range");
    }
    seats.push(toSeat(seat));
  }
  const objectCount = read.byte();
  if (objectCount > MAX_OBJECTS) return refused("range");
  const objects: number[] = [];
  for (let i = 0; i < objectCount; i++) {
    const value = read.varint();
    if (value > MAX_OBJECT_VALUE) return refused("range");
    objects.push(value);
  }
  const startTick = read.varint();
  const doneTick = read.varint();
  if (read.error === null && !ticksValid(tick, startTick, doneTick)) return refused("range");
  return finish(read, {
    tick,
    levelId: String.fromCharCode(...codes),
    camera: { x: fromRaw(cameraX) },
    seats,
    objects,
    startTick,
    doneTick,
  });
}

function decodeDelta(read: ByteReader, base: HurtomState | null): Decoded<HurtomState> {
  const gap = read.varint();
  if (read.error === null && (gap === 0 || gap > MAX_DELTA_GAP)) return refused("range");
  const changes = read.varint();
  if (read.error !== null) return refused(read.error);
  if (base === null) return refused("base");
  if (changes >= 2 ** (base.seats.length + 3) || base.tick + gap > MAX_U32) return refused("base");
  let cameraX: number = base.camera.x;
  if ((changes & 1) !== 0) {
    const diff = read.signed();
    if (read.error !== null) return refused(read.error);
    if (diff === 0) return refused("malformed");
    cameraX = (cameraX + diff) | 0;
    if (!inRange(cameraX, 0, MAX_CAMERA_X)) return refused("range");
  }
  const seats: SeatState[] = [];
  for (const [i, from] of base.seats.entries()) {
    // A seat without its bit is exactly where every prediction puts it.
    const changed = (changes & (1 << (i + 1))) !== 0;
    const mask = changed ? read.varint() : 0;
    if (read.error !== null) return refused(read.error);
    if (changed && (mask === 0 || mask >= 1 << SEAT_FIELDS.length)) return refused("malformed");
    const seat = blankSeat();
    for (const [bit, f] of SEAT_FIELDS.entries()) {
      let diff = 0;
      if ((mask & (1 << bit)) !== 0) {
        diff = read.signed();
        if (read.error !== null) return refused(read.error);
        if (diff === 0) return refused("malformed");
      }
      seat[f.key] = (predicted(f, from, seat, gap) + diff) | 0;
      if (!inRange(seat[f.key], f.min, f.max)) return refused("range");
    }
    seats.push(toSeat(seat));
  }
  const objects = [...base.objects];
  if ((changes & (1 << (base.seats.length + 1))) !== 0) {
    // At least one object changed, each listed once, in index order.
    const count = read.varint();
    if (read.error !== null) return refused(read.error);
    if (count === 0 || count > objects.length) return refused("malformed");
    let next = 0;
    for (let k = 0; k < count; k++) {
      const i = next + read.varint();
      const diff = read.signed();
      if (read.error !== null) return refused(read.error);
      if (i >= objects.length || diff === 0) return refused("malformed");
      const value = ((objects[i] ?? 0) + diff) | 0;
      if (!inRange(value, 0, MAX_OBJECT_VALUE)) return refused("range");
      objects[i] = value;
      next = i + 1;
    }
  }
  const ticks = [base.startTick, base.doneTick];
  if (changes >= 2 ** (base.seats.length + 2)) {
    const mask = read.varint();
    if (read.error !== null) return refused(read.error);
    if (mask === 0 || mask > 3) return refused("malformed");
    for (const bit of [0, 1]) {
      if ((mask & (1 << bit)) === 0) continue;
      const diff = read.signed();
      if (read.error !== null) return refused(read.error);
      if (diff === 0) return refused("malformed");
      ticks[bit] = ((ticks[bit] ?? 0) + diff) >>> 0;
    }
  }
  const [startTick = 0, doneTick = 0] = ticks;
  if (!ticksValid(base.tick + gap, startTick, doneTick)) return refused("range");
  return finish(read, {
    tick: base.tick + gap,
    levelId: base.levelId,
    camera: { x: fromRaw(cameraX) },
    seats,
    objects,
    startTick,
    doneTick,
  });
}

/** A seat's fields before they are read; every field is set before it is used. */
const blankSeat = (): Record<SeatKey, number> => ({
  input: 0,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  coyote: 0,
  buffer: 0,
  seated: 0,
  fallen: 0,
  respawns: 0,
});

/** A seat from its decoded fields, positions and speeds as `Fx`. */
const toSeat = (s: Record<SeatKey, number>): SeatState => ({
  input: s.input,
  x: fromRaw(s.x),
  y: fromRaw(s.y),
  vx: fromRaw(s.vx),
  vy: fromRaw(s.vy),
  coyote: s.coyote,
  buffer: s.buffer,
  seated: s.seated,
  fallen: s.fallen,
  respawns: s.respawns,
});

function finish(read: ByteReader, state: HurtomState): Decoded<HurtomState> {
  const error: DecodeError | null = read.end();
  return error === null ? decoded(state) : refused(error);
}

/**
 * Decodes a snapshot: a keyframe alone, a delta against `base`, which must be the state it was
 * encoded against (the kit knows it from the acknowledged tick). Says why the bytes are not one
 * snapshot instead of throwing, and reads at most `MAX_SNAPSHOT_BYTES`.
 */
export function decodeSnapshot(bytes: Uint8Array, base: HurtomState | null = null): Decoded<HurtomState> {
  if (bytes.length > MAX_SNAPSHOT_BYTES) return refused("too-long");
  const read = new ByteReader(bytes);
  const header = read.byte();
  if (read.error !== null) return refused(read.error);
  if (header >> 1 !== SNAPSHOT_CODEC_VERSION) return refused("version");
  return (header & 1) === KEYFRAME ? decodeKeyframe(read) : decodeDelta(read, base);
}

/**
 * Room snapshot migration (the game contract's `SnapshotCodec.migrate`): keyframe bytes of codec
 * version `from` lifted to the current version. Version 1 is the only one so far, so it passes
 * through; any other version is `null`.
 */
export const migrateSnapshot = (from: number, bytes: Uint8Array): Uint8Array | null =>
  from === SNAPSHOT_CODEC_VERSION ? bytes : null;
