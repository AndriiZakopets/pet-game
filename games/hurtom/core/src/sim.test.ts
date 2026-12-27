import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { overlapsSolid } from "./collide.ts";
import { fx, toNumber } from "./fixed.ts";
import { type Level, compileLevel } from "./level.ts";
import { levelById } from "./levels/index.ts";
import { testRoom } from "./levels/test-room.ts";
import { inView, initCamera } from "./camera.ts";
import { restingSeat } from "./movement.ts";
import {
  INPUT,
  INPUT_MASK,
  MAX_COUNT,
  MAX_SEATS,
  type SeatState,
  type HurtomState,
  TICK_TUNING,
  VACANT_SEAT,
  hashState,
  inPlay,
  initState,
  isSafePoint,
  levelResult,
  nextLevel,
  respawnPoint,
  seatTaken,
  seatVacated,
  startLevel,
  step,
} from "./sim.ts";
import { overlaps } from "./contact.ts";
import { BODY_SIZE } from "./world.ts";

const levelOf = (id: string): Level => {
  const level = levelById(id);
  if (level === undefined) throw new Error(`no level ${id}`);
  return level;
};
const room = levelOf("test-room");
const steps = levelOf("test-steps");

const run = (level: Level, state: HurtomState, inputs: readonly number[], ticks: number): HurtomState => {
  let s = state;
  for (let i = 0; i < ticks; i++) s = step(level, s, inputs);
  return s;
};
const seat0 = (state: HurtomState): SeatState => state.seats[0] ?? restingSeat(fx(-1), fx(-1), -1);
const boxOf = (seat: SeatState) => ({ x: seat.x, y: seat.y, w: BODY_SIZE, h: BODY_SIZE });

describe("initState", () => {
  it("puts each seat's body at rest on its spawn point and centres the camera on them", () => {
    const state = initState(room, 3);
    expect(state.tick).toBe(0);
    expect(state.levelId).toBe("test-room");
    expect(state.seats).toEqual(room.spawns.slice(0, 3).map((p) => restingSeat(p.x, p.y)));
    expect(state.camera).toEqual({ x: 0 });
    // test-steps is wider than the view: eight spawns from 24 to 248 px centre the camera at 136 + 12 - 256, clamped to 0.
    expect(initState(steps, MAX_SEATS).camera).toEqual({ x: 0 });
  });

  it("refuses more seats than the level has spawn points", () => {
    expect(initState(room, MAX_SEATS).seats).toHaveLength(MAX_SEATS);
    expect(() => initState(room, MAX_SEATS + 1)).toThrow(new RangeError("initState: 9 seats, 8 spawns"));
  });
});

describe("step", () => {
  it("refuses a level that is not the state's", () => {
    expect(() => step(steps, initState(room, 1), [0])).toThrow(
      new RangeError("step: level test-steps, state of level test-room"),
    );
  });

  it("counts ticks and keeps the level", () => {
    const state = step(room, initState(room, 1), [0]);
    expect(state.tick).toBe(1);
    expect(state.levelId).toBe("test-room");
  });

  it("keeps a body standing on its spawn point still, apart from its coyote time", () => {
    const start = initState(room, 1);
    expect(seat0(run(room, start, [0], 50))).toEqual({ ...seat0(start), coyote: TICK_TUNING.coyoteTicks });
  });

  it("moves each seat's body by its own input with the movement step", () => {
    const start = initState(room, 2);
    const next = step(room, start, [INPUT.right, INPUT.jump]);
    expect(next.seats[0]?.vx).toBeGreaterThan(0);
    expect(next.seats[1]?.vy).toBeLessThan(0);
  });

  it("reads a missing input as none and ignores bits outside the input set", () => {
    const start = initState(room, 2);
    expect(step(room, start, [])).toEqual(step(room, start, [0, 0]));
    expect(step(room, start, [INPUT_MASK + 1, 0xf0])).toEqual(step(room, start, [0, 0]));
  });
});

describe("step: the shared camera (design.md → Camera)", () => {
  // A flat floor two views wide (the camera's left edge runs from 0 to 512 px), walls at both ends.
  const flatData = {
    ...testRoom,
    id: "flat",
    tiles: testRoom.tiles.map((_, i) => (i === 17 ? "#".repeat(64) : `#${".".repeat(62)}#`)),
    respawns: [
      { x: 500, y: 248 },
      { x: 760, y: 248 },
      { x: 980, y: 248 },
    ],
  };
  const flatResult = compileLevel(flatData);
  if (!flatResult.ok) throw new Error(flatResult.problems.join("; "));
  const flat = flatResult.level;
  const right = Array.from({ length: MAX_SEATS }, () => INPUT.right);

  it("follows the bodies right across a level wider than the view, up to its end", () => {
    const start = initState(flat, MAX_SEATS);
    const mid = run(flat, start, right, 256);
    expect(mid.camera.x).toBeGreaterThan(0);
    expect(mid.camera.x).toBeLessThan(fx(512));
    const end = run(flat, mid, right, 256 * 8);
    expect(end.camera.x).toBe(fx(512));
    for (const state of [mid, end]) for (const seat of state.seats) expect(inView(state.camera, seat.x)).toBe(true);
  });

  it("holds the other bodies at its right edge while one stays at the left edge", () => {
    // Seat 0 stands still at 24 px; the camera cannot pass 24 px, so the others stop at 24 + 488 px.
    const end = run(flat, initState(flat, MAX_SEATS), [0, ...right.slice(1)], 256 * 6);
    expect(end.camera.x).toBe(fx(24));
    expect(Math.max(...end.seats.map((s) => s.x))).toBe(fx(24 + 488));
  });
});

