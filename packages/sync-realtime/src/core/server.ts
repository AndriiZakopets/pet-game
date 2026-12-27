/**
 * The authoritative side of a realtime room, pure (ADR-0005 → Decision 1, 3, 4): inputs scheduled
 * for future ticks, applied at their tick, a missing input repeated for a while and then idle,
 * and the netcode snapshot that relays every input already received. The server shell owns the
 * clock and the sockets and calls these functions.
 *
 * The server holds inputs at most MAX_RELAYED ticks ahead, whatever `maxAheadMs` says, so every
 * input it holds fits in a snapshot's relay.
 */
import type { RealtimeGame } from "./game.ts";
import { MAX_RELAYED, type SeatInputsView, type SnapshotMessage } from "./wire.ts";

export interface SeatInputs {
  /** Inputs received for ticks after the room's tick. */
  readonly pending: ReadonlyMap<number, number>;
  /** The input applied at the room's tick. */
  readonly applied: number;
  /** The last tick that applied a received input (not a repeat); `-Infinity` before any. */
  readonly lastReceivedAt: number;
}

export interface ServerRoom<S> {
  /** The last simulated tick. */
  readonly tick: number;
  readonly state: S;
  /** Seated players, by seat. */
  readonly seats: ReadonlyMap<number, SeatInputs>;
}

const NO_INPUTS: SeatInputs = { pending: new Map(), applied: 0, lastReceivedAt: Number.NEGATIVE_INFINITY };

export function createServerRoom<S>(game: RealtimeGame<S>, tick = 0): ServerRoom<S> {
  return { tick, state: game.initialState(), seats: new Map() };
}

/**
 * A room moved here at a safe point (ADR-0017 → Safe points and migration): its tick, state and
 * seats, with no inputs held yet. The players are already in `state`, so `addPlayer` does not run.
 */
export function resumeServerRoom<S>(tick: number, state: S, seats: readonly number[]): ServerRoom<S> {
  return { tick, state, seats: new Map(seats.map((seat) => [seat, NO_INPUTS])) };
}

/** Makes the room's players exactly `seats`: newcomers appear, vacated seats disappear. */
export function setSeats<S>(game: RealtimeGame<S>, room: ServerRoom<S>, seats: readonly number[]): ServerRoom<S> {
  const wanted = new Set(seats.filter((s) => Number.isInteger(s) && s >= 0 && s < game.maxPlayers));
  let state = room.state;
  const next = new Map<number, SeatInputs>();
  for (const [seat, inputs] of room.seats) {
    if (wanted.has(seat)) next.set(seat, inputs);
    else state = game.removePlayer(state, seat);
  }
  for (const seat of [...wanted].toSorted((a, b) => a - b)) {
    if (next.has(seat)) continue;
    state = game.addPlayer(state, seat);
    next.set(seat, NO_INPUTS);
  }
  if (state === room.state && next.size === room.seats.size) return room;
  return { ...room, state, seats: next };
}

/**
 * The host's restart between two ticks: the game's `restart` of the room's state, at the same tick
 * and with the same seats and the inputs they already sent, so the next tick plays on from it. The
 * room as it was when the game has no restart.
 */
export function restartServerRoom<S>(game: RealtimeGame<S>, room: ServerRoom<S>): ServerRoom<S> {
  return game.restart === undefined ? room : { ...room, state: game.restart(room.state) };
}

/**
 * Takes a seat's inputs for `firstTick` onwards. Kept: ticks after the room's tick and at most
 * `maxAheadTicks` ahead; an input already held for a tick is never replaced (ADR-0005: the server
 * never accepts an input for a tick it has already simulated).
 */
export function receiveInputs<S>(
  game: RealtimeGame<S>,
  room: ServerRoom<S>,
  seat: number,
  firstTick: number,
  buttons: readonly number[],
  maxAheadTicks: number,
): ServerRoom<S> {
  const current = room.seats.get(seat);
  if (current === undefined) return room;
  const ahead = Math.min(maxAheadTicks, MAX_RELAYED);
  let pending: Map<number, number> | null = null;
  buttons.forEach((bits, i) => {
    const tick = firstTick + i;
    if (tick <= room.tick || tick > room.tick + ahead || current.pending.has(tick)) return;
    pending ??= new Map(current.pending);
    pending.set(tick, bits & game.inputMask);
  });
  if (pending === null) return room;
  const seats = new Map(room.seats).set(seat, { ...current, pending });
  return { ...room, seats };
}

/** Simulates the next tick. A seat with no input for it repeats its last one for `idleTicks`, then idles. */
export function advance<S>(game: RealtimeGame<S>, room: ServerRoom<S>, idleTicks: number): ServerRoom<S> {
  const tick = room.tick + 1;
  const inputs: number[] = [];
  const seats = new Map<number, SeatInputs>();
  for (const [seat, current] of room.seats) {
    const received = current.pending.get(tick);
    let next: SeatInputs;
    if (received !== undefined) {
      const pending = new Map(current.pending);
      pending.delete(tick);
      next = { pending, applied: received, lastReceivedAt: tick };
    } else {
      // The server repeats a missing input only for `idleTicks`, then idles the seat; clients keep
      // guessing the last one (client.ts) until a snapshot says otherwise.
      const applied = tick - current.lastReceivedAt <= idleTicks ? current.applied : 0;
      next = applied === current.applied ? current : { ...current, applied };
    }
    seats.set(seat, next);
    inputs[seat] = next.applied;
  }
  return { tick, state: game.step(room.state, inputs), seats };
}

/** The netcode snapshot of the room's tick: state, each seat's applied input and its relayed inputs. */
export function snapshotOf<S>(game: RealtimeGame<S>, room: ServerRoom<S>): SnapshotMessage {
  const seats: SeatInputsView[] = [];
  for (const [seat, inputs] of [...room.seats].toSorted(([a], [b]) => a - b)) {
    // Every held input up to MAX_RELAYED ticks ahead, gaps included (ADR-0005 → Decision 4).
    const held = [...inputs.pending.keys()].filter((t) => t > room.tick && t <= room.tick + MAX_RELAYED);
    const span = held.length === 0 ? 0 : Math.max(...held) - room.tick;
    const relayed = Array.from({ length: span }, (_, i) => inputs.pending.get(room.tick + 1 + i) ?? null);
    seats.push({ seat, applied: inputs.applied, relayed });
  }
  return { type: "snapshot", tick: room.tick, seats, state: game.encodeState(room.state) };
}

/**
 * A client's acknowledgement (game channel 2): the latest snapshot tick it applied, which a
 * delta may later be taken against. Kept only when it moves forward and is not ahead of the room;
 * anything else leaves `acks` as it was.
 */
export function acknowledge(
  acks: ReadonlyMap<number, number>,
  client: number,
  tick: number,
  roomTick: number,
): ReadonlyMap<number, number> {
  const before = acks.get(client);
  if (!Number.isInteger(tick) || tick < 0 || tick > roomTick || (before !== undefined && tick <= before)) return acks;
  return new Map(acks).set(client, tick);
}
