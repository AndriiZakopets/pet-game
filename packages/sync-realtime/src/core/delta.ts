/**
 * Delta snapshots (ADR-0005 → Decision 4; #69), pure: the bounded history of snapshot states both
 * sides keep, and the server's choice of each connection's delta base.
 *
 * The server never trusts an acknowledgement as a base by itself. It may come from the client the
 * page mounted before a move, or name a tick that was never a snapshot of this connection. The
 * base is taken only from the server's own history, at a tick it sent to that connection. Anything
 * else gives a keyframe.
 *
 * Both sides keep the last `DELTA_HISTORY` snapshot states. A client applies only snapshots the
 * server sent, so when the server still holds a client's acknowledged tick, the client holds it too.
 * A client that cannot read a delta (its base is missing or the bytes are bad) acknowledges nothing
 * newer, so its acknowledgement leaves the server's history within `DELTA_HISTORY` snapshots and
 * keyframes follow. It recovers by itself, with no message of its own.
 */

/** Snapshot states kept on each side: 64, so 250 ms at 256 Hz and 500 ms at 128 Hz of round trip. */
export const DELTA_HISTORY = 64;

/** Snapshot states by tick, oldest first, at most `DELTA_HISTORY`. */
export type SnapshotHistory<S> = ReadonlyMap<number, S>;

/** The history with `state` at `tick`, newer than every tick in it; the oldest drops past the bound. */
export function remember<S>(history: SnapshotHistory<S>, tick: number, state: S): SnapshotHistory<S> {
  const next = new Map(history);
  next.delete(tick);
  next.set(tick, state);
  for (const oldest of next.keys()) {
    if (next.size <= DELTA_HISTORY) break;
    next.delete(oldest);
  }
  return next;
}

/**
 * The base for a connection's snapshot at `tick`: its acknowledged tick, when that is a snapshot
 * the server still holds, sent to this connection (at or after `firstSent`, the first snapshot it
 * got) and before `tick`. `null`: send a keyframe.
 */
export function chooseBase<S>(
  history: SnapshotHistory<S>,
  ack: number | undefined,
  firstSent: number | undefined,
  tick: number,
): number | null {
  if (ack === undefined || firstSent === undefined) return null;
  return ack >= firstSent && ack < tick && history.has(ack) ? ack : null;
}
