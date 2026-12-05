import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { FLOOR_Y, Input, JUMP, MOVE, hashState, initialState, nextRandom, replay, step } from "../src/index.ts";

const inputArb = fc.integer({ min: 0, max: 7 });

describe("step", () => {
  it("advances the tick and moves right", () => {
    const s = step(initialState(1), [Input.right]);
    expect(s.tick).toBe(1);
    expect(s.players[0]).toEqual({ x: MOVE, y: FLOOR_Y, vy: 0, grounded: true });
  });

  it("moves left and treats a missing input as idle", () => {
    const s = step(initialState(2), [Input.left]);
    expect(s.players[0]?.x).toBe(-MOVE);
    expect(s.players[1]).toEqual(initialState(2).players[1]);
  });

  it("jumps only when grounded", () => {
    const s1 = step(initialState(1), [Input.jump]);
    expect(s1.players[0]).toEqual({ x: 0, y: FLOOR_Y + JUMP, vy: JUMP, grounded: false });
    const s2 = step(s1, [Input.jump]);
    expect(s2.players[0]?.vy).toBe(JUMP + 3);
    expect(s2.players[0]?.y).toBe(FLOOR_Y + JUMP + JUMP + 3);
  });

  it("lands exactly on the floor", () => {
    let s = step(initialState(1), [Input.jump]);
    for (let i = 0; i < 2000 && !s.players[0]?.grounded; i++) s = step(s, [0]);
    expect(s.players[0]).toMatchObject({ y: FLOOR_Y, vy: 0, grounded: true });
  });

  test.prop([fc.array(fc.array(inputArb, { minLength: 3, maxLength: 3 }), { maxLength: 300 })])(
    "never goes below the floor and never mutates its input",
    (frames) => {
      let s = initialState(3);
      for (const inputs of frames) {
        const before = JSON.stringify(s);
        const next = step(s, inputs);
        expect(JSON.stringify(s)).toBe(before);
        for (const p of next.players) expect(p.y).toBeLessThanOrEqual(FLOOR_Y);
        s = next;
      }
    },
  );
});

describe("determinism", () => {
  test.prop([fc.integer(), fc.integer({ min: 0, max: 500 })])("same seed gives the same hash", (seed, ticks) => {
    expect(hashState(replay(seed, ticks, 8))).toBe(hashState(replay(seed, ticks, 8)));
  });

  it("matches the golden vector shared with the server and browsers", () => {
    expect(hashState(replay(42, 25_600, 8))).toMatchInlineSnapshot(`13319378`);
  });

  it("hash changes with any field", () => {
    const base = initialState(1);
    const h = hashState(base);
    expect(hashState({ ...base, tick: 1 })).not.toBe(h);
    expect(hashState({ tick: 0, players: [{ ...base.players[0]!, grounded: false }] })).not.toBe(h);
    expect(hashState({ tick: 0, players: [{ ...base.players[0]!, vy: 256 }] })).not.toBe(h);
    expect(hashState({ tick: 0, players: [{ ...base.players[0]!, x: 1 << 24 }] })).not.toBe(h);
  });

  it("xorshift is non-zero and seed 0 is remapped", () => {
    expect(nextRandom(0)).toBe(nextRandom(1));
    expect(nextRandom(1)).toBe(270369);
  });
});
