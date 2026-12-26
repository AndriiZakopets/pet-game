import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { fromRaw } from "../fixed.ts";
import { INPUT, INPUT_MASK } from "../input.ts";
import { type Level, MAX_ID, MAX_OBJECTS } from "../level.ts";
import { levelById } from "../levels/index.ts";
import { type HurtomState, MAX_COUNT, type SeatState, TICK_TUNING, hashState, initState, step } from "../sim.ts";
import { MAX_COLS, MAX_SEATS, TILE_RAW, VIEW_COLS } from "../world.ts";
import { MAX_U32 } from "./bytes.ts";
import {
  MAX_DELTA_GAP,
  MAX_SNAPSHOT_BYTES,
  SEAT_FIELDS,
  SNAPSHOT_CODEC_VERSION,
  decodeSnapshot,
  encodeDelta,
  encodeKeyframe,
  encodeSnapshot,
  migrateSnapshot,
  snapshotIsDelta,
} from "./snapshot.ts";

const I32 = { min: -0x8000_0000, max: 0x7fff_ffff };
const MAX_CAMERA_X = (MAX_COLS - VIEW_COLS) * TILE_RAW;

const seatArb: fc.Arbitrary<SeatState> = fc
  .record({
    input: fc.integer({ min: 0, max: INPUT_MASK }),
    x: fc.integer({ min: 0, max: MAX_COLS * TILE_RAW }),
    y: fc.integer(I32),
    vx: fc.oneof(fc.integer({ min: -100_000, max: 100_000 }), fc.integer(I32)),
    vy: fc.oneof(fc.integer({ min: -100_000, max: 100_000 }), fc.integer(I32)),
    coyote: fc.integer({ min: 0, max: TICK_TUNING.coyoteTicks }),
    buffer: fc.integer({ min: 0, max: TICK_TUNING.bufferTicks }),
    seated: fc.integer({ min: 0, max: 1 }),
    fallen: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 2_000 }), fc.integer({ min: 0, max: MAX_COUNT })),
    respawns: fc.oneof(fc.integer({ min: 0, max: 20 }), fc.integer({ min: 0, max: MAX_COUNT })),
  })
  .map((s) => ({ ...s, x: fromRaw(s.x), y: fromRaw(s.y), vx: fromRaw(s.vx), vy: fromRaw(s.vy) }));

/** An object's value: a plate or button 0 or 1, a gate's opening up to `gateTicks`. */
const objectArb = fc.integer({ min: 0, max: TICK_TUNING.gateTicks });

/** A level's start and done ticks valid at `tick`: started by then, done after the start or not yet (0). */
const ticksArb = (tick: number): fc.Arbitrary<{ startTick: number; doneTick: number }> =>
  fc.integer({ min: 0, max: tick }).chain((startTick) =>
    fc.record({
      startTick: fc.constant(startTick),
      doneTick:
        startTick < tick ? fc.oneof(fc.constant(0), fc.integer({ min: startTick + 1, max: tick })) : fc.constant(0),
    }),
  );

/** Any state the codec carries. */
const stateArb: fc.Arbitrary<HurtomState> = fc
  .record({
    tick: fc.integer({ min: 0, max: MAX_U32 - MAX_DELTA_GAP }),
    levelId: fc.string({ minLength: 1, maxLength: MAX_ID, unit: "binary" }),
    camera: fc.integer({ min: 0, max: MAX_CAMERA_X }),
    seats: fc.array(seatArb, { maxLength: MAX_SEATS }),
    objects: fc.array(objectArb, { maxLength: MAX_OBJECTS }),
  })
  .chain((s) => ticksArb(s.tick).map((ticks) => ({ ...s, ...ticks, camera: { x: fromRaw(s.camera) } })));

const X_FIELD = SEAT_FIELDS.findIndex((f) => f.key === "x");
const Y_FIELD = SEAT_FIELDS.findIndex((f) => f.key === "y");

