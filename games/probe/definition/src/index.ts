/**
 * `probe-realtime`'s definition (ADR-0007 → `games/<id>/definition`, the contract's
 * `GameDefinition`): the squares simulation handed to the `sync-realtime` kit and the snapshot
 * codec. Imported by the realtime room server, the bots and the game's client, never by the lobby
 * (that reads the manifest).
 */
import type { GameDefinition, SnapshotCodec } from "@pet-game/game-contract";
import {
  EMPTY,
  INPUT_MASK,
  SIM_VERSION,
  type SquaresState,
  TICK_HZ,
  addSquare,
  hashSquares,
  removeSquare,
  step,
} from "@pet-game/probe-core";
import { probeRealtime } from "@pet-game/probe-manifest";
import type { RealtimeGame } from "@pet-game/sync-realtime";
import { decodeSquares, encodeSquares } from "./codec/state.ts";

export { decodeSquares, encodeSquares } from "./codec/state.ts";

/** The default safe point: every 5 s (ADR-0011 → Probe game: a configurable safe point). */
export const DEFAULT_SAFE_POINT_EVERY_MS = 5_000;

export interface ProbeRealtimeOptions {
  /** A safe point every this many milliseconds of game time (whole ticks, at least one). */
  readonly safePointEveryMs?: number;
}

/** `probe-realtime` for the kit, with its safe-point interval (tests and release drills tune it). */
export function createProbeRealtimeGame(options: ProbeRealtimeOptions = {}): RealtimeGame<SquaresState> {
  const everyTicks = Math.max(
    1,
    Math.round(((options.safePointEveryMs ?? DEFAULT_SAFE_POINT_EVERY_MS) * TICK_HZ) / 1_000),
  );
  return { ...base, isSafePoint: (_state, tick) => tick % everyTicks === 0 };
}

const base: Omit<RealtimeGame<SquaresState>, "isSafePoint"> = {
  tickHz: TICK_HZ,
  simVersion: SIM_VERSION,
  maxPlayers: probeRealtime.players.max,
  inputMask: INPUT_MASK,
  initialState: () => EMPTY,
  addPlayer: addSquare,
  removePlayer: removeSquare,
  step,
  encodeState: encodeSquares,
  decodeState: decodeSquares,
  hashState: (state) => hashSquares(state),
};

export const probeRealtimeGame: RealtimeGame<SquaresState> = createProbeRealtimeGame();

/** Snapshot version 1 is the only one so far: `migrate` passes it through and knows no other. */
export const squaresSnapshot: SnapshotCodec<SquaresState> = {
  encode: encodeSquares,
  decode: decodeSquares,
  migrate: (from, bytes) => (from === probeRealtime.versions.snapshot ? bytes : null),
};

/** What the realtime room server's registry lists (`apps/room-server-realtime/src/games.ts`). */
export const probeRealtimeDefinition: GameDefinition<SquaresState, RealtimeGame<SquaresState>> = {
  manifest: probeRealtime,
  sync: probeRealtimeGame,
  snapshot: squaresSnapshot,
};
