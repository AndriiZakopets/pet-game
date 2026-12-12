import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { overlapsSolid } from "./collide.ts";
import { fx } from "./fixed.ts";
import { type Level, compileLevel } from "./level.ts";
import { levelById } from "./levels/index.ts";
import { testRoom } from "./levels/test-room.ts";
import {
  INPUT,
  INPUT_MASK,
  MAX_FALL_SPEED,
  MAX_SEATS,
  type SeatState,
  type SkylineState,
  hashState,
  initState,
  step,
} from "./sim.ts";
import { BODY_SIZE } from "./world.ts";

const levelOf = (id: string): Level => {
  const level = levelById(id);
  if (level === undefined) throw new Error(`no level ${id}`);
  return level;
};
const room = levelOf("test-room");
const steps = levelOf("test-steps");

const run = (level: Level, state: SkylineState, inputs: readonly number[], ticks: number): SkylineState => {
  let s = state;
  for (let i = 0; i < ticks; i++) s = step(level, s, inputs);
  return s;
};
const seat0 = (state: SkylineState): SeatState =>
  state.seats[0] ?? { input: -1, x: fx(0), y: fx(0), vx: fx(0), vy: fx(0) };
const boxOf = (seat: SeatState) => ({ x: seat.x, y: seat.y, w: BODY_SIZE, h: BODY_SIZE });

describe("initState", () => {
  it("puts each seat's body at rest on its spawn point", () => {
    const state = initState(room, 3);
    expect(state.tick).toBe(0);
    expect(state.levelId).toBe("test-room");
    expect(state.seats).toEqual(room.spawns.slice(0, 3).map((p) => ({ input: 0, x: p.x, y: p.y, vx: 0, vy: 0 })));
  });

  it("refuses more seats than the level has spawn points", () => {
    expect(initState(room, MAX_SEATS).seats).toHaveLength(MAX_SEATS);
    expect(() => initState(room, MAX_SEATS + 1)).toThrow(RangeError);
  });
});

describe("step (placeholder body step until #66)", () => {
  it("refuses a level that is not the state's", () => {
    expect(() => step(steps, initState(room, 1), [0])).toThrow(RangeError);
  });

  it("counts ticks and keeps the level", () => {
    const state = step(room, initState(room, 1), [0]);
    expect(state.tick).toBe(1);
    expect(state.levelId).toBe("test-room");
  });

  it("keeps a body standing on its spawn point still", () => {
    const start = initState(room, 1);
    expect(seat0(run(room, start, [0], 50))).toEqual(seat0(start));
  });

  it("walks right while right is held, left while left is held, and not with both", () => {
    const start = initState(room, 1);
    const x0 = seat0(start).x;
    expect(seat0(run(room, start, [INPUT.right], 10)).x).toBeGreaterThan(x0);
    expect(seat0(run(room, start, [INPUT.left], 10)).x).toBeLessThan(x0);
    expect(seat0(run(room, start, [INPUT.left | INPUT.right], 10)).x).toBe(x0);
  });

  it("stops a walking body at a wall", () => {
    const left = run(room, initState(room, 1), [INPUT.left], 256);
    expect(seat0(left).x).toBe(fx(16));
  });

  it("jumps when jump is pressed on the ground, once per press, and lands again", () => {
    const start = initState(room, 1);
    const up = step(room, start, [INPUT.jump]);
    expect(seat0(up).vy).toBeLessThan(0);
    expect(seat0(up).y).toBeLessThan(seat0(start).y);
    // Held jump does not jump again after landing.
    const held = run(room, up, [INPUT.jump], 256);
    expect(seat0(held).y).toBe(seat0(start).y);
    expect(seat0(step(room, held, [INPUT.jump])).vy).toBe(0);
    // Released and pressed again, it jumps.
    expect(seat0(step(room, step(room, held, [0]), [INPUT.jump])).vy).toBeLessThan(0);
  });

  it("does not jump in the air", () => {
    const up = run(room, initState(room, 1), [INPUT.jump], 5);
    const again = step(room, step(room, up, [0]), [INPUT.jump]);
    expect(seat0(again).vy).toBeGreaterThan(seat0(up).vy);
  });

  it("falls with gravity up to the terminal speed", () => {
    // A body placed high in the room falls; its speed grows and stays at MAX_FALL_SPEED.
    const high: SkylineState = { tick: 0, levelId: "test-room", seats: [{ ...seat0(initState(room, 1)), y: fx(0) }] };
    const s1 = step(room, high, [0]);
    expect(seat0(s1).vy).toBeGreaterThan(0);
    const s2 = run(room, high, [0], 100); // 1,800 px/s² reaches 600 px/s in 85 ticks, before the floor
    expect(seat0(s2).vy).toBe(MAX_FALL_SPEED);
  });

  it("bumps its head on the overhang and stops rising", () => {
    // Spawn 3 stands at x 120 under the platform on row 12 (y 192 to 208): a jump hits its bottom.
    let state = initState(room, 4);
    const tops: number[] = [];
    for (let t = 0; t < 60; t++) {
      state = step(room, state, [0, 0, 0, INPUT.jump]);
      tops.push(state.seats[3]?.y ?? 0);
    }
    expect(Math.min(...tops)).toBe(fx(208));
  });

  it("brings a body that falls far below the level back to its spawn point (until #73)", () => {
    const pit = compileLevel({
      ...testRoom,
      id: "pit",
      tiles: testRoom.tiles.map((r, i) => (i === 17 ? `#${".".repeat(30)}#` : r)),
    });
    if (!pit.ok) throw new Error(pit.problems.join("; "));
    const start = initState(pit.level, 2);
    const ys: number[] = [];
    for (let state = start, t = 0; t < 1200; t++) {
      state = step(pit.level, state, [0, 0]);
      ys.push(seat0(state).y);
    }
    expect(Math.max(...ys)).toBeGreaterThan(fx(288 + 500));
    expect(ys.includes(seat0(start).y)).toBe(true);
  });

  it("reads a missing input as none and ignores bits outside the input set", () => {
    const start = initState(room, 2);
    expect(step(room, start, [])).toEqual(step(room, start, [0, 0]));
    expect(step(room, start, [INPUT_MASK + 1, 0xf0])).toEqual(step(room, start, [0, 0]));
  });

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
});

describe("hashState", () => {
  const base: SkylineState = {
    tick: 5,
    levelId: "level",
    seats: [{ input: 1, x: fx(2), y: fx(7), vx: fx(3), vy: fx(-1) }],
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
  ])("changes with the %s", (_, other) => {
    expect(hashState(other)).not.toBe(hashState(base));
  });
});