/** A point on the floor of the test levels. */
const p = (x: number) => ({ x: fx(x), y: fx(248) });

describe("respawnPoint", () => {
  it("picks the in-view respawn point nearest the camera's centre", () => {
    // test-steps: spawns at 24 to 248 px and a respawn point at 256 px. The view's centre for a body is camera + 244.
    expect(respawnPoint(steps, { x: fx(0) })).toEqual({ x: fx(248), y: fx(248) });
    expect(respawnPoint(steps, { x: fx(200) })).toEqual({ x: fx(256), y: fx(248) });
    expect(respawnPoint(steps, { x: fx(-120) })).toEqual({ x: fx(120), y: fx(248) });
  });

  it("breaks a tie toward the lower x, whatever the order of the points", () => {
    // Centre at 136: the points at 120 and 152 are 16 px away each, the one at 50 is 86 px away.
    const level = { ...steps, respawns: [p(152), p(120), p(50)] };
    expect(respawnPoint(level, { x: fx(-108) })).toEqual(p(120));
    expect(respawnPoint({ ...level, respawns: [p(120), p(152)] }, { x: fx(-108) })).toEqual(p(120));
  });

  it("falls back to the nearest point out of view when none is in view", () => {
    // Not reachable on a compiled level, whose check puts a point in view at every camera position.
    expect(respawnPoint(steps, { x: fx(2000) })).toEqual({ x: fx(256), y: fx(248) });
  });
});

describe("step: properties", () => {
  const inputs = fc.array(fc.array(fc.integer({ min: 0, max: INPUT_MASK }), { maxLength: MAX_SEATS }), {
    maxLength: 200,
  });

  test.prop([inputs])("never mutates the state it is given", (ticks) => {
    const start = initState(steps, MAX_SEATS);
    const copy = structuredClone(start);
    let state = start;
    for (const tick of ticks) {
      const before = structuredClone(state);
      const next = step(steps, state, tick);
      expect(state).toEqual(before);
      state = next;
    }
    expect(start).toEqual(copy);
  });

  test.prop([inputs])("no body ever overlaps a solid tile", (ticks) => {
    let state = initState(steps, MAX_SEATS);
    for (const tick of ticks) {
      state = step(steps, state, tick);
      for (const seat of state.seats) expect(overlapsSolid(steps, boxOf(seat))).toBe(false);
    }
  });

  // From a random camera position (test-steps: 0 to 256 px) with the seats dropped at random x in its
  // view, each seat holding random input for up to a second at a time, for up to 10 s: the camera
  // reaches both level ends and is held by bodies at its edges.
  const start = fc.integer({ min: 0, max: 256 }).chain((camera) =>
    fc.record({
      camera: fc.constant(camera),
      xs: fc.array(fc.integer({ min: Math.max(16, camera), max: camera + 488 }), {
        minLength: 1,
        maxLength: MAX_SEATS,
      }),
    }),
  );
  const held = fc.array(
    fc.tuple(
      fc.array(fc.integer({ min: 0, max: INPUT_MASK }), { maxLength: MAX_SEATS }),
      fc.integer({ min: 1, max: 256 }),
    ),
    { maxLength: 10 },
  );
  test.prop([start, held], { numRuns: 30 })(
    "keeps every body inside the camera's view and the camera inside the level",
    ({ camera, xs }, segments) => {
      let state: HurtomState = {
        tick: 0,
        levelId: steps.id,
        camera: { x: fx(camera) },
        startTick: 0,
        doneTick: 0,
        seats: xs.map((x) => restingSeat(fx(x), fx(0))),
        // Gates open, so no body starts inside one; they close on whoever stands under them.
        objects: steps.objects.map((o) => (o.kind === "gate" ? TICK_TUNING.gateTicks : 0)),
      };
      for (const [input, ticks] of segments) {
        for (let i = 0; i < ticks; i++) {
          state = step(steps, state, input);
          for (const seat of state.seats.filter(inPlay)) expect(inView(state.camera, seat.x)).toBe(true);
          expect(state.camera.x >= 0 && state.camera.x <= fx(steps.cols * 16 - 512)).toBe(true);
        }
      }
    },
  );

  test.prop([inputs])("plays the same inputs to the same states, camera included, every time", (ticks) => {
    const play = () => ticks.reduce((state, tick) => step(steps, state, tick), initState(steps, MAX_SEATS));
    const a = play();
    expect(play()).toEqual(a);
    expect(hashState(play())).toBe(hashState(a));
  });
});

