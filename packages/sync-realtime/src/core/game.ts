/**
 * What a realtime game gives the `sync-realtime` kit (ADR-0017 → Sync kits): a pure `step` at a
 * fixed tick, a bounded input (one byte per seat per tick, masked), an exact state codec and a
 * safe-point rule. The kit owns everything else of ADR-0005: the loop, clock sync, scheduled and
 * relayed inputs, client re-simulation and transport selection.
 */
export interface RealtimeGame<S> {
  /** Fixed tick rate; part of `simVersion`. */
  readonly tickHz: number;
  readonly simVersion: number;
  /** Seats are 0 … `maxPlayers - 1`. */
  readonly maxPlayers: number;
  /** The input bits the game uses; other bits are dropped at the boundary. */
  readonly inputMask: number;
  initialState(): S;
  /** A seat was taken: the player appears. */
  addPlayer(state: S, seat: number): S;
  /** A seat was vacated (GLOSSARY → seat hold): the player is gone. */
  removePlayer(state: S, seat: number): S;
  /** One tick. `inputs[seat]` are that seat's buttons for this tick. */
  step(state: S, inputs: readonly number[]): S;
  /** Exact binary copy of the state, for netcode snapshots. */
  encodeState(state: S): Uint8Array;
  /** `null` when the bytes are not a valid state. */
  decodeState(bytes: Uint8Array): S | null;
  /** A 32-bit hash of the state, for replays and desync checks. */
  hashState(state: S): number;
  /** Whether the room may migrate at this tick (ADR-0017 → Safe points). */
  isSafePoint(state: S, tick: number): boolean;
}
