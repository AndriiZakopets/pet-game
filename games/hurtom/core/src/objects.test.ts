import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { overlapsSolid } from "./collide.ts";
import { overlaps } from "./contact.ts";
import { fx } from "./fixed.ts";
import { INPUT, INPUT_MASK } from "./input.ts";
import { type Gate, type Level, type LevelData, compileLevel } from "./level.ts";
import { type SeatState, bodyBox, restingSeat } from "./movement.ts";
import { OFF, ON, gateBox, gateBoxes, initObjects, objectCues, stepObjects } from "./objects.ts";
import { type HurtomState, TICK_TUNING, hashState, initState, step } from "./sim.ts";
import { MAX_SEATS, VIEW_COLS, VIEW_ROWS } from "./world.ts";

const T = TICK_TUNING.gateTicks;

// One view of open floor (its top at y 272). Two plates and a toggle button; `g` is as high as the
// view, `h` hangs to y 260, so it closes onto a body standing under it (whose top is at y 248), and
// `k` floats in the air for a body to stand on.
const data: LevelData = {
  formatVersion: 2,
  id: "objects",
  tiles: Array.from({ length: VIEW_ROWS }, (_, r) => (r === VIEW_ROWS - 1 ? "#" : ".").repeat(VIEW_COLS)),
  spawns: Array.from({ length: MAX_SEATS }, (_, i) => ({ x: 8 + 32 * i, y: 248 })),
  respawns: [],
  exit: { x: 416, y: 200, w: 96, h: 72 },
  objects: [
    { kind: "plate", id: "p", x: 100, y: 268, w: 24, h: 4, links: ["g"] },
    { kind: "gate", id: "g", x: 400, y: 0, w: 16, h: 272 },
    { kind: "button", id: "b", x: 160, y: 248, w: 48, h: 24, links: ["h"] },
    { kind: "gate", id: "h", x: 300, y: 0, w: 32, h: 260 },
    { kind: "plate", id: "q", x: 220, y: 268, w: 24, h: 4, links: ["g", "k"] },
    { kind: "gate", id: "k", x: 448, y: 120, w: 32, h: 16 },
  ],
};
const compiled = compileLevel(data);
if (!compiled.ok) throw new Error(compiled.problems.join("; "));
const level: Level = compiled.level;
const [P, G, B, H, Q, K] = [0, 1, 2, 3, 4, 5];

const gateOf = (i: number): Gate => {
  const o = level.objects[i];
  if (o?.kind !== "gate") throw new Error(`object ${i} is not a gate`);
  return o;
};

/** A state on the test level with the given seats and objects (default: all off and closed). */
const stateOf = (seats: readonly SeatState[], objects: readonly number[] = initObjects(level)): HurtomState => ({
  tick: 0,
  levelId: level.id,
  camera: { x: fx(0) },
  startTick: 0,
  doneTick: 0,
  seats,
  objects,
});

/** A body at rest at `x`, `y` holding `input`. */
const on = (x: number, y = 248, input = 0): SeatState => restingSeat(fx(x), fx(y), input);

/** Object values with plate p, gates g and h and button b given, the rest off and closed. */
const at = (p: number, g: number, b: number, h: number): number[] => [p, g, b, h, OFF, 0];

/** Button b's value after a press of interact by a body on it, from `value`. */
const pressFrom = (value: number): number | undefined =>
  stepObjects(level, T, [0, 0, value, 0, 0, 0], [on(170)], [on(170, 248, INPUT.interact)])[B];

const run = (state: HurtomState, inputs: readonly number[], ticks: number): HurtomState => {
  let s = state;
  for (let i = 0; i < ticks; i++) s = step(level, s, inputs);
  return s;
};

describe("gateBox", () => {
  const g = gateOf(G);

  it("is the whole gate when closed and nothing when open", () => {
    expect(gateBox(g, 0, T)).toEqual(g.box);
    expect(gateBox(g, T, T)).toBeUndefined();
  });

  it("keeps its top edge and raises its bottom edge as it opens, in whole pixels", () => {
    expect(gateBox(g, T / 2, T)).toEqual({ ...g.box, h: fx(136) });
    // 272 × 1 / 128 = 2.125 px open: 270 px left.
    expect(gateBox(g, 1, 128)).toEqual({ ...g.box, h: fx(270) });
  });

  it("lists the solid parts of the closed and opening gates only", () => {
    const objects = [OFF, T, OFF, 0, OFF, T / 2];
    expect(gateBoxes(level, objects, T)).toEqual([gateOf(H).box, gateBox(gateOf(K), T / 2, T)]);
    expect(gateBoxes(level, [], T)).toHaveLength(3);
  });
});

