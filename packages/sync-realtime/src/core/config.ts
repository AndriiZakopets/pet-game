/**
 * The kit's tunables (ADR-0005 → Decision 8): every value has a default here, the server shell
 * reads overrides from its environment and sends the effective values to every client. The tick
 * rate is not among them: it belongs to the game's `simVersion`.
 */
export interface RealtimeConfig {
  /** A netcode snapshot every N ticks (1: every tick, the default at 256 Hz). */
  readonly snapshotEvery: number;
  /** Auto input delay never exceeds this (ADR-0005: 100 ms). */
  readonly inputDelayCapMs: number;
  /** A seat without inputs repeats its last one this long, then idles (ADR-0005: 100 ms). */
  readonly idleAfterMs: number;
  /** No snapshot this long: the client freezes and shows "reconnecting" (ADR-0005: 250 ms). */
  readonly freezeMs: number;
  /** Every input message repeats the inputs of this long, so one lost datagram costs nothing. */
  readonly redundantMs: number;
  /** The server drops inputs scheduled further ahead than this, or than a snapshot relays (`MAX_RELAYED` ticks). */
  readonly maxAheadMs: number;
  /** How often a client measures the round trip once its clock is synced. */
  readonly pingEveryMs: number;
}

export const DEFAULT_REALTIME_CONFIG: RealtimeConfig = {
  snapshotEvery: 1,
  inputDelayCapMs: 100,
  idleAfterMs: 100,
  freezeMs: 250,
  redundantMs: 133,
  maxAheadMs: 250,
  pingEveryMs: 1_000,
};

/** The values a room of `game` runs with: the game's own snapshot rate wins over the server's. */
export function effectiveConfig(game: { readonly snapshotEvery?: number }, config: RealtimeConfig): RealtimeConfig {
  return game.snapshotEvery === undefined ? config : { ...config, snapshotEvery: game.snapshotEvery };
}

/** Milliseconds as whole ticks, rounded up. */
export function msToTicks(ms: number, tickHz: number): number {
  return Math.ceil((ms * tickHz) / 1_000);
}
