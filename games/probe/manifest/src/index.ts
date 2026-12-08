/**
 * Manifests of the probe game (ADR-0011 → Probe game): the test-only game platform tests and
 * production smoke use, hidden from the catalog. Only `probe-event` exists so far, as the game
 * of the rooms slice (#138); #139 adds `probe-realtime`, the core and the definition.
 */
import type { GameManifest } from "@pet-game/game-contract";

export const probeEvent: GameManifest = {
  id: "probe-event",
  players: { min: 1, max: 8 },
  hosting: { pool: "standard" },
  catalog: { hidden: true },
};
