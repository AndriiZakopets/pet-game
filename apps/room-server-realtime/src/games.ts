// The realtime pool's game registry, the one place this server lists games (ADR-0007 → Deploy only
// what changed): the definition of every realtime-pool game. The runtime and `--sim-versions` both
// read it, so the build's `simVersions` are exactly the games it runs.
import type { GameDefinition, GameManifest } from "@pet-game/game-contract";
import { createHurtomGame, hurtomDefinition } from "@pet-game/hurtom-definition";
import { probeRealtimeDefinition } from "@pet-game/probe-definition";
import type { RealtimeGame } from "@pet-game/sync-realtime";
import { type RealtimeGameOptions, type StartGame, realtimeGame } from "./runtime.ts";

/** A registered game, with its state type hidden so games of different states share one list. */
export interface RealtimeEntry {
  readonly manifest: GameManifest;
  readonly simVersion: number;
  start(options: RealtimeGameOptions): StartGame;
}

export function realtimeEntry<S>(definition: GameDefinition<S, RealtimeGame<S>>): RealtimeEntry {
  return {
    manifest: definition.manifest,
    simVersion: definition.sync.simVersion,
    start: (options) => realtimeGame(definition.sync, options),
  };
}

/**
 * Every game this build runs; `hurtomLevel` (a local test stack's `--hurtom-level`) makes every
 * Hurtom room play that level. Throws for a level the build does not know.
 */
export function realtimeGames(hurtomLevel: string | null = null): readonly RealtimeEntry[] {
  const hurtom = hurtomLevel === null ? hurtomDefinition : { ...hurtomDefinition, sync: createHurtomGame(hurtomLevel) };
  return [realtimeEntry(probeRealtimeDefinition), realtimeEntry(hurtom)];
}

/** Every game this build runs, as a deploy runs them. */
export const REALTIME_GAMES: readonly RealtimeEntry[] = realtimeGames();