describe("stepObjects", () => {
  it("turns a plate on while a body overlaps it and off once none does", () => {
    const objects = initObjects(level);
    expect(stepObjects(level, T, objects, [on(90)], [on(90)])[P]).toBe(ON);
    expect(stepObjects(level, T, objects, [on(76)], [on(76)])[P]).toBe(OFF);
    expect(stepObjects(level, T, [ON, 0, 0, 0, 0, 0], [on(130)], [on(130)])[P]).toBe(OFF);
  });

  it("toggles a button on a press of interact by a body on it, and only on the press", () => {
    const press = (objects: number[], before: number, after: number, x = 170): number | undefined =>
      stepObjects(level, T, objects, [on(x, 248, before)], [on(x, 248, after)])[B];
    const objects = initObjects(level);
    expect(press(objects, 0, INPUT.interact)).toBe(ON);
    expect(press([0, 0, ON, 0, 0, 0], 0, INPUT.interact | INPUT.left)).toBe(OFF);
    expect(press(objects, INPUT.interact, INPUT.interact)).toBe(OFF);
    expect(press(objects, 0, INPUT.jump)).toBe(OFF);
    expect(press(objects, 0, INPUT.interact, 100)).toBe(OFF);
  });

  it("reads missing values as off and closed, and a seat without an input before as not holding interact", () => {
    expect(stepObjects(level, T, [], [], [])).toEqual([OFF, 0, OFF, 0, OFF, 0]);
    expect(stepObjects(level, T, [], [], [on(170, 248, INPUT.interact)])[B]).toBe(ON);
  });

  it("toggles a button from any value it decodes to: a press turns anything but on to on", () => {
    expect([pressFrom(OFF), pressFrom(ON), pressFrom(5)]).toEqual([ON, OFF, ON]);
  });

  it("toggles a button once however many seats press it on one tick", () => {
    const after = [on(160, 248, INPUT.interact), on(184, 248, INPUT.interact)];
    expect(stepObjects(level, T, initObjects(level), [on(160), on(184)], after)[B]).toBe(ON);
  });

  it("opens a gate one tick at a time while any linked source is on, and stops when open", () => {
    expect(stepObjects(level, T, initObjects(level), [on(90)], [on(90)])[G]).toBe(1);
    expect(stepObjects(level, T, initObjects(level), [on(220)], [on(220)])[G]).toBe(1);
    expect(stepObjects(level, T, [0, T, 0, 0, 0, 0], [on(90)], [on(90)])[G]).toBe(T);
  });

  it("closes a gate one tick at a time while no linked source is on", () => {
    expect(stepObjects(level, T, [0, 5, 0, 0, 0, 0], [], [])[G]).toBe(4);
    expect(stepObjects(level, T, [0, 0, 0, 0, 0, 0], [], [])[G]).toBe(0);
  });

  it("does not take a closing step that would overlap a body: the gate waits", () => {
    // Gate h fully open, a body standing under it.
    const under = [on(304)];
    expect(stepObjects(level, T, [0, 0, 0, T, 0, 0], under, under)[H]).toBe(T - 1);
    // At 6 ticks open, 260 − ⌊260 × 6 / 128⌋ = 248 px are solid: the bottom edge touches the body's top at 248.
    expect(stepObjects(level, T, [0, 0, 0, 7, 0, 0], under, under)[H]).toBe(6);
    // At 5, 250 px: that step would reach into the body.
    expect(stepObjects(level, T, [0, 0, 0, 6, 0, 0], under, under)[H]).toBe(6);
  });
});

