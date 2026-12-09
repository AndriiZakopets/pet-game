import { EMPTY, hashSquares } from "@pet-game/probe-core";
import { describe, expect, it } from "vitest";
import { createProbeRealtimeGame, probeRealtimeGame as game } from "./index.ts";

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