/** A later state of the same level and seats: each field kept, predicted or new. */
const pairArb: fc.Arbitrary<[HurtomState, HurtomState]> = stateArb.chain((base) =>
  fc
    .record({
      gap: fc.integer({ min: 1, max: MAX_DELTA_GAP }),
      camera: fc.option(fc.integer({ min: 0, max: MAX_CAMERA_X }), { nil: undefined }),
      seats: fc.tuple(
        ...base.seats.map(() =>
          fc.tuple(seatArb, fc.array(fc.nat(2), { minLength: SEAT_FIELDS.length, maxLength: SEAT_FIELDS.length })),
        ),
      ),
      objects: fc.tuple(...base.objects.map((v) => fc.oneof(fc.constant(v), objectArb))),
      ticks: fc.option(fc.nat(), { nil: undefined }),
    })
    .chain((picked) =>
      (picked.ticks === undefined
        ? fc.constant({ startTick: base.startTick, doneTick: base.doneTick })
        : ticksArb(base.tick + picked.gap)
      ).map((ticks) => ({ ...picked, ticks })),
    )
    .map(({ gap, camera, seats, objects, ticks }): [HurtomState, HurtomState] => {
      const next = base.seats.map((from, i) => {
        const [fresh, pick] = nth(seats, i);
        const out: Record<keyof SeatState, number> = { ...from };
        for (const [bit, f] of SEAT_FIELDS.entries()) out[f.key] = pick[bit] === 0 ? from[f.key] : fresh[f.key];
        // Sometimes exactly where the prediction puts it.
        if (pick[X_FIELD] === 2) out.x = (from.x + (Math.imul(gap, (from.vx + out.vx) | 0) >> 1)) | 0;
        if (pick[Y_FIELD] === 2) out.y = (from.y + (Math.imul(gap, (from.vy + out.vy) | 0) >> 1)) | 0;
        if (out.x < 0 || out.x > MAX_COLS * TILE_RAW) out.x = from.x;
        return { ...out, x: fromRaw(out.x), y: fromRaw(out.y), vx: fromRaw(out.vx), vy: fromRaw(out.vy) };
      });
      return [
        base,
        {
          ...base,
          tick: base.tick + gap,
          camera: camera === undefined ? base.camera : { x: fromRaw(camera) },
          seats: next,
          objects,
          ...ticks,
        },
      ];
    }),
);

/** The item at `i`; throws when there is none (a broken test, not a codec failure). */
function nth<T>(list: readonly T[], i: number): T {
  const item = list[i];
  if (item === undefined) throw new Error(`no item ${i}`);
  return item;
}

function testRoom(): Level {
  const level = levelById("test-room");
  if (level === undefined) throw new Error("test-room level missing");
  return level;
}

/** States of a real run: 8 seats on the test room, with the inputs given per tick. */
function run(ticks: number, inputOf: (tick: number, seat: number) => number): HurtomState[] {
  const level = testRoom();
  let state = initState(level, MAX_SEATS);
  const states = [state];
  for (let t = 0; t < ticks; t++) {
    state = step(
      level,
      state,
      Array.from({ length: MAX_SEATS }, (_, s) => inputOf(t, s)),
    );
    states.push(state);
  }
  return states;
}

/** The test room's first state: 8 bodies at rest. */
const START = nth(
  run(0, () => 0),
  0,
);
const START_SEAT = nth(START.seats, 0);

/** The decoded state and its hash, to compare with the state itself. */
const decodedAs = (bytes: Uint8Array, base: HurtomState | null) => {
  const result = decodeSnapshot(bytes, base);
  return { size: bytes.length <= MAX_SNAPSHOT_BYTES, result, hash: result.ok ? hashState(result.value) : null };
};
const expected = (state: HurtomState) => ({ size: true, result: { ok: true, value: state }, hash: hashState(state) });

/** The bytes a decoded snapshot encodes back to; the bytes themselves when they are refused. */
function reencoded(bytes: Uint8Array, base: HurtomState | null): Uint8Array {
  const result = decodeSnapshot(bytes, base);
  if (!result.ok) return bytes;
  return base !== null && snapshotIsDelta(bytes) === true
    ? encodeDelta(base, result.value)
    : encodeKeyframe(result.value);
}

/** Bytes as a list, to name a failing case. */
const label = (bytes: Uint8Array) => [...bytes].join(",");

/** Delta and keyframe headers with the given body bytes. */
const d = (...rest: number[]) => new Uint8Array([(SNAPSHOT_CODEC_VERSION << 1) | 1, ...rest]);
const k = (...rest: number[]) => new Uint8Array([SNAPSHOT_CODEC_VERSION << 1, ...rest]);