const inputs8 = () =>
  fc.array(fc.array(fc.integer({ min: 0, max: INPUT_MASK }), { minLength: MAX_SEATS, maxLength: MAX_SEATS }), {
    maxLength: 300,
  });

// test-room with its floor gone but for a two-tile pillar at x 240 to 272 under the respawn point (248, 248).
const pitResult = compileLevel({
  ...testRoom,
  id: "pit",
  tiles: testRoom.tiles.map((r, i) => (i === 17 ? `#${".".repeat(14)}##${".".repeat(14)}#` : r)),
});
if (!pitResult.ok) throw new Error(pitResult.problems.join("; "));
const pit = pitResult.level;

const startOf = (seats: readonly SeatState[], level: Level = room): HurtomState => ({
  tick: 0,
  levelId: level.id,
  camera: { x: fx(0) },
  startTick: 0,
  doneTick: 0,
  seats,
  objects: level.objects.map(() => 0),
});

/** No body in play overlaps a solid tile or another body in play. */
const expectApart = (state: HurtomState, level: Level = room): void => {
  const playing = state.seats.filter(inPlay);
  playing.forEach((a, i) => {
    expect(overlapsSolid(level, boxOf(a))).toBe(false);
    playing.forEach((b, j) => {
      if (i < j) expect(overlaps(boxOf(a), boxOf(b))).toBe(false);
    });
  });
};

describe("step: stacking (#67)", () => {
  // Up to eight bodies on a 24 px grid in test-room's open air: many stand exactly on each other, as towers.
  const grid = fc
    .uniqueArray(fc.tuple(fc.integer({ min: 0, max: 19 }), fc.integer({ min: 0, max: 10 })), {
      minLength: 1,
      maxLength: MAX_SEATS,
      selector: ([c, r]) => `${c},${r}`,
    })
    .map((cells) =>
      cells
        .map(([c, r]) => restingSeat(fx(16 + 24 * c), fx(248 - 24 * r)))
        .filter((seat) => !overlapsSolid(room, boxOf(seat))),
    )
    .filter((seats) => seats.length > 0);
  const held = fc.array(
    fc.tuple(
      fc.array(fc.integer({ min: 0, max: INPUT_MASK }), { minLength: MAX_SEATS, maxLength: MAX_SEATS }),
      fc.integer({ min: 1, max: 64 }),
    ),
    { maxLength: 12 },
  );

  // On test-room, and on the pit level, where bodies fall out, wait and respawn.
  describe.each([room, pit])("on $id", (level) => {
    test.prop([grid, held], { numRuns: 40 })(
      "no body ever overlaps another body or a solid tile",
      (seats, segments) => {
        let state = startOf(seats, level);
        for (const [input, ticks] of segments) {
          for (let i = 0; i < ticks; i++) {
            state = step(level, state, input);
            expectApart(state, level);
          }
        }
      },
    );
  });

  test.prop([inputs8()], { numRuns: 30 })(
    "eight seats from their spawn points never overlap each other or a tile",
    (ticks) => {
      let state = initState(steps, MAX_SEATS);
      for (const tick of ticks) {
        state = step(steps, state, tick);
        expectApart(state, steps);
      }
    },
  );

  // A permutation of the seats: the same bodies listed in another order, with their inputs.
  test.prop(
    [
      grid.chain((seats) =>
        fc.tuple(
          fc.constant(seats),
          fc.shuffledSubarray(
            seats.map((_, i) => i),
            { minLength: seats.length },
          ),
        ),
      ),
      held,
    ],
    {
      numRuns: 60,
    },
  )(
    "does not depend on the order the seats are listed in, on test-room and on the pit level (respawns)",
    ([seats, order], segments) => {
      const permute = <T>(xs: readonly T[]): T[] => order.map((i) => xs[i]).filter((x): x is T => x !== undefined);
      for (const level of [room, pit]) {
        let state = startOf(seats, level);
        let shuffled = startOf(permute(seats), level);
        for (const [input, ticks] of segments) {
          for (let i = 0; i < ticks; i++) {
            state = step(level, state, input);
            shuffled = step(level, shuffled, permute(input));
            expect(shuffled).toEqual({ ...state, seats: permute(state.seats) });
          }
        }
      }
    },
  );

  it("does not depend on the seat order for two bodies running into each other (an example for Stryker)", () => {
    const a = restingSeat(fx(200), fx(248));
    const b = restingSeat(fx(225), fx(248));
    const one = run(room, startOf([a, b]), [INPUT.right, INPUT.left], 20);
    const two = run(room, startOf([b, a]), [INPUT.left, INPUT.right], 20);
    expect(two.seats).toEqual([one.seats[1], one.seats[0]]);
  });
});