describe("step: a plate holds a gate open (#70)", () => {
  it("opens the linked gate while a player stands on the plate and closes it once the plate is free", () => {
    let state = stateOf([restingSeat(fx(100), fx(248))]);
    state = run(state, [0], 1);
    expect(state.objects[P]).toBe(ON);
    expect(state.objects[G]).toBe(1);
    state = run(state, [0], T);
    expect(state.objects[G]).toBe(T);
    expect(gateBoxes(level, state.objects, T)).not.toContainEqual(gateOf(G).box);
    // Off the plate: it turns off and the gate closes over the same time.
    state = run(state, [INPUT.left], 60);
    expect(state.objects[P]).toBe(OFF);
    state = run(state, [0], T);
    expect(state.objects[G]).toBe(0);
  });

  it("keeps the gate open while any linked plate is held", () => {
    // Seat 0 on plate p, seat 1 on plate q; seat 0 leaves, q still holds gate g open.
    let state = run(stateOf([restingSeat(fx(100), fx(248)), restingSeat(fx(220), fx(248))]), [0, 0], T);
    expect(state.objects[G]).toBe(T);
    state = run(state, [INPUT.left, 0], 60);
    expect([state.objects[P], state.objects[Q], state.objects[G]]).toEqual([OFF, ON, T]);
  });

  it("stops a body at a closed gate as at a wall", () => {
    const state = run(stateOf([restingSeat(fx(360), fx(248))]), [INPUT.right], 64);
    expect(state.seats[0]?.x).toBe(fx(400 - 24));
    expect(state.seats[0]?.vx).toBe(fx(0));
  });

  it("lets a body stand on a gate and jump from it", () => {
    let state = run(stateOf([restingSeat(fx(452), fx(60))]), [0], 128);
    expect(state.seats[0]).toMatchObject({ y: fx(120 - 24), vy: fx(0) });
    state = run(state, [INPUT.jump], 2);
    expect(state.seats[0]?.vy).toBeLessThan(0);
  });

  it("keeps a body on an opening gate where it stands, and drops it once the gate is fully open", () => {
    // Seat 0 stands on gate k, seat 1 on the floor under it; seat 2 steps on plate q, which opens k.
    let state = run(
      stateOf([restingSeat(fx(452), fx(96)), restingSeat(fx(452), fx(248)), restingSeat(fx(196), fx(248))]),
      [0, 0, 0],
      8,
    );
    expect(state.seats[0]).toMatchObject({ y: fx(96), vy: fx(0) });
    state = run(state, [0, 0, INPUT.right], 8);
    expect(state.objects[Q]).toBe(ON);
    // Opening: the top edge stays, so the body stays.
    state = run(state, [0, 0, 0], T - 20);
    expect(state.objects[K]).toBeLessThan(T);
    expect(state.seats[0]).toMatchObject({ y: fx(96), vy: fx(0) });
    // Fully open, nothing of it is left: the body falls onto the one below.
    state = run(state, [0, 0, 0], 128);
    expect(state.objects[K]).toBe(T);
    expect(state.seats[0]).toMatchObject({ x: fx(452), y: fx(248 - 24), vy: fx(0) });
    expect(state.seats[1]).toMatchObject({ x: fx(452), y: fx(248) });
  });
});

describe("step: a closing gate never crushes (#70)", () => {
  it("stops above a body under it, leaves the body where it is, and closes once the body has left", () => {
    let state = stateOf([restingSeat(fx(304), fx(248))], [0, 0, 0, T, 0, 0]);
    const start = state.seats[0];
    state = run(state, [0], 2 * T);
    expect([state.seats[0]?.x, state.seats[0]?.y]).toEqual([start?.x, start?.y]);
    expect(state.objects[H]).toBe(6);
    const box = gateBox(gateOf(H), state.objects[H] ?? 0, T);
    expect(box !== undefined && box.y + box.h <= fx(248)).toBe(true);
    // The body walks out to the left; the gate closes behind it.
    state = run(state, [INPUT.left], 60);
    expect(state.objects[H]).toBeLessThan(6);
    state = run(state, [0], T);
    expect(state.objects[H]).toBe(0);
  });

  it("toggles the button with interact, opening the gate it links and closing it on the next press", () => {
    let state = stateOf([restingSeat(fx(170), fx(248))]);
    state = run(state, [INPUT.interact], T + 1);
    expect([state.objects[B], state.objects[H]]).toEqual([ON, T]);
    state = run(run(state, [0], 1), [INPUT.interact], T + 1);
    expect([state.objects[B], state.objects[H]]).toEqual([OFF, 0]);
  });
});

