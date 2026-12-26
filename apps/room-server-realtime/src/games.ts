// The realtime pool's game registry, the one place this server lists games (ADR-0007 → Deploy only
// what changed): the definition of every realtime-pool game. The runtime and `--sim-versions` both
// read it, so the build's `simVersions` are exactly the games it runs.
import type { GameDefinition, GameManifest } from "@pet-game/game-contract";
import { hurtomDefinition } from "@pet-game/hurtom-definition";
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

/** Every game this build runs. */
export const REALTIME_GAMES: readonly RealtimeEntry[] = [
  realtimeEntry(probeRealtimeDefinition),
  realtimeEntry(hurtomDefinition),
];