// test-room with a four-tile hole in its floor at x 96 to 160 and its exit moved to the left end,
// out of the way; the respawn point nearest the camera's centre (the camera stays at 0 on a level
// one view wide) is the spawn point (248, 248).
const holeResult = compileLevel({
  ...testRoom,
  id: "hole",
  tiles: testRoom.tiles.map((r, i) => (i === 17 ? `######....${"#".repeat(22)}` : r)),
  exit: { x: 16, y: 208, w: 96, h: 64 },
});
if (!holeResult.ok) throw new Error(holeResult.problems.join("; "));
const hole = holeResult.level;
const POINT = restingSeat(fx(248), fx(248));
const WAIT = TICK_TUNING.respawnTicks;

/** Steps until `done` holds (at most `limit` ticks), returning every state from the first. */
const until = (
  level: Level,
  state: HurtomState,
  inputs: readonly number[],
  done: (s: HurtomState) => boolean,
  limit = 2000,
): HurtomState[] => {
  const states = [state];
  let s = state;
  for (let i = 0; i < limit && !done(s); i++) {
    s = step(level, s, inputs);
    states.push(s);
  }
  if (!done(s)) throw new Error("until: never");
  return states;
};
const last = <T>(xs: readonly T[]): T => {
  const x = xs.at(-1);
  if (x === undefined) throw new Error("empty");
  return x;
};
const seatOf = (state: HurtomState, i: number): SeatState => state.seats[i] ?? VACANT_SEAT;

// Seat 0 drops into the hole; seat 1 stands on the floor at x 340, clear of the respawn point.
const dropping = (): HurtomState => startOf([restingSeat(fx(100), fx(200)), restingSeat(fx(340), fx(248))], hole);

/** A seat running, jumping, turning back and resting, an eighth of a second each. */
const script = (t: number): number => [INPUT.right, INPUT.jump, INPUT.left, 0][(t >> 5) % 4] ?? 0;

// Seats 0 and 2 drop into the hole (seat 2 later, from higher up) while seat 1 stands on the point.
const twoWaiting = (): HurtomState =>
  startOf([restingSeat(fx(100), fx(200)), POINT, restingSeat(fx(100), fx(100))], hole);

// Every seat holds right on test-room until the level is complete (its exit is x 400 to 496, y 208 to 272).
const walk = (seats: readonly SeatState[]): HurtomState[] =>
  until(
    room,
    startOf(seats),
    seats.map(() => INPUT.right),
    (s) => s.doneTick !== 0,
  );