describe("objectCues", () => {
  it("names sources that turn on or off and gates that start moving or arrive, in level order", () => {
    expect(objectCues(level, at(OFF, 0, OFF, 0), at(ON, 1, OFF, 0), T)).toEqual([
      { kind: "on", id: "p" },
      { kind: "opening", id: "g" },
    ]);
    expect(objectCues(level, at(ON, T - 1, OFF, 0), at(ON, T, OFF, 0), T)).toEqual([{ kind: "open", id: "g" }]);
    expect(objectCues(level, at(ON, T, ON, 3), at(OFF, T - 1, OFF, 2), T)).toEqual([
      { kind: "off", id: "p" },
      { kind: "closing", id: "g" },
      { kind: "off", id: "b" },
      { kind: "closing", id: "h" },
    ]);
    expect(objectCues(level, at(OFF, 1, OFF, 0), at(OFF, 0, OFF, 0), T)).toEqual([{ kind: "closed", id: "g" }]);
    expect(objectCues(level, at(OFF, 0, OFF, 0), at(OFF, 0, OFF, 0), T)).toEqual([]);
    expect(objectCues(level, [], [], T)).toEqual([]);
  });

  it("follows a real run: on, opening, open, then off, closing, closed", () => {
    const states = [stateOf([restingSeat(fx(100), fx(248))])];
    const inputs = [...Array.from({ length: T + 2 }, () => 0), ...Array.from({ length: 60 + T }, () => INPUT.left)];
    for (const input of inputs) states.push(step(level, states.at(-1) ?? states[0]!, [input]));
    const cues = states.slice(1).flatMap((s, i) => objectCues(level, states[i]!.objects, s.objects, T));
    expect(cues).toEqual([
      { kind: "on", id: "p" },
      { kind: "opening", id: "g" },
      { kind: "open", id: "g" },
      { kind: "off", id: "p" },
      { kind: "closing", id: "g" },
      { kind: "closed", id: "g" },
    ]);
  });
});

describe("step with plates, buttons and gates: properties", () => {
  const inputs = fc.array(
    fc.array(fc.integer({ min: 0, max: INPUT_MASK }), { minLength: MAX_SEATS, maxLength: MAX_SEATS }),
    { maxLength: 400 },
  );

  test.prop([inputs], { numRuns: 40 })(
    "no body ever overlaps a tile, another body or a gate's solid part; object values stay in range",
    (ticks) => {
      let state = initState(level, MAX_SEATS);
      for (const input of ticks) {
        // Each input held for 4 ticks, so gates get to move.
        for (let i = 0; i < 4; i++) state = step(level, state, input);
        const bodies = state.seats.map(bodyBox);
        const gates = gateBoxes(level, state.objects, T);
        bodies.forEach((a, i) => {
          expect(overlapsSolid(level, a)).toBe(false);
          for (const g of gates) expect(overlaps(a, g)).toBe(false);
          bodies.forEach((b, j) => {
            if (i < j) expect(overlaps(a, b)).toBe(false);
          });
        });
        state.objects.forEach((v, i) => {
          const max = level.objects[i]?.kind === "gate" ? T : ON;
          expect(v >= 0 && v <= max).toBe(true);
        });
      }
    },
  );

  test.prop([inputs, fc.nat()], { numRuns: 40 })("does not depend on the order of the seats", (ticks, seed) => {
    const order = Array.from({ length: MAX_SEATS }, (_, i) => i).toSorted(
      (a, b) => ((a * 7919 + seed) % 13) - ((b * 7919 + seed) % 13) || a - b,
    );
    const permute = <T>(list: readonly T[]): T[] => order.map((i) => list[i]).filter((x): x is T => x !== undefined);
    let state = initState(level, MAX_SEATS);
    let shuffled: HurtomState = { ...state, seats: permute(state.seats) };
    for (const input of ticks) {
      for (let i = 0; i < 4; i++) {
        state = step(level, state, input);
        shuffled = step(level, shuffled, permute(input));
      }
    }
    expect(shuffled.seats).toEqual(permute(state.seats));
    expect(shuffled.objects).toEqual(state.objects);
  });

  it("hashes the objects' state", () => {
    const state = initState(level, 2);
    expect(hashState({ ...state, objects: [ON, 0, 0, 0, 0, 0] })).not.toBe(hashState(state));
  });
});
