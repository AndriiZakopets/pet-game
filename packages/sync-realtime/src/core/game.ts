/**
 * What a realtime game gives the `sync-realtime` kit (ADR-0017 → Sync kits): a pure `step` at a
 * fixed tick, a bounded input (one byte per seat per tick, masked), an exact state codec and a
 * safe-point rule, and optionally a delta codec and its own snapshot rate. The kit owns everything
 * else of ADR-0005: the loop, clock sync, scheduled and relayed inputs, acknowledgements, the
 * choice of each player's delta base, client re-simulation and transport selection.
 */

/**
 * A game's delta codec (#69): its state against a base state both sides hold. Exact: decoding what
 * `encode(base, state)` wrote against the same base gives `state` back. Adding one to a game or
 * changing what it writes changes what its clients must read, so it bumps the game's `simVersion`
 * (clients on another `simVersion` refuse the room's snapshots; live-compatibility.md rule 3).
 */
export interface DeltaCodec<S> {
  encode(base: S, state: S): Uint8Array;
  /** `null` when the bytes are not a delta against this base. Never throws. */
  decode(base: S, bytes: Uint8Array): S | null;
}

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
  /**
   * The host's restart (#301): the state started again with the same seats, for example the level
   * from its start. The server applies it between two ticks, so it reaches every client in the
   * next snapshot, as a seat change does, and their prediction rolls back to it. Without one the
   * game has no restart and the room server refuses the host's.
   */
  restart?(state: S): S;
  /**
   * The game's delta codec. With one, a game channel 2 connection gets each snapshot as a delta
   * against the latest one it acknowledged, when the server still holds it; without, every
   * snapshot is a keyframe.
   */
  readonly delta?: DeltaCodec<S>;
  /**
   * A netcode snapshot every N ticks, for the game's egress budget (ADR-0005 → Decision 4: 2 at
   * 256 Hz is 128 Hz). It wins over the server's `NETCODE_SNAPSHOT_EVERY`; absent, that one applies.
   */
  readonly snapshotEvery?: number;
}
