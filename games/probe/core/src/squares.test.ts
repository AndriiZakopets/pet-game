import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  AIR,
  BUTTON,
  EMPTY,
  FLOOR,
  RULES,
  SUB,
  type SquaresState,
  TICK_HZ,
  addSquare,
  footing,
  hashSquares,
  removeSquare,
  step,
} from "./squares.ts";

const S = RULES.size;

function run(state: SquaresState, ticks: number, inputs: (tick: number) => readonly number[]): SquaresState {
  let s = state;
  for (let t = 0; t < ticks; t++) s = step(s, inputs(t));
  return s;
}

function square(state: SquaresState, seat: number) {
  const found = state.squares.find((s) => s.seat === seat);
  if (found === undefined) throw new Error(`no square ${seat}`);
  return found;
}

/** Two squares settled on the floor. */
function settledPair(): SquaresState {
  return run(addSquare(addSquare(EMPTY, 0), 1), TICK_HZ / 4, () => []);
}

describe("addSquare and removeSquare", () => {
  it("spawns each seat at its column on the floor, sorted by seat", () => {
    const state = settledPair();
    expect(state.squares.map((s) => s.seat)).toEqual([0, 1]);
    expect(square(state, 1)).toMatchObject({ x: RULES.spawnX[1], y: RULES.floorY - S, ground: FLOOR, vy: 0 });
  });

  it("ignores a seat that is present or out of range", () => {
    const one = addSquare(EMPTY, 3);
    expect(addSquare(one, 3)).toBe(one);
    expect(addSquare(one, 8)).toBe(one);
    expect(addSquare(one, -1)).toBe(one);
    expect(addSquare(one, 1.5)).toBe(one);
    expect(removeSquare(one, 5)).toBe(one);
  });

  it("stacks a newcomer on whoever stands in its column", () => {
    // Seat 0 leaves, seat 1 walks into seat 0's spawn column, and seat 0 comes back on top of it.
    let state = removeSquare(settledPair(), 0);
    state = run(state, 99, () => [0, BUTTON.left]);
    expect(square(state, 1).x).toBe((RULES.spawnX[1] ?? 0) - 99 * RULES.move);
    state = addSquare(state, 0);
    expect(square(state, 0).y).toBe(RULES.floorY - 2 * S);
    state = run(state, 10, () => []);
    expect(footing(square(state, 0))).toEqual({ on: "square", seat: 1 });
  });

  it("lets a rider fall when its carrier leaves", () => {
    const stacked = standOn();
    const state = removeSquare(stacked, 0);
    expect(square(state, 1).ground).toBe(AIR);
    expect(
      footing(
        square(
          run(state, TICK_HZ, () => []),
          1,
        ),
      ),
    ).toEqual({ on: "floor" });
  });
});

/** Seat 1 walks left into seat 0, jumps and lands on it. */
function standOn(): SquaresState {
  let state = settledPair();
  state = run(state, TICK_HZ / 2, () => [0, BUTTON.left]);
  expect(square(state, 1).x).toBe(square(state, 0).x + S); // blocked by seat 0
  state = run(state, TICK_HZ / 2, () => [0, BUTTON.left | BUTTON.jump]);
  state = run(state, TICK_HZ / 2, () => []);
  return state;
}

