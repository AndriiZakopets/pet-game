// The web shell's game registry, the one place it lists games (ADR-0007 → Deploy only what
// changed): each game's manifest paired with its own lazy client loader. A client is a separate
// chunk, fetched only when a room of that game is in game, so the shell's bundle stays small; the
// shell never imports a game's `core` or `definition` (the package boundary check in `scripts/checks`).
import type { GameManifest } from "@pet-game/game-contract";
import type { RealtimeGameClient } from "@pet-game/sync-realtime/client";
import { hurtom } from "@pet-game/hurtom-manifest";
import { probeEvent, probeRealtime } from "@pet-game/probe-manifest";

type LoadClient = () => Promise<RealtimeGameClient<HTMLCanvasElement>>;

export interface GameEntry {
  readonly manifest: GameManifest;
  /** The game's lazy `client` chunk; `null` for a game with no client yet (`probe-event`). */
  readonly loadClient: LoadClient | null;
}

export const REGISTRY: readonly GameEntry[] = [
  { manifest: probeEvent, loadClient: null },
  { manifest: probeRealtime, loadClient: async () => (await import("@pet-game/probe-client")).probeRealtimeClient },
  { manifest: hurtom, loadClient: async () => (await import("@pet-game/hurtom-client")).hurtomClient },
];

/** Every game a room can be created for, hidden ones too: `/<locale>/games/<id>` and `?game=<id>` reach them. */
export const GAMES: readonly GameManifest[] = REGISTRY.map((entry) => entry.manifest);

/** The games a manifest does not hide: what the home page lists. A new game needs no page code. */
export function listedGames(games: readonly GameManifest[]): readonly GameManifest[] {
  return games.filter((game) => !game.catalog.hidden);
}

export const CATALOG: readonly GameManifest[] = listedGames(GAMES);

export function gameById(id: string | null): GameManifest | null {
  return GAMES.find((game) => game.id === id) ?? null;
}

/** The lazy client of a realtime game; `null` when the shell has none for it. */
export function realtimeClientLoader(gameId: string): LoadClient | null {
  return REGISTRY.find((entry) => entry.manifest.id === gameId)?.loadClient ?? null;
}
