// The realtime pool's game runtime: the room server's `GameRuntime` port, backed by the
// `sync-realtime` server shell (ADR-0005; ADR-0017 → Sync kits). One loop per room in game.
import type { ServerMessage } from "@pet-game/room-protocol";
import {
  type GameOutput,
  type GameRuntime,
  MAX_SNAPSHOT_STATE_BYTES,
  MAX_TICK_SAMPLES,
  type RoomSnapshot,
  type RunningGame,
} from "@pet-game/room-server";
import { type RealtimeConfig, type RealtimeGame, effectiveConfig } from "@pet-game/sync-realtime";
import { startRealtimeRoom } from "@pet-game/sync-realtime/server";

export type StartGame = (output: GameOutput, from?: RoomSnapshot) => RunningGame;

/**
 * The `simVersion` of each game the build runs, by game id: what the release pipeline writes into
 * the build's manifest entry as `simVersions` (`main.js --sim-versions`; ADR-0017 → Versions).
 */
export function simVersionsOf(games: ReadonlyMap<string, { readonly simVersion: number }>): Record<string, number> {
  return Object.fromEntries([...games].map(([id, game]) => [id, game.simVersion]));
}

export interface RealtimeGameOptions {
  readonly config: RealtimeConfig;
  /** Told when a room's loop fell behind and skipped ticks. */
  readonly onSkip?: (ticks: number) => void;
  /** A larger encoded state gives no snapshot, so the room stays; `MAX_SNAPSHOT_STATE_BYTES` by default. */
  readonly maxSnapshotBytes?: number;
}

/**
 * Runs `game` on the kit; every member who joins hears its tick rate, `simVersion` and tunables
 * (the game's own snapshot rate wins over the server's).
 */
export function realtimeGame<S>(game: RealtimeGame<S>, options: RealtimeGameOptions): StartGame {
  const config = effectiveConfig(game, options.config);
  const welcome: ServerMessage = {
    type: "realtime",
    tickHz: game.tickHz,
    simVersion: game.simVersion,
    config,
  };
  return (output, from) => {
    const resume = from === undefined ? undefined : resumeFrom(game, from);
    /** Tick durations since the room server last read them (bounded; read once a minute). */
    let ticks: number[] = [];
    const room = startRealtimeRoom({
      game,
      config,
      // The kit's connection is the room server's client: its protocol is its game channel version.
      sendEach: (encode) => output.sendEach((to) => encode({ id: to.id, version: to.protocol })),
      onTick: (ms) => {
        if (ticks.length < MAX_TICK_SAMPLES) ticks.push(ms);
      },
      ...(options.onSkip === undefined ? {} : { onSkip: options.onSkip }),
      ...(resume === undefined ? {} : { resume }),
    });
    return {
      welcome,
      resumed: resume !== undefined,
      setSeats: (seats) => room.setSeats(seats),
      receive: (client, seat, bytes, reply) =>
        room.receive({ id: client.id, version: client.protocol }, seat, bytes, reply),
      disconnect: (connection) => room.disconnect(connection),
      freezeAtSafePoint: async () => {
        const at = await room.freezeAtSafePoint();
        if (at === null) return null;
        const encoded = game.encodeState(at.state);
        if (encoded.length > (options.maxSnapshotBytes ?? MAX_SNAPSHOT_STATE_BYTES)) {
          room.thaw();
          return null;
        }
        return {
          simVersion: game.simVersion,
          tick: at.tick,
          seats: [...at.seats.keys()].toSorted((a, b) => a - b),
          state: Buffer.from(encoded).toString("base64"),
          hash: game.hashState(at.state),
        };
      },
      thaw: () => room.thaw(),
      // The host's restart (#301): only a game with a restart hook offers one.
      ...(game.restart === undefined ? {} : { restart: () => room.restart() }),
      drainTickDurations: () => {
        const taken = ticks;
        ticks = [];
        return taken;
      },
      stop: () => room.stop(),
    };
  };
}

/** The tick, state and seats of a moved game, when this game's `simVersion` can read its state. */
function resumeFrom<S>(game: RealtimeGame<S>, from: RoomSnapshot) {
  if (from.simVersion !== game.simVersion) return undefined;
  const state = game.decodeState(new Uint8Array(Buffer.from(from.state, "base64")));
  if (state === null || (from.hash !== undefined && game.hashState(state) !== from.hash)) return undefined;
  return { tick: from.tick, state, seats: from.seats };
}

export function gameRuntime(games: ReadonlyMap<string, StartGame>): GameRuntime {
  return { start: (gameId, output, from) => games.get(gameId)?.(output, from) ?? null };
}
