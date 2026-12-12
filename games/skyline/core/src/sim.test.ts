import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { type Fx, fx } from "./fixed.ts";
import { INPUT, INPUT_MASK, MAX_SEATS, type SkylineState, hashState, initState, step } from "./sim.ts";

const run = (state: SkylineState, inputs: readonly number[], ticks: number): SkylineState => {
  let s = state;
  for (let i = 0; i < ticks; i++) s = step(s, inputs);
  return s;
};
const seat0 = (state: SkylineState) => state.seats[0] ?? { input: -1, x: fx(0), vx: fx(0) };

describe("initState", () => {
  it("starts every seat still at 0 with no input", () => {
    const state = initState("level", 3);
    expect(state.tick).toBe(0);
    expect(state.levelId).toBe("level");
    expect(state.seats).toEqual([0, 1, 2].map(() => ({ input: 0, x: 0, vx: 0 })));
  });
});

describe("step (harness placeholder)", () => {
  it("counts ticks and keeps the level", () => {
    const state = step(initState("level", 1), [0]);
    expect(state.tick).toBe(1);
    expect(state.levelId).toBe("level");
  });

  it("moves a seat right while right is held, left while left is held, and not with both", () => {
    const start = initState("l", 1);
    expect(seat0(run(start, [INPUT.right], 10)).x).toBeGreaterThan(0);
    expect(seat0(run(start, [INPUT.left], 10)).x).toBeLessThan(0);
    expect(seat0(run(start, [INPUT.left | INPUT.right], 10)).x).toBe(0);
  });

  it("halves the speed on the tick jump is pressed, not while it stays held", () => {
    const moving = run(initState("l", 1), [INPUT.right], 10);
    const pressed = step(moving, [INPUT.jump]);
    const held = step(pressed, [INPUT.jump]);
    const coasting = step(pressed, [0]);
    expect(seat0(pressed).vx).toBeLessThan(seat0(step(moving, [0])).vx);
    expect(seat0(held).vx).toBe(seat0(coasting).vx);
  });

  it("reverses the speed while interact is held", () => {
    const moving = run(initState("l", 1), [INPUT.right], 10);
    expect(seat0(step(moving, [INPUT.interact])).vx).toBeLessThan(0);
  });

  it("stops a seat at either edge", () => {
    const right = run(initState("l", 1), [INPUT.right], 4000);
    expect(seat0(right).x).toBe(fx(4096));
    expect(seat0(right).vx).toBe(0);
    const left = run(initState("l", 1), [INPUT.left], 4000);
    expect(seat0(left).x).toBe(fx(-4096));
    expect(seat0(left).vx).toBe(0);
  });

  it("reads a missing input as none and ignores bits outside the input set", () => {
    const start = initState("l", 2);
    expect(step(start, [])).toEqual(step(start, [0, 0]));
    expect(step(start, [INPUT_MASK + 1, 0xf0])).toEqual(step(start, [0, 0]));
  });

  test.prop([fc.array(fc.array(fc.integer({ min: 0, max: INPUT_MASK }), { maxLength: MAX_SEATS }), { maxLength: 64 })])(
    "never mutates the state it is given",
    (ticks) => {
      const start = initState("l", MAX_SEATS);
      const copy = structuredClone(start);
      let state = start;
      for (const inputs of ticks) {
        const before = structuredClone(state);
        const next = step(state, inputs);
        expect(state).toEqual(before);
        state = next;
      }
      expect(start).toEqual(copy);
    },
  );
});

describe("hashState", () => {
  const base: SkylineState = { tick: 5, levelId: "level", seats: [{ input: 1, x: fx(2), vx: fx(3) }] };
  const seat = (patch: Partial<{ input: number; x: Fx; vx: Fx }>) => ({ ...base.seats[0]!, ...patch });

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
    ["vx", { ...base, seats: [seat({ vx: fx(4) })] }],
  ])("changes with the %s", (_, other) => {
    expect(hashState(other)).not.toBe(hashState(base));
  });
});
