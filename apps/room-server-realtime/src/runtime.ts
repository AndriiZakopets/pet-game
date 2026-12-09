// The realtime pool's game runtime: the room server's `GameRuntime` port, backed by the
// `sync-realtime` server shell (ADR-0005; ADR-0017 → Sync kits). One loop per room in game.
import type { ServerMessage } from "@pet-game/room-protocol";
import type { GameOutput, GameRuntime, RunningGame } from "@pet-game/room-server";
import type { RealtimeConfig, RealtimeGame } from "@pet-game/sync-realtime";
import { startRealtimeRoom } from "@pet-game/sync-realtime/server";

export type StartGame = (output: GameOutput) => RunningGame;

export interface RealtimeGameOptions {
  readonly config: RealtimeConfig;
  /** Told when a room's loop fell behind and skipped ticks. */
  readonly onSkip?: (ticks: number) => void;
}

/** Runs `game` on the kit; every member who joins hears its tick rate, `simVersion` and tunables. */
export function realtimeGame<S>(game: RealtimeGame<S>, options: RealtimeGameOptions): StartGame {
  const welcome: ServerMessage = {
    type: "realtime",
    tickHz: game.tickHz,
    simVersion: game.simVersion,
    config: options.config,
  };
  return (output) => {
    const room = startRealtimeRoom({
      game,
      config: options.config,
      broadcast: output.broadcast,
      ...(options.onSkip === undefined ? {} : { onSkip: options.onSkip }),
    });
    return {
      welcome,
      setSeats: (seats) => room.setSeats(seats),
      receive: (seat, bytes, reply) => room.receive(seat, bytes, reply),
      stop: () => room.stop(),
    };
  };
}

export function gameRuntime(games: ReadonlyMap<string, StartGame>): GameRuntime {
  return { start: (gameId, output) => games.get(gameId)?.(output) ?? null };
}
