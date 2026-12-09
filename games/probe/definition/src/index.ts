/**
 * `probe-realtime`'s definition (ADR-0007 → `games/<id>/definition`): the squares simulation
 * handed to the `sync-realtime` kit. Imported by the realtime room server, the bots and the
 * game's client, never by the lobby (that reads the manifest).
 */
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
