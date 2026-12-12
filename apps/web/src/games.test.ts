import { describe, expect, it } from "vitest";
import { DEFAULT_GAME, GAMES, REGISTRY, gameById, realtimeClientLoader } from "./games.ts";

describe("the web shell's registry", () => {
  it("lists each game once and finds it by id", () => {
    const ids = GAMES.map((game) => game.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(gameById(DEFAULT_GAME.id)).toBe(DEFAULT_GAME);
    expect(gameById("no-such-game")).toBeNull();
    expect(gameById(null)).toBeNull();
  });

  it("has a lazy client for every realtime-pool game, and none for an unknown id", () => {
    for (const { manifest } of REGISTRY.filter((entry) => entry.manifest.hosting.pool === "realtime")) {
      expect(realtimeClientLoader(manifest.id)).toBeTypeOf("function");
    }
    expect(realtimeClientLoader("probe-event")).toBeNull();
    expect(realtimeClientLoader("no-such-game")).toBeNull();
  });
});
