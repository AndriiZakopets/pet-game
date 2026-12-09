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

/** Safe points every 5 s (ADR-0011 → Probe game: a configurable safe point, default every 5 s). */
export const SAFE_POINT_EVERY_TICKS = 5 * TICK_HZ;

export const probeRealtimeGame: RealtimeGame<SquaresState> = {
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
  isSafePoint: (_state, tick) => tick % SAFE_POINT_EVERY_TICKS === 0,
};
