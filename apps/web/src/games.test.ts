import { describe, expect, it } from "vitest";
import { CATALOG, GAMES, REGISTRY, gameById, listedGames, realtimeClientLoader } from "./games.ts";

describe("the web shell's registry", () => {
  it("lists each game once and finds it by id", () => {
    const ids = GAMES.map((game) => game.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const game of GAMES) expect(gameById(game.id)).toBe(game);
    expect(gameById("no-such-game")).toBeNull();
    expect(gameById(null)).toBeNull();
  });

  it("lists the games its manifests do not hide: the first game, no probe", () => {
    expect(CATALOG.map((game) => game.id)).toEqual(["hurtom"]);
    expect(GAMES.map((game) => game.id)).toEqual(expect.arrayContaining(["probe-event", "probe-realtime", "hurtom"]));
  });

  it("reads the hidden flag of the manifest, so a second game needs no page code", () => {
    const [first, second] = GAMES;
    if (first === undefined || second === undefined) throw new Error("the registry has fewer than two games");
    const shown = { ...first, catalog: { ...first.catalog, hidden: false } };
    const hidden = { ...second, catalog: { ...second.catalog, hidden: true } };
    expect(listedGames([shown, hidden])).toEqual([shown]);
    expect(listedGames([{ ...hidden, catalog: { ...hidden.catalog, hidden: false } }, shown])).toHaveLength(2);
  });

  it("has a lazy client for every realtime-pool game, and none for an unknown id", () => {
    for (const { manifest } of REGISTRY.filter((entry) => entry.manifest.hosting.pool === "realtime")) {
      expect(realtimeClientLoader(manifest.id)).toBeTypeOf("function");
    }
    expect(realtimeClientLoader("probe-event")).toBeNull();
    expect(realtimeClientLoader("no-such-game")).toBeNull();
  });
});