describe("step: falling out and respawn (#73; design.md → Falling out, respawn and restart)", () => {
  it("takes a body out of play on the tick its top passes the level's bottom, and counts the respawn", () => {
    const states = until(hole, dropping(), [0, 0], (s) => seatOf(s, 0).fallen !== 0);
    const before = seatOf(states.at(-2) ?? dropping(), 0);
    const out = seatOf(last(states), 0);
    expect(before.y).toBeLessThan(fx(288));
    expect(out.y >= fx(288) && out.y < fx(288) + TICK_TUNING.maxFallSpeed).toBe(true);
    expect(out).toMatchObject({ seated: 1, fallen: 1, respawns: 1 });
    expect(inPlay(out)).toBe(false);
  });

  it("brings it back after the respawn wait, at rest on the in-view respawn point nearest the camera's centre", () => {
    const states = until(hole, dropping(), [0, 0], (s) => seatOf(s, 0).fallen !== 0);
    let s = last(states);
    for (let i = 1; i < WAIT; i++) s = step(hole, s, [INPUT.left, 0]);
    // Waiting, it holds still where it fell and only records its input.
    expect(seatOf(s, 0)).toEqual({ ...seatOf(last(states), 0), fallen: WAIT, input: INPUT.left });
    s = step(hole, s, [INPUT.jump, 0]);
    expect(respawnPoint(hole, s.camera)).toEqual({ x: POINT.x, y: POINT.y });
    expect(seatOf(s, 0)).toEqual({ ...POINT, input: INPUT.jump, respawns: 1 });
  });

  it("does not affect the other players", () => {
    let both = dropping();
    let alone = startOf([VACANT_SEAT, seatOf(both, 1)], hole);
    for (let t = 0; t < 700; t++) {
      both = step(hole, both, [0, script(t)]);
      alone = step(hole, alone, [0, script(t)]);
      expect(seatOf(both, 1)).toEqual(seatOf(alone, 1));
    }
    expect(seatOf(both, 0).respawns).toBe(1);
  });

  it("waits while a body in play covers the point, then respawns on the next tick it is free", () => {
    let s = startOf([restingSeat(fx(100), fx(200)), POINT], hole);
    for (let i = 0; i < 1000; i++) s = step(hole, s, [0, 0]);
    // Still waiting, and the wait keeps counting.
    expect(seatOf(s, 0).fallen).toBeGreaterThan(WAIT);
    expect(seatOf(s, 1)).toEqual({ ...POINT, coyote: TICK_TUNING.coyoteTicks });
    const states = until(hole, s, [0, INPUT.right], (x) => seatOf(x, 0).fallen === 0);
    // On the tick before, seat 1 still covered the point; on this one it moved off it.
    const back = last(states);
    expect(overlaps(boxOf(seatOf(states.at(-3) ?? s, 1)), boxOf(POINT))).toBe(true);
    expect(overlaps(boxOf(seatOf(back, 1)), boxOf(POINT))).toBe(false);
    expect(seatOf(back, 0)).toEqual({ ...POINT, respawns: 1 });
  });

  it("respawns the one that has waited longest first, one per tick, and the other once the point is free again", () => {
    let s = twoWaiting();
    for (let i = 0; i < 800; i++) s = step(hole, s, [0, 0, 0]);
    expect(seatOf(s, 0).fallen).toBeGreaterThan(seatOf(s, 2).fallen);
    expect(seatOf(s, 2).fallen).toBeGreaterThan(WAIT);
    s = last(until(hole, s, [0, INPUT.right, 0], (x) => seatOf(x, 0).fallen === 0));
    expect(seatOf(s, 0)).toEqual({ ...POINT, input: 0, respawns: 1 });
    expect(seatOf(s, 2).fallen).not.toBe(0);
    // Seat 0 stays on the point: seat 2 waits; seat 0 walks off: seat 2 comes back.
    for (let i = 0; i < 50; i++) s = step(hole, s, [0, 0, 0]);
    expect(seatOf(s, 2).fallen).not.toBe(0);
    s = last(until(hole, s, [INPUT.right, INPUT.right, 0], (x) => seatOf(x, 2).fallen === 0));
    expect(seatOf(s, 2)).toEqual({ ...POINT, respawns: 1 });
    expectApart(s, hole);
  });

  it("respawns in the same order whatever the seat order (an example for Stryker)", () => {
    const order = [2, 0, 1];
    const permute = <T>(xs: readonly T[]): T[] => order.map((i) => xs[i]).filter((x): x is T => x !== undefined);
    let state = twoWaiting();
    let shuffled: HurtomState = { ...state, seats: permute(state.seats) };
    for (let i = 0; i < 1400; i++) {
      const input = [i < 1000 ? 0 : INPUT.right, i < 800 ? 0 : INPUT.right, 0];
      state = step(hole, state, input);
      shuffled = step(hole, shuffled, permute(input));
      expect(shuffled).toEqual({ ...state, seats: permute(state.seats) });
    }
    expect(state.seats.every(inPlay)).toBe(true);
  });

  it("breaks an exact tie between two waiting seats in seat order", () => {
    // Two seats taken on one tick during the level wait in the same place for the same time: the
    // lower seat comes in first, whatever their input.
    const playing = { ...startOf([VACANT_SEAT], hole), tick: 1 };
    const s = seatTaken(hole, seatTaken(hole, playing, 2), 1);
    expect(step(hole, s, [0, 0, INPUT.left]).seats.map((x) => x.fallen)).toEqual([0, 0, WAIT + 1]);
  });

  it("leaves a fallen body out of the collisions and the camera", () => {
    // Seat 1 falls through the hole where seat 0 waits and is not stopped by it.
    let s = startOf(
      [{ ...restingSeat(fx(100), fx(289)), fallen: 5, respawns: 1 }, restingSeat(fx(100), fx(200))],
      hole,
    );
    s = last(until(hole, s, [0, 0], (x) => seatOf(x, 1).fallen !== 0));
    expect(seatOf(s, 1).y >= fx(288)).toBe(true);
    // On test-steps, a fallen body far left does not hold the camera from the one in play on the right.
    const wide: HurtomState = {
      ...startOf([{ ...restingSeat(fx(20), fx(300)), fallen: 5 }, restingSeat(fx(700), fx(248))], steps),
      camera: { x: fx(256) },
      objects: steps.objects.map(() => 0),
    };
    expect(step(steps, wide, [0, 0]).camera).toEqual({ x: fx(256) });
    expect(step(steps, { ...wide, camera: { x: fx(200) } }, [0, 0]).camera.x).toBeGreaterThan(fx(200));
  });

  it("stops counting at MAX_COUNT", () => {
    const s = startOf([{ ...restingSeat(fx(100), fx(300)), fallen: MAX_COUNT, respawns: MAX_COUNT }, POINT], hole);
    expect(seatOf(step(hole, s, [0, 0]), 0).fallen).toBe(MAX_COUNT);
    const dropped = last(
      until(
        hole,
        startOf([{ ...restingSeat(fx(100), fx(200)), respawns: MAX_COUNT }], hole),
        [0],
        (x) => seatOf(x, 0).fallen !== 0,
      ),
    );
    expect(seatOf(dropped, 0).respawns).toBe(MAX_COUNT);
  });
});