describe("snapshot codec: keyframes", () => {
  test.prop([stateArb])("decode(encodeKeyframe(state)) is the state", (state) => {
    expect(decodedAs(encodeKeyframe(state), null)).toEqual(expected(state));
    expect(snapshotIsDelta(encodeKeyframe(state))).toBe(false);
  });

  it("encodes the start of the test room in under 160 bytes", () => {
    const bytes = encodeKeyframe(START);
    expect(bytes[0]).toBe(SNAPSHOT_CODEC_VERSION << 1);
    expect(bytes.length).toBeLessThan(160);
    expect(decodedAs(bytes, null)).toEqual(expected(START));
  });

  it("throws on a state outside the format", () => {
    const s = START;
    const seat = START_SEAT;
    for (const bad of [
      { ...s, tick: -1 },
      { ...s, tick: MAX_U32 + 1 },
      { ...s, levelId: "" },
      { ...s, levelId: "x".repeat(MAX_ID + 1) },
      { ...s, camera: { x: fromRaw(-1) } },
      { ...s, camera: { x: fromRaw(MAX_CAMERA_X + 1) } },
      { ...s, seats: Array.from({ length: MAX_SEATS + 1 }, () => seat) },
      { ...s, seats: [{ ...seat, input: INPUT_MASK + 1 }] },
      { ...s, seats: [{ ...seat, coyote: TICK_TUNING.coyoteTicks + 1 }] },
      { ...s, seats: [{ ...seat, x: fromRaw(-1) }] },
      { ...s, objects: Array.from({ length: MAX_OBJECTS + 1 }, () => 0) },
      { ...s, objects: [-1] },
      { ...s, objects: [TICK_TUNING.gateTicks + 1] },
      { ...s, seats: [{ ...seat, seated: 2 }] },
      { ...s, seats: [{ ...seat, fallen: -1 }] },
      { ...s, seats: [{ ...seat, respawns: MAX_COUNT + 1 }] },
      { ...s, startTick: 1 },
      { ...s, doneTick: 1 },
      { ...s, tick: 5, startTick: 3, doneTick: 3 },
      { ...s, tick: 5, startTick: 3, doneTick: 3.5 },
    ]) {
      expect(() => encodeKeyframe(bad)).toThrow(RangeError);
    }
  });
});