describe("step", () => {
  it("lets one square stand on the other", () => {
    const state = standOn();
    expect(footing(square(state, 1))).toEqual({ on: "square", seat: 0 });
    expect(square(state, 1).y).toBe(square(state, 0).y - S);
  });

  it("carries a rider when the carrier walks", () => {
    const state = standOn();
    const after = run(state, TICK_HZ / 4, () => [BUTTON.right]);
    const moved = square(after, 0).x - square(state, 0).x;
    expect(moved).toBe((TICK_HZ / 4) * RULES.move);
    expect(square(after, 1).x - square(state, 1).x).toBe(moved);
    expect(footing(square(after, 1))).toEqual({ on: "square", seat: 0 });
  });

  it("does not let a carrier jump", () => {
    const state = standOn();
    const after = step(state, [BUTTON.jump]);
    expect(square(after, 0).y).toBe(square(state, 0).y);
    expect(square(after, 0).ground).toBe(FLOOR);
  });

  it("needs a fresh press for every jump", () => {
    let state = run(addSquare(EMPTY, 0), 10, () => []);
    state = run(state, TICK_HZ, () => [BUTTON.jump]);
    expect(square(state, 0).ground).toBe(FLOOR); // landed and stays: the button was never released
    expect(square(step(state, [0]), 0).jumpHeld).toBe(false);
  });

  it("jumps about 81 px high", () => {
    let state = run(addSquare(EMPTY, 0), 10, () => []);
    let top = square(state, 0).y;
    state = step(state, [BUTTON.jump]);
    for (let t = 0; t < TICK_HZ; t++) {
      state = step(state, [BUTTON.jump]);
      top = Math.min(top, square(state, 0).y);
    }
    const height = (RULES.floorY - S - top) / SUB;
    expect(height).toBeGreaterThan(75);
    expect(height).toBeLessThan(85);
  });

  it("stops at the walls", () => {
    const state = run(addSquare(EMPTY, 7), 10 * TICK_HZ, () => [0, 0, 0, 0, 0, 0, 0, BUTTON.right]);
    expect(square(state, 7).x).toBe(RULES.width - S);
    const back = run(state, 10 * TICK_HZ, () => [0, 0, 0, 0, 0, 0, 0, BUTTON.left]);
    expect(square(back, 7).x).toBe(0);
  });

  it("bumps a head into a square above and never lifts it", () => {
    const floorTop = RULES.floorY - S;
    let state: SquaresState = {
      squares: [
        { seat: 0, x: 0, y: floorTop, vy: 0, ground: FLOOR, jumpHeld: false },
        { seat: 1, x: 0, y: floorTop - S - 10 * SUB, vy: 0, ground: AIR, jumpHeld: false },
      ],
    };
    let rose = false;
    for (let t = 0; t < 32; t++) {
      const before = state;
      state = step(state, [BUTTON.jump]);
      expect(square(state, 1).y).toBeGreaterThanOrEqual(square(before, 1).y); // never pushed up
      if (square(state, 0).y < square(before, 0).y) rose = true;
    }
    expect(rose).toBe(true);
    expect(overlapping(state)).toBe(false);
    expect(
      footing(
        square(
          run(state, TICK_HZ, () => []),
          1,
        ),
      ),
    ).toEqual({ on: "square", seat: 0 });
  });

  it("does not change its input", () => {
    const state = settledPair();
    const copy = structuredClone(state);
    step(state, [BUTTON.right | BUTTON.jump, BUTTON.left]);
    expect(state).toEqual(copy);
  });
});

const overlapping = (state: SquaresState): boolean =>
  state.squares.some((a, i) =>
    state.squares.some((b, j) => i < j && a.x < b.x + S && a.x + S > b.x && a.y < b.y + S && a.y + S > b.y),
  );

const inside = (state: SquaresState): boolean =>
  state.squares.every((s) => s.x >= 0 && s.x + S <= RULES.width && s.y + S <= RULES.floorY);

interface Steps extends ReadonlyArray<{
  readonly inputs: number[];
  readonly ticks: number;
  readonly join: number | null;
  readonly leave: number | null;
}> {}

function play(steps: Steps): SquaresState[] {
  let state = EMPTY;
  const seen: SquaresState[] = [];
  for (const s of steps) {
    if (s.join !== null) state = addSquare(state, s.join);
    if (s.leave !== null) state = removeSquare(state, s.leave);
    for (let t = 0; t < s.ticks; t++) {
      state = step(state, s.inputs);
      seen.push(state);
    }
  }
  return seen;
}

describe("invariants", () => {
  const scripts = fc.array(
    fc.record({
      inputs: fc.array(fc.integer({ min: 0, max: 7 }), { minLength: 8, maxLength: 8 }),
      ticks: fc.integer({ min: 1, max: 64 }),
      join: fc.option(fc.integer({ min: 0, max: 7 })),
      leave: fc.option(fc.integer({ min: 0, max: 7 })),
    }),
    { minLength: 1, maxLength: 40 },
  );

  test.prop([scripts], { numRuns: 60 })(
    "squares never overlap, stay between the walls and never sink into the floor",
    (steps) => {
      for (const state of play(steps)) {
        expect(overlapping(state)).toBe(false);
        expect(inside(state)).toBe(true);
      }
    },
  );

  test.prop([scripts], { numRuns: 30 })("the same inputs give the same states", (steps) => {
    const a = play(steps).map((s) => hashSquares(s));
    const b = play(steps).map((s) => hashSquares(s));
    expect(a).toEqual(b);
  });
});

describe("hashSquares", () => {
  it("changes with any field", () => {
    const base = settledPair();
    const hash = hashSquares(base);
    const first = base.squares[0];
    if (first === undefined) throw new Error("empty");
    for (const change of [{ x: first.x + 1 }, { y: first.y - 1 }, { vy: 1 }, { ground: AIR }, { jumpHeld: true }]) {
      const changed = { squares: [{ ...first, ...change }, ...base.squares.slice(1)] };
      expect(hashSquares(changed)).not.toBe(hash);
    }
    expect(hashSquares(EMPTY)).not.toBe(hash);
  });
});

describe("footing", () => {
  it("names the floor, the air and a carrier", () => {
    const first = settledPair().squares[0];
    if (first === undefined) throw new Error("empty");
    expect(footing(first)).toEqual({ on: "floor" });
    expect(footing({ ...first, ground: AIR })).toEqual({ on: "air" });
    expect(footing({ ...first, ground: 4 })).toEqual({ on: "square", seat: 4 });
  });
});