// A level one and a half views wide (768 px) with two holes in its floor, at x 288 to 336 and 544 to
// 592, and one respawn point beyond them (640 px), so bodies fall out and respawn while the camera moves.
const widePitResult = compileLevel({
  ...testRoom,
  id: "wide-pit",
  tiles: Array.from({ length: 18 }, (_, r) =>
    r === 17 ? `${"#".repeat(18)}...${"#".repeat(13)}...${"#".repeat(11)}` : `#${".".repeat(46)}#`,
  ),
  respawns: [{ x: 640, y: 248 }],
  exit: { x: 656, y: 208, w: 96, h: 64 },
});
if (!widePitResult.ok) throw new Error(widePitResult.problems.join("; "));
const widePit = widePitResult.level;

/** Runs right from left edge `x`, jumping between 260 and 340 px (widePit's first hole), and stops at `stopAt`. */
const go = (x: number, stopAt: number): number =>
  x >= stopAt ? 0 : x >= 260 && x < 340 ? INPUT.right | INPUT.jump : INPUT.right;

describe("step: the camera with respawns, seats and restarts (#73)", () => {
  const action = fc.oneof(
    {
      weight: 6,
      arbitrary: fc.record({
        ticks: fc.integer({ min: 1, max: 300 }),
        // Running right half the time, so the camera moves along the level.
        inputs: fc.array(
          fc.oneof(fc.integer({ min: 0, max: INPUT_MASK }), fc.constantFrom(INPUT.right, INPUT.right | INPUT.jump)),
          { minLength: MAX_SEATS, maxLength: MAX_SEATS },
        ),
      }),
    },
    { weight: 1, arbitrary: fc.record({ take: fc.integer({ min: 0, max: MAX_SEATS - 1 }) }) },
    { weight: 1, arbitrary: fc.record({ vacate: fc.integer({ min: 0, max: MAX_SEATS - 1 }) }) },
    { weight: 1, arbitrary: fc.constant({ restart: true }) },
  );
  test.prop([fc.integer({ min: 1, max: MAX_SEATS }), fc.array(action, { maxLength: 20 })], { numRuns: 40 })(
    "keeps every body in play inside the view and the camera inside the level, through falls, seat changes and restarts",
    (seats, actions) => {
      let state = initState(widePit, seats);
      const check = (): void => {
        for (const seat of state.seats.filter(inPlay)) expect(inView(state.camera, seat.x)).toBe(true);
        expect(state.camera.x >= 0 && state.camera.x <= fx(widePit.cols * 16 - 512)).toBe(true);
        expectApart(state, widePit);
      };
      for (const a of actions) {
        if ("ticks" in a) {
          for (let i = 0; i < a.ticks; i++) {
            state = step(widePit, state, a.inputs);
            check();
          }
        } else {
          if ("take" in a) state = seatTaken(widePit, state, a.take);
          else if ("vacate" in a) state = seatVacated(state, a.vacate);
          else state = startLevel(widePit, state);
          check();
        }
      }
    },
  );

  it("respawns a body into the view after the camera has moved on (an example for Stryker)", () => {
    // Both seats run right and jump the first hole; seat 0 stops at 460 px, seat 1 runs on into the
    // second hole and respawns on the point at 640 px, which the camera has brought into view.
    let state = initState(widePit, 2);
    let respawned = false;
    for (let t = 0; t < 1500; t++) {
      const before = state;
      const xs = state.seats.map((seat) => toNumber(seat.x));
      state = step(widePit, state, [go(xs[0] ?? 0, 460), go(xs[1] ?? 0, 2000)]);
      for (const seat of state.seats.filter(inPlay)) expect(inView(state.camera, seat.x)).toBe(true);
      if (seatOf(state, 1).fallen === 0 && seatOf(before, 1).fallen > 0) respawned = true;
    }
    expect(respawned).toBe(true);
    expect(state.camera.x).toBeGreaterThan(fx(100));
    expect(seatOf(state, 1).x).toBeGreaterThanOrEqual(fx(640));
  });
});

