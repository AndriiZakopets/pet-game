import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { overlapsSolid } from "./collide.ts";
import { fx } from "./fixed.ts";
import { type Level, compileLevel } from "./level.ts";
import { levelById } from "./levels/index.ts";
import { testRoom } from "./levels/test-room.ts";
import { inView } from "./camera.ts";
import { restingSeat } from "./movement.ts";
import {
  INPUT,
  INPUT_MASK,
  MAX_SEATS,
  type SeatState,
  type HurtomState,
  TICK_TUNING,
  hashState,
  initState,
  respawnPoint,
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

  it("brings a body that falls far below the level back at the in-view respawn point nearest the camera's centre (until #73)", () => {
    const open = compileLevel({
      ...testRoom,
      id: "open-pit",
      tiles: testRoom.tiles.map((r, i) => (i === 17 ? `#${".".repeat(30)}#` : r)),
    });
    if (!open.ok) throw new Error(open.problems.join("; "));
    const start = initState(open.level, 2);
    const ys: number[] = [];
    let state = start;
    for (let t = 0; t < 1200; t++) {
      state = step(open.level, state, [INPUT.jump, 0]);
      ys.push(seat0(state).y);
    }
    expect(Math.max(...ys)).toBeGreaterThan(fx(288 + 500));
    // The camera is at 0; its centre is at 244 px, so the spawn point at 248 px is nearest.
    const back = ys.findIndex((y, i) => i > 0 && y < (ys[i - 1] ?? 0));
    expect(back).toBeGreaterThan(0);
    const reset = run(open.level, start, [INPUT.jump, 0], back + 1);
    expect(seat0(reset)).toEqual(restingSeat(fx(248), fx(248), INPUT.jump));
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
        seats: xs.map((x) => restingSeat(fx(x), fx(0))),
        // Gates open, so no body starts inside one; they close on whoever stands under them.
        objects: steps.objects.map((o) => (o.kind === "gate" ? TICK_TUNING.gateTicks : 0)),
      };
      for (const [input, ticks] of segments) {
        for (let i = 0; i < ticks; i++) {
          state = step(steps, state, input);
          for (const seat of state.seats) expect(inView(state.camera, seat.x)).toBe(true);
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
  seats,
  objects: level.objects.map(() => 0),
});

const expectApart = (state: HurtomState, level: Level = room): void => {
  state.seats.forEach((a, i) => {
    expect(overlapsSolid(level, boxOf(a))).toBe(false);
    state.seats.forEach((b, j) => {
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
        for (const [i, a] of state.seats.entries()) {
          expect(overlapsSolid(steps, boxOf(a))).toBe(false);
          for (const b of state.seats.slice(i + 1)) expect(overlaps(boxOf(a), boxOf(b))).toBe(false);
        }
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

  it("holds a fallen body below the level while another body stands on the respawn point", () => {
    // Seat 1 stands on the two-tile pillar at x 240 to 272, the respawn point (248, 248); seat 0 falls.
    let state: HurtomState = {
      tick: 0,
      levelId: "pit",
      camera: { x: fx(0) },
      seats: [restingSeat(fx(100), fx(200)), restingSeat(fx(248), fx(248))],
      objects: [],
    };
    for (let i = 0; i < 1000; i++) state = step(pit, state, [0, 0]);
    expect(seat0(state).y).toBeGreaterThan(fx(288 + 500));
    const waiting = seat0(state);
    expect(seat0(step(pit, state, [INPUT.jump, 0]))).toEqual({ ...waiting, input: INPUT.jump });
    // Seat 1 steps aside: seat 0 comes back on the point.
    let back = state;
    for (let i = 0; i < 100 && seat0(back).y > fx(288); i++) back = step(pit, back, [0, INPUT.right]);
    expect(seat0(back)).toEqual(restingSeat(fx(248), fx(248), 0));
  });

  // Seats 0 and 2 fall into the pit (seat 2 above seat 0) while seat 1 stands on the respawn point.
  const threeFall = (): HurtomState => ({
    ...startOf([restingSeat(fx(100), fx(200)), restingSeat(fx(248), fx(248)), restingSeat(fx(100), fx(150))], pit),
  });

  it("holds a body that lands on a waiting body too, and respawns them lowest first", () => {
    let state = threeFall();
    for (let i = 0; i < 1000; i++) state = step(pit, state, [0, 0, 0]);
    const [low, , high] = state.seats;
    // Seat 2 landed on seat 0's head above the fall-out depth and waits with it: input moves neither.
    expect(high?.y).toBe((low?.y ?? 0) - fx(24));
    expect(step(pit, state, [0, 0, INPUT.right | INPUT.jump]).seats[2]).toEqual({
      ...high,
      input: INPUT.right | INPUT.jump,
    });
    // Seat 1 steps aside: seat 0 (lowest) comes back first, then seat 2 falls on and waits for the point.
    let back = state;
    for (let i = 0; i < 100 && seat0(back).y > fx(288); i++) back = step(pit, back, [0, INPUT.right, 0]);
    expect(seat0(back)).toEqual(restingSeat(fx(248), fx(248), 0));
    expect(back.seats[2]?.y).toBeGreaterThan(fx(288));
    expectApart(back, pit);
  });

  it("respawns fallen bodies in the same order whatever the seat order (an example for Stryker)", () => {
    const order = [2, 0, 1];
    const permute = <T>(xs: readonly T[]): T[] => order.map((i) => xs[i]).filter((x): x is T => x !== undefined);
    let state = threeFall();
    let shuffled: HurtomState = { ...state, seats: permute(state.seats) };
    for (let i = 0; i < 1400; i++) {
      const input = [0, i < 1000 ? 0 : INPUT.right, 0];
      state = step(pit, state, input);
      shuffled = step(pit, shuffled, permute(input));
      expect(shuffled).toEqual({ ...state, seats: permute(state.seats) });
    }
    expect(state.seats.filter((s) => s.y === fx(248))).toHaveLength(1);
  });
});

describe("hashState", () => {
  const base: HurtomState = {
    tick: 5,
    levelId: "level",
    camera: { x: fx(9) },
    seats: [{ input: 1, x: fx(2), y: fx(7), vx: fx(3), vy: fx(-1), coyote: 4, buffer: 6 }],
    objects: [1, 9],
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
    ["camera", { ...base, camera: { x: fx(10) } }],
    ["object count", { ...base, objects: [1, 9, 0] }],
    ["object", { ...base, objects: [1, 8] }],
  ])("changes with the %s", (_, other) => {
    expect(hashState(other)).not.toBe(hashState(base));
  });
});
