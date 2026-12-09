/**
 * Manifests of the probe game (ADR-0011 → Probe game): the test-only game platform tests and
 * production smoke use, hidden from the catalog. `probe-event` runs on the standard pool (#138);
 * `probe-realtime` is the squares of the walking skeleton on the realtime pool (#139).
 */
import type { GameManifest } from "@pet-game/game-contract";

export const probeEvent: GameManifest = {
  id: "probe-event",
  players: { min: 1, max: 8 },
  hosting: { pool: "standard" },
  catalog: { hidden: true },
};

export const probeRealtime: GameManifest = {
  id: "probe-realtime",
  players: { min: 1, max: 8 },
  hosting: { pool: "realtime" },
  catalog: { hidden: true },
};