describe("step: the exit (#73; design.md → Win)", () => {
  it("completes the level on the tick every seated body stands wholly inside the exit zone", () => {
    const states = walk([restingSeat(fx(24), fx(248)), restingSeat(fx(56), fx(248))]);
    const done = last(states);
    const before = states.at(-2) ?? done;
    expect(before.doneTick).toBe(0);
    expect(done.doneTick).toBe(done.tick);
    const exit = room.exit;
    for (const s of done.seats) {
      expect(s.x >= exit.x && s.x + BODY_SIZE <= exit.x + exit.w && s.y + BODY_SIZE <= exit.y + exit.h).toBe(true);
    }
    // One tick earlier, one of them was not yet wholly inside.
    expect(before.seats.some((s) => s.x < exit.x)).toBe(true);
  });

  it("does not complete while a seated body is partly outside or out of play", () => {
    const partly = startOf([restingSeat(fx(448), fx(248)), restingSeat(fx(399), fx(248))]);
    expect(step(room, partly, [0, 0]).doneTick).toBe(0);
    const fallen = startOf([restingSeat(fx(448), fx(248)), { ...restingSeat(fx(424), fx(300)), fallen: 3 }]);
    expect(step(room, fallen, [0, 0]).doneTick).toBe(0);
    expect(step(room, startOf([VACANT_SEAT]), [0]).doneTick).toBe(0);
  });

  it("freezes a completed level: later ticks only count, and it is a safe point", () => {
    const done = last(walk([restingSeat(fx(400), fx(248))]));
    expect(isSafePoint(done)).toBe(true);
    expect(isSafePoint(startOf([restingSeat(fx(400), fx(248))]))).toBe(false);
    expect(step(room, done, [INPUT.left])).toEqual({ ...done, tick: done.tick + 1 });
  });

  it("gives the level's result once it is complete: its time and each seated player's respawns", () => {
    const seats = [restingSeat(fx(24), fx(248)), VACANT_SEAT, { ...restingSeat(fx(56), fx(248)), respawns: 2 }];
    const start = { ...startOf(seats), tick: 100, startTick: 40 };
    expect(levelResult(start)).toBeNull();
    const done = last(until(room, start, [INPUT.right, 0, INPUT.right], (s) => s.doneTick !== 0));
    expect(levelResult(done)).toEqual({
      levelId: "test-room",
      ticks: done.tick - 40,
      players: [
        { seat: 0, respawns: 0 },
        { seat: 2, respawns: 2 },
      ],
    });
    // A seat taken after the completing tick has no body until a restart, so the result leaves it out (#301).
    const late = seatTaken(room, done, 1);
    expect(late.seats[1]).toMatchObject({ seated: 1 });
    expect(inPlay(late.seats[1] ?? VACANT_SEAT)).toBe(false);
    expect(levelResult(step(room, late, [0, 0, 0]))).toEqual(levelResult(done));
  });
});

describe("seatVacated and seatTaken (#73; design.md → Win)", () => {
  it("removes a vacated seat's body, so it no longer blocks anyone or counts at the exit", () => {
    const s = startOf([restingSeat(fx(448), fx(248)), restingSeat(fx(424), fx(248)), restingSeat(fx(100), fx(248))]);
    expect(step(room, s, [0, 0, 0]).doneTick).toBe(0);
    const left = seatVacated(s, 2);
    expect(left.seats).toEqual([s.seats[0], s.seats[1], VACANT_SEAT]);
    expect(step(room, left, [0, 0, 0]).doneTick).toBe(left.tick + 1);
    // A vacated seat at the exit's edge no longer stops a body walking into its place.
    const blocked = startOf([restingSeat(fx(300), fx(248)), restingSeat(fx(330), fx(248))]);
    const through = run(room, seatVacated(blocked, 1), [INPUT.right, INPUT.left], 30);
    expect(seatOf(through, 0).x).toBeGreaterThan(fx(310));
    expect(seatOf(through, 1)).toEqual(VACANT_SEAT);
    expect(seatVacated(s, 7)).toBe(s);
  });

  it("brings a seat taken during the level in at the respawn point when it is free, without counting a respawn", () => {
    const s = seatTaken(room, { ...startOf([restingSeat(fx(400), fx(248))]), tick: 9, startTick: 4 }, 2);
    expect(s.seats).toEqual([s.seats[0], VACANT_SEAT, { ...VACANT_SEAT, seated: 1, fallen: WAIT }]);
    expect(step(room, s, [0, 0, INPUT.right]).seats[2]).toEqual({ ...POINT, input: INPUT.right });
    expect(step(room, s, [0, 0, 0]).doneTick).toBe(0);
    expect(seatTaken(room, s, 0)).toBe(s);
    expect(() => seatTaken(room, s, MAX_SEATS)).toThrow(RangeError);
    expect(() => seatTaken(room, s, -1)).toThrow(RangeError);
    expect(() => seatTaken(steps, s, 1)).toThrow(RangeError);
    // A completed level has started too.
    const done = seatTaken(room, { ...startOf([VACANT_SEAT]), tick: 5, doneTick: 5 }, 0);
    expect(done.seats[0]).toMatchObject({ seated: 1, fallen: WAIT });
  });

  // The kit's start: `initialState()` with nobody seated, then `addPlayer` seat by seat, in any order.
  test.prop([fc.shuffledSubarray([0, 1, 2, 3, 4, 5, 6, 7], { minLength: 1 })])(
    "puts players seated before the first tick on their own spawn points, together, whatever the order",
    (order) => {
      const s = order.reduce((state, seat) => seatTaken(steps, state, seat), initState(steps, 0));
      const seated = [...order].toSorted((a, b) => a - b);
      s.seats.forEach((seat, i) => {
        const spawn = steps.spawns[i];
        expect(seat).toEqual(seated.includes(i) && spawn !== undefined ? restingSeat(spawn.x, spawn.y) : VACANT_SEAT);
      });
      expect(s.camera).toEqual(
        initCamera(
          steps,
          seated.map((i) => steps.spawns[i]?.x ?? fx(0)),
        ),
      );
      // Ten seconds of idle input: everyone still stands on their spawn point, in play.
      expect(run(steps, s, [], 2560).seats.filter(inPlay)).toHaveLength(order.length);
    },
  );

  it("uses the respawn wait for a seat the level has no spawn point for", () => {
    const few = { ...room, spawns: room.spawns.slice(0, 2) };
    expect(seatTaken(few, initState(few, 0), 5).seats[5]).toMatchObject({ seated: 1, fallen: WAIT });
  });
});