describe("snapshot codec: deltas", () => {
  test.prop([pairArb])("decode(encodeDelta(base, state), base) is the state", ([base, state]) => {
    const bytes = encodeDelta(base, state);
    expect(decodedAs(bytes, base)).toEqual(expected(state));
    expect(snapshotIsDelta(bytes)).toBe(true);
    expect(encodeSnapshot(state, base)).toEqual(bytes);
  });

  it("round-trips a real run against the previous tick and against a tick 10 back", () => {
    const states = run(
      1_024,
      (t, s) => [INPUT.right, INPUT.right | INPUT.jump, INPUT.left, 0][((t >> 6) + s) % 4] ?? 0,
    );
    const wrong: string[] = [];
    for (const [t, state] of states.entries()) {
      for (const back of [1, 10]) {
        const base = nth(states, Math.max(0, t - back));
        const result = decodeSnapshot(encodeSnapshot(state, base), base);
        if (!result.ok || hashState(result.value) !== hashState(state)) wrong.push(`tick ${t}, ${back} back`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("costs 3 bytes when nothing changed, and nothing more for a body running at top speed", () => {
    const base = START;
    expect(encodeDelta(base, { ...base, tick: base.tick + 1 }).length).toBe(3);
    const seat = START_SEAT;
    const runner = { ...seat, vx: TICK_TUNING.runSpeed, x: fromRaw(seat.x + TICK_TUNING.runSpeed) };
    const from = { ...base, seats: [{ ...seat, vx: TICK_TUNING.runSpeed }, ...base.seats.slice(1)] };
    const next = { ...from, tick: from.tick + 1, seats: [runner, ...base.seats.slice(1)] };
    expect(encodeDelta(from, next).length).toBe(3);
  });

  it("falls back to a keyframe when a delta cannot carry the state", () => {
    const b = START;
    for (const state of [
      { ...b, tick: b.tick + MAX_DELTA_GAP + 1 },
      { ...b, tick: b.tick },
      { ...b, tick: b.tick + 1, levelId: "other" },
      { ...b, tick: b.tick + 1, seats: b.seats.slice(1) },
      { ...b, tick: b.tick + 1, objects: [0] },
    ]) {
      expect(() => encodeDelta(b, state)).toThrow(RangeError);
      expect(snapshotIsDelta(encodeSnapshot(state, b))).toBe(false);
    }
    expect(snapshotIsDelta(encodeSnapshot(b))).toBe(false);
  });
});

describe("snapshot codec: hostile bytes", () => {
  test.prop([fc.uint8Array({ maxLength: 120 }), fc.option(stateArb, { nil: null })])(
    "any bytes decode to a snapshot that re-encodes to them, or a typed error, never a throw",
    (bytes, base) => {
      expect(reencoded(bytes, base)).toEqual(bytes);
    },
  );

  test.prop([pairArb, fc.nat(), fc.integer({ min: 0, max: 255 }), fc.boolean()])(
    "a valid snapshot with one byte changed or cut decodes to a re-encodable state or is refused",
    ([base, state], at, value, delta) => {
      const bytes = delta ? encodeDelta(base, state) : encodeKeyframe(state);
      const changed = bytes.slice();
      changed[at % bytes.length] = value;
      for (const b of [changed, bytes.subarray(0, at % bytes.length)]) {
        expect(reencoded(b, base)).toEqual(b);
      }
    },
  );

  it("refuses each malformed snapshot with its reason", () => {
    const base = START;
    const kf = [...encodeKeyframe(base)];
    const cases: [Uint8Array, HurtomState | null, string][] = [
      [new Uint8Array(MAX_SNAPSHOT_BYTES + 1), null, "too-long"],
      [new Uint8Array(), null, "truncated"],
      [new Uint8Array([(SNAPSHOT_CODEC_VERSION + 1) << 1]), null, "version"],
      [new Uint8Array([...kf, 0]), null, "trailing"],
      [new Uint8Array(kf.slice(0, -1)), null, "truncated"],
      [k(0, 0), null, "range"], // empty level id
      [k(0, MAX_ID + 1), null, "range"],
      [k(0, 1, 0xff, 0xff, 0x04), null, "range"], // code unit past 0xffff
      [k(0, 1, 65, 1), null, "range"], // camera -1
      [k(0, 1, 65, 0, MAX_SEATS + 1), null, "range"],
      [k(0, 1, 65, 0, 1, 2 * (INPUT_MASK + 1)), null, "range"],
      [k(0, 1, 65, 0, 0, MAX_OBJECTS + 1), null, "range"],
      [k(0, 1, 65, 0, 0, 1, 0x80, 0x02), null, "range"], // object value 256
      [d(1, 0), null, "base"],
      [d(0, 0), base, "range"],
      [d(0x81, 0x08, 0), base, "range"], // gap 1,025,
      [d(1, 0x80, 0x10), base, "base"], // a change bit past the seats, the objects and the level's ticks
      [d(1, 0x80, 0x04, 0), base, "malformed"], // the objects' bit, no objects changed
      [d(1, 0x80, 0x04, 1, 0, 1), base, "malformed"], // an object the base does not have
      [d(1, 1, 0), base, "malformed"], // camera change of 0
      [d(1, 1, 1), base, "range"], // camera -1 raw
      [d(1, 1), base, "truncated"],
      [d(1, 2, 0), base, "malformed"], // empty field mask
      [d(1, 2, 0x80, 0x08), base, "malformed"], // field mask past the fields
      [d(1, 2, 1, 0), base, "malformed"], // input change of 0
      [d(1, 2, 1, 2 * (INPUT_MASK + 1)), base, "range"],
      [d(1, 2, 1), base, "truncated"],
      [d(1, 2), base, "truncated"],
      [d(1, 0, 0), base, "trailing"],
      [new Uint8Array([...kf.slice(0, -2), 1, 0]), null, "range"], // started after the tick
      [new Uint8Array([...kf.slice(0, -2), 0, 1]), null, "range"], // done after the tick
      [d(1, 0x80, 0x08, 0), base, "malformed"], // the level's bit, an empty mask
      [d(1, 0x80, 0x08, 4), base, "malformed"], // a mask past the two ticks
      [d(1, 0x80, 0x08, 1, 0), base, "malformed"], // a change of 0
      [d(1, 0x80, 0x08, 1, 4), base, "range"], // started at tick 2, the state's tick 1
      [d(1, 0x80, 0x08, 1), base, "truncated"],
      [d(1, 0x80, 0x08), base, "truncated"],
      [d(1), base, "truncated"],
    ];
    expect(cases.map(([bytes, b]) => [label(bytes), decodeSnapshot(bytes, b)])).toEqual(
      cases.map(([bytes, , error]) => [label(bytes), { ok: false, error }]),
    );
    expect(decodeSnapshot(d(1, 0), { ...base, tick: MAX_U32 })).toEqual({ ok: false, error: "base" });

    // A base with two objects: one seat, so the objects' bit is bit 2.
    const two = { ...base, seats: base.seats.slice(0, 1), objects: [0, 5] };
    const objectCases: [Uint8Array, string][] = [
      [d(1, 4, 3, 0, 1), "malformed"], // three changes of two objects
      [d(1, 4, 1, 2, 1), "malformed"], // index 2
      [d(1, 4, 1, 0, 0), "malformed"], // a change of 0
      [d(1, 4, 1, 0, 1), "range"], // object 0 to -1
      [d(1, 4, 2, 1, 2, 0, 2), "malformed"], // object 1, then index 2
      [d(1, 4, 1, 1), "truncated"],
      [d(1, 4), "truncated"],
    ];
    expect(objectCases.map(([bytes]) => [label(bytes), decodeSnapshot(bytes, two)])).toEqual(
      objectCases.map(([bytes, error]) => [label(bytes), { ok: false, error }]),
    );
    expect(decodeSnapshot(d(1, 4, 2, 0, 2, 0, 1), two)).toEqual({
      ok: true,
      value: { ...two, tick: two.tick + 1, objects: [1, 4] },
    });
  });

  it("carries the objects in a delta: only the changed ones, a few bytes each", () => {
    const base = { ...START, objects: [0, 1, 7, 0] };
    const next = { ...base, tick: base.tick + 1, objects: [0, 0, 8, 0] };
    const bytes = encodeDelta(base, next);
    // Header, gap, change mask (two bytes), count, then (index gap, change) for objects 1 and 2.
    expect([...bytes]).toEqual([(SNAPSHOT_CODEC_VERSION << 1) | 1, 1, 0x80, 0x04, 2, 1, 1, 0, 2]);
    expect(decodeSnapshot(bytes, base)).toEqual({ ok: true, value: next });
  });

  it("carries the level's ticks in a delta only when they change", () => {
    const next = { ...START, tick: START.tick + 1, doneTick: START.tick + 1 };
    const bytes = encodeDelta(START, next);
    // Header, gap, change mask (bit 10: the level's ticks), mask (the done tick), its change.
    expect([...bytes]).toEqual([(SNAPSHOT_CODEC_VERSION << 1) | 1, 1, 0x80, 0x08, 2, 2]);
    expect(decodeSnapshot(bytes, START)).toEqual({ ok: true, value: next });
    // A restart at tick 2^32 - 2 after a start at tick 1: the change wraps modulo 2^32 and stays exact.
    const late = { ...START, tick: MAX_U32 - 2, startTick: 1 };
    const restarted = { ...late, tick: MAX_U32 - 1, startTick: MAX_U32 - 2 };
    expect(decodeSnapshot(encodeDelta(late, restarted), late)).toEqual({ ok: true, value: restarted });
  });

  it("knows a delta from a keyframe only for its own version", () => {
    expect(snapshotIsDelta(new Uint8Array())).toBeNull();
    expect(snapshotIsDelta(new Uint8Array([0]))).toBeNull();
  });
});

describe("migrateSnapshot", () => {
  it("passes the current version through and knows no other", () => {
    const bytes = new Uint8Array([1, 2]);
    expect(migrateSnapshot(SNAPSHOT_CODEC_VERSION, bytes)).toBe(bytes);
    expect(migrateSnapshot(0, bytes)).toBeNull();
    expect(migrateSnapshot(SNAPSHOT_CODEC_VERSION + 1, bytes)).toBeNull();
  });
});
