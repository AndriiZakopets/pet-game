import { describeGameConformance } from "@pet-game/game-contract/testing";
import { EMPTY, INPUT_MASK, type SquaresState, hashSquares } from "@pet-game/probe-core";
import { probeRealtime } from "@pet-game/probe-manifest";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createProbeRealtimeGame, probeRealtimeGame as game, probeRealtimeDefinition } from "./index.ts";

describe("probeRealtimeGame", () => {
  it("runs the squares at 256 Hz with eight seats", () => {
    expect(game.tickHz).toBe(256);
    expect(game.maxPlayers).toBe(8);
    expect(game.initialState()).toBe(EMPTY);
    const two = game.addPlayer(game.addPlayer(game.initialState(), 0), 1);
    expect(game.decodeState(game.encodeState(two))).toEqual(two);
    expect(game.hashState(two)).toBe(hashSquares(two));
    expect(game.removePlayer(two, 1).squares).toHaveLength(1);
    expect(game.step(two, []).squares).toHaveLength(2);
  });

  it("has a safe point every 5 s by default", () => {
    expect(game.isSafePoint(EMPTY, 0)).toBe(true);
    expect(game.isSafePoint(EMPTY, 5 * 256 - 1)).toBe(false);
    expect(game.isSafePoint(EMPTY, 5 * 256)).toBe(true);
  });

  it("takes another safe-point interval, at least one tick", () => {
    const every = createProbeRealtimeGame({ safePointEveryMs: 500 });
    expect(every.isSafePoint(EMPTY, 128)).toBe(true);
    expect(every.isSafePoint(EMPTY, 127)).toBe(false);
    expect(createProbeRealtimeGame({ safePointEveryMs: 0 }).isSafePoint(EMPTY, 3)).toBe(true);
  });
});

describe("probeRealtimeDefinition", () => {
  it("names the manifest and the kit's game", () => {
    expect(probeRealtimeDefinition.manifest).toBe(probeRealtime);
    expect(probeRealtimeDefinition.sync).toBe(game);
  });
});

/** Seats join, then each tick gives every seat its buttons; the result is the state after the last tick. */
const scripts = fc.record({
  seats: fc.integer({ min: 1, max: 8 }),
  ticks: fc.array(fc.array(fc.nat({ max: INPUT_MASK }), { minLength: 8, maxLength: 8 }), { maxLength: 300 }),
});

function play({ seats, ticks }: { seats: number; ticks: number[][] }): SquaresState {
  let state = game.initialState();
  for (let seat = 0; seat < seats; seat++) state = game.addPlayer(state, seat);
  for (const inputs of ticks) state = game.step(state, inputs);
  return state;
}

describeGameConformance({
  manifest: probeRealtime,
  definition: {
    definition: probeRealtimeDefinition,
    states: scripts.map(play),
    olderSnapshots: [],
    inputs: scripts,
    play,
  },
});