describe("startLevel and nextLevel (#73: restart and the level sequence)", () => {
  it("restarts the level for everyone: every seated body on its spawn point, objects and counts reset, the tick goes on", () => {
    let s = seatVacated(initState(steps, 4), 1);
    for (let t = 0; t < 600; t++) s = step(steps, s, [INPUT.right, INPUT.right, INPUT.jump | INPUT.right, INPUT.left]);
    const restarted = startLevel(steps, { ...s, seats: s.seats.map((x) => ({ ...x, respawns: 3 })) });
    const fresh = initState(steps, 4);
    expect(restarted).toEqual({
      ...fresh,
      tick: s.tick,
      startTick: s.tick,
      seats: fresh.seats.map((x, i) => (i === 1 ? VACANT_SEAT : x)),
      camera: initCamera(steps, [fx(24), fx(88), fx(120)]),
    });
    expect(() => startLevel({ ...steps, spawns: steps.spawns.slice(0, 2) }, s)).toThrow(
      new RangeError("startLevel: 4 seats, 2 spawns"),
    );
  });

  it("plays a two-level run: complete one, start the next, complete it, and the sequence ends", () => {
    const second = compileLevel({ ...testRoom, id: "room-2", exit: { x: 16, y: 208, w: 96, h: 64 } });
    if (!second.ok) throw new Error(second.problems.join("; "));
    const sequence = ["test-room", "room-2"];
    const first = last(until(room, initState(room, 2), [INPUT.right, INPUT.right], (s) => s.doneTick !== 0));
    expect(levelResult(first)?.levelId).toBe("test-room");
    expect(nextLevel(sequence, first.levelId)).toBe("room-2");
    const next = startLevel(second.level, first);
    expect(next).toMatchObject({ levelId: "room-2", tick: first.tick, startTick: first.tick, doneTick: 0 });
    expect(isSafePoint(next)).toBe(false);
    const end = last(until(second.level, next, [INPUT.left, INPUT.left], (s) => s.doneTick !== 0));
    expect(levelResult(end)).toMatchObject({ levelId: "room-2", ticks: end.doneTick - first.tick });
    expect(nextLevel(sequence, end.levelId)).toBeUndefined();
    expect(nextLevel(sequence, "unknown")).toBeUndefined();
  });
});

describe("hashState", () => {
  const base: HurtomState = {
    tick: 5,
    levelId: "level",
    camera: { x: fx(9) },
    seats: [
      { input: 1, x: fx(2), y: fx(7), vx: fx(3), vy: fx(-1), coyote: 4, buffer: 6, seated: 1, fallen: 3, respawns: 2 },
    ],
    objects: [1, 9],
    startTick: 1,
    doneTick: 4,
  };
  const seat = (patch: Partial<SeatState>) => ({ ...base.seats[0]!, ...patch });

  it("is an unsigned 32-bit integer, the same for equal states", () => {
    const hash = hashState(base);
    expect(hash).toBe(hashState(structuredClone(base)));
    expect(Number.isInteger(hash) && hash >= 0 && hash <= 0xffffffff).toBe(true);
  });

  it.each([
    ["tick", { ...base, tick: 6 }],
    ["levelId", { ...base, levelId: "levem" }],
    ["levelId length", { ...base, levelId: "level\u0000" }],
    ["seat count", { ...base, seats: [...base.seats, ...base.seats] }],
    ["input", { ...base, seats: [seat({ input: 2 })] }],
    ["x", { ...base, seats: [seat({ x: fx(-2) })] }],
    ["y", { ...base, seats: [seat({ y: fx(8) })] }],
    ["vx", { ...base, seats: [seat({ vx: fx(4) })] }],
    ["vy", { ...base, seats: [seat({ vy: fx(1) })] }],
    ["coyote", { ...base, seats: [seat({ coyote: 5 })] }],
    ["buffer", { ...base, seats: [seat({ buffer: 7 })] }],
    ["seated", { ...base, seats: [seat({ seated: 0 })] }],
    ["fallen", { ...base, seats: [seat({ fallen: 4 })] }],
    ["respawns", { ...base, seats: [seat({ respawns: 3 })] }],
    ["start tick", { ...base, startTick: 2 }],
    ["done tick", { ...base, doneTick: 5 }],
    ["camera", { ...base, camera: { x: fx(10) } }],
    ["object count", { ...base, objects: [1, 9, 0] }],
    ["object", { ...base, objects: [1, 8] }],
  ])("changes with the %s", (_, other) => {
    expect(hashState(other)).not.toBe(hashState(base));
  });
});
