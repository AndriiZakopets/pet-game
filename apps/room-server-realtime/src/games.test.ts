import { probeRealtimeDefinition } from "@pet-game/probe-definition";
import { describe, expect, it } from "vitest";
import { REALTIME_GAMES } from "./games.ts";
import { simVersionsOf } from "./runtime.ts";

describe("the realtime pool's registry", () => {
  it("lists each realtime-pool game once", () => {
    const ids = REALTIME_GAMES.map((g) => g.manifest.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const game of REALTIME_GAMES) expect(game.manifest.hosting.pool).toBe("realtime");
  });

  it("gives the build's simVersions from the definitions", () => {
    const games = new Map(REALTIME_GAMES.map((g) => [g.manifest.id, g]));
    expect(simVersionsOf(games)).toEqual({ "probe-realtime": probeRealtimeDefinition.sync.simVersion });
  });
});
