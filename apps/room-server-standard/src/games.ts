// The standard pool's game registry, the one place this server lists games (ADR-0007 → Deploy only
// what changed): every game's manifest, because every lobby runs here, and the definition of each
// standard-pool game. No standard-pool game has a definition until the event kit exists (#59).
// It never imports a game's `client` (the package boundary check in `scripts/checks`).
import type { GameManifest } from "@pet-game/game-contract";
import { hurtom } from "@pet-game/hurtom-manifest";
import { probeEvent, probeRealtime } from "@pet-game/probe-manifest";

/** Every game a room can be created for. */
export const MANIFESTS: readonly GameManifest[] = [probeEvent, probeRealtime, hurtom];
