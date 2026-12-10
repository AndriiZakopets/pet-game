// The realtime pool's game runtime: the room server's `GameRuntime` port, backed by the
// `sync-realtime` server shell (ADR-0005; ADR-0017 → Sync kits). One loop per room in game.
import type { ServerMessage } from "@pet-game/room-protocol";
import type { GameOutput, GameRuntime, GameSnapshot, RunningGame } from "@pet-game/room-server";
import type { RealtimeConfig, RealtimeGame } from "@pet-game/sync-realtime";
import { startRealtimeRoom } from "@pet-game/sync-realtime/server";

export type StartGame = (output: GameOutput, from?: GameSnapshot) => RunningGame;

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
  return (output, from) => {
    const resume = from === undefined ? undefined : resumeFrom(game, from);
    const room = startRealtimeRoom({
      game,
      config: options.config,
      broadcast: output.broadcast,
      ...(options.onSkip === undefined ? {} : { onSkip: options.onSkip }),
      ...(resume === undefined ? {} : { resume }),
    });
    return {
      welcome,
      resumed: resume !== undefined,
      setSeats: (seats) => room.setSeats(seats),
      receive: (seat, bytes, reply) => room.receive(seat, bytes, reply),
      freezeAtSafePoint: async () => {
        const at = await room.freezeAtSafePoint();
        return {
          simVersion: game.simVersion,
          tick: at.tick,
          seats: [...at.seats.keys()].toSorted((a, b) => a - b),
          state: Buffer.from(game.encodeState(at.state)).toString("base64"),
        };
      },
      thaw: () => room.thaw(),
      stop: () => room.stop(),
    };
  };
}

/** The tick, state and seats of a moved game, when this game's `simVersion` can read its state. */
function resumeFrom<S>(game: RealtimeGame<S>, from: GameSnapshot) {
  if (from.simVersion !== game.simVersion) return undefined;
  const state = game.decodeState(new Uint8Array(Buffer.from(from.state, "base64")));
  return state === null ? undefined : { tick: from.tick, state, seats: from.seats };
}

export function gameRuntime(games: ReadonlyMap<string, StartGame>): GameRuntime {
  return { start: (gameId, output, from) => games.get(gameId)?.(output, from) ?? null };
}
