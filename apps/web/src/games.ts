// The game clients the web shell can load (ADR-0007 → `games/<id>/client`): each a lazy chunk,
// fetched only when a room of that game is in game, so the shell's own bundle stays small.
import type { GameManifest } from "@pet-game/game-contract";
import type { RealtimeGameClient } from "@pet-game/sync-realtime/client";
import { probeEvent, probeRealtime } from "@pet-game/probe-manifest";

/** Every game a room can be created for. Hidden games are reached with `?game=<id>` on the home page. */
export const GAMES: readonly GameManifest[] = [probeEvent, probeRealtime];

/** The game made when no `?game=` names a known one. */
export const DEFAULT_GAME = probeEvent;

export function gameById(id: string | null): GameManifest | null {
  return GAMES.find((game) => game.id === id) ?? null;
}

type LoadClient = () => Promise<RealtimeGameClient<HTMLCanvasElement>>;

const CLIENTS: Readonly<Record<string, LoadClient>> = {
  [probeRealtime.id]: async () => (await import("@pet-game/probe-client")).probeRealtimeClient,
};

/** The lazy client of a realtime game; `null` when the shell has none for it. */
export function realtimeClientLoader(gameId: string): LoadClient | null {
  return CLIENTS[gameId] ?? null;
}
