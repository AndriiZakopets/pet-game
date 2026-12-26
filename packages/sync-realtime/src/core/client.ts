/**
 * The client side of ADR-0005's "input delay, shared present", pure: the latest netcode snapshot,
 * every scheduled input the client knows (its own and those the server relayed), and the whole
 * world re-simulated from the snapshot to the present tick. An unknown input repeats that seat's
 * last known one (ADR-0005 → Decision 5).
 */
import { type SnapshotHistory, remember } from "./delta.ts";
import type { RealtimeGame } from "./game.ts";
import type { SnapshotMessage } from "./wire.ts";

export interface ClientBase<S> {
  readonly tick: number;
  readonly state: S;
  /** Each seat's input at `tick`. */
  readonly applied: ReadonlyMap<number, number>;
}

export interface ClientModel<S> {
  /** The latest netcode snapshot; `null` before the first. */
  readonly base: ClientBase<S> | null;
  /** Known inputs for ticks after `base.tick`, by seat and tick. */
  readonly known: ReadonlyMap<number, ReadonlyMap<number, number>>;
  /** The states of the latest snapshots applied, by tick: the bases a delta may name (`delta.ts`). */
  readonly history: SnapshotHistory<S>;
}

export const EMPTY_CLIENT: ClientModel<never> = { base: null, known: new Map(), history: new Map<number, never>() };

export function emptyClient<S>(): ClientModel<S> {
  return EMPTY_CLIENT;
}

function setKnown(
  known: Map<number, ReadonlyMap<number, number>>,
  seat: number,
  tick: number,
  bits: number,
  replace: boolean,
): void {
  const seatInputs = known.get(seat);
  if (seatInputs?.get(tick) === bits || (!replace && seatInputs?.has(tick) === true)) return;
  known.set(seat, new Map(seatInputs).set(tick, bits));
}

function prune(
  known: ReadonlyMap<number, ReadonlyMap<number, number>>,
  after: number,
): Map<number, ReadonlyMap<number, number>> {
  const out = new Map<number, ReadonlyMap<number, number>>();
  for (const [seat, inputs] of known) {
    const kept = new Map([...inputs].filter(([tick]) => tick > after));
    if (kept.size > 0) out.set(seat, kept);
  }
  return out;
}

/**
 * Takes a netcode snapshot: a keyframe, or a delta against a snapshot this client applied. An older
 * or equal tick (datagrams arrive in any order), a delta whose base is not in the history, or a
 * state the game cannot decode leaves the model as it was; the server sends a keyframe once the
 * acknowledgement this client keeps sending leaves its history (`delta.ts`). The server's relayed
 * inputs win over guesses.
 */
export function receiveSnapshot<S>(
  game: RealtimeGame<S>,
  model: ClientModel<S>,
  snapshot: SnapshotMessage,
): ClientModel<S> {
  if (model.base !== null && snapshot.tick <= model.base.tick) return model;
  const state = stateOf(game, model, snapshot);
  if (state === null) return model;
  const known = prune(model.known, snapshot.tick);
  const applied = new Map<number, number>();
  for (const seat of snapshot.seats) {
    applied.set(seat.seat, seat.applied);
    seat.relayed.forEach((bits, i) => {
      if (bits !== null) setKnown(known, seat.seat, snapshot.tick + 1 + i, bits, true);
    });
  }
  const history = remember(model.history, snapshot.tick, state);
  return { base: { tick: snapshot.tick, state, applied }, known, history };
}

function stateOf<S>(game: RealtimeGame<S>, model: ClientModel<S>, snapshot: SnapshotMessage): S | null {
  if (snapshot.base === undefined) return game.decodeState(snapshot.state);
  const base = model.history.get(snapshot.base);
  return base === undefined || game.delta === undefined ? null : game.delta.decode(base, snapshot.state);
}

/** Records the client's own scheduled inputs for `firstTick` onwards; a tick already known keeps its input. */
export function scheduleInputs<S>(
  model: ClientModel<S>,
  seat: number,
  firstTick: number,
  buttons: readonly number[],
): ClientModel<S> {
  const after = model.base?.tick ?? Number.NEGATIVE_INFINITY;
  const known = new Map(model.known);
  buttons.forEach((bits, i) => {
    if (firstTick + i > after) setKnown(known, seat, firstTick + i, bits, false);
  });
  return { ...model, known };
}

export interface Simulated<S> {
  readonly tick: number;
  /** The state at `tick - 1`, for drawing between ticks; the base itself when nothing was simulated. */
  readonly previous: S;
  readonly current: S;
}

/**
 * The world at `target`: the snapshot re-simulated with every known input, at most `maxTicks`
 * ticks (a client far behind draws what it can). A target before the snapshot draws the snapshot.
 */
export function simulateTo<S>(
  game: RealtimeGame<S>,
  model: ClientModel<S>,
  target: number,
  maxTicks: number,
): Simulated<S> | null {
  const base = model.base;
  if (base === null) return null;
  const last = new Map(base.applied);
  const end = Math.min(target, base.tick + maxTicks);
  let previous = base.state;
  let current = base.state;
  for (let tick = base.tick + 1; tick <= end; tick++) {
    // An unknown input repeats the seat's last known one: a guess (ADR-0005 → Decision 5). The
    // server idles a silent seat after `idleAfterMs`; the next snapshot corrects the guess.
    const inputs: number[] = [];
    for (const [seat, bits] of last) inputs[seat] = bits;
    for (const [seat, seatInputs] of model.known) {
      const bits = seatInputs.get(tick);
      if (bits === undefined) continue;
      last.set(seat, bits);
      inputs[seat] = bits;
    }
    previous = current;
    current = game.step(current, inputs);
  }
  return { tick: Math.max(base.tick, end), previous, current };
}
