import { EMPTY, hashSquares } from "@pet-game/probe-core";
import { describe, expect, it } from "vitest";
import { SAFE_POINT_EVERY_TICKS, probeRealtimeGame as game } from "./index.ts";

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

  it("has a safe point every 5 s", () => {
    expect(game.isSafePoint(EMPTY, 0)).toBe(true);
    expect(game.isSafePoint(EMPTY, SAFE_POINT_EVERY_TICKS - 1)).toBe(false);
    expect(game.isSafePoint(EMPTY, SAFE_POINT_EVERY_TICKS)).toBe(true);
  });
});
