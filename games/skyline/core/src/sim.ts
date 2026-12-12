/**
 * The first game's simulation: state, one fixed tick and the state hash. Pure.
 *
 * **A harness placeholder until #65 and #66.** It has no game rules yet: each seat's held input
 * drives a fixed-point velocity and position, only so that the golden replays exercise the
 * fixed-point module and the cross-engine check compares real arithmetic. The level format (#65)
 * and movement (#66) replace `SeatState`, `initState` and `step`; each change to what a replay plays
 * to bumps `SIM_VERSION` and re-records the goldens (README.md → When the simulation changes).
 */
import { type Fx, add, clamp, divInt, fx, mul, mulInt, neg, perTick, ratio } from "./fixed.ts";

/** The version of the simulation rules; a replay plays only on the version it was recorded for. */
export const SIM_VERSION = 1;
/** Fixed tick rate (ADR-0005). */
export const TICK_HZ = 256;
/** Seats a level can have (design.md → Players and input). */
export const MAX_SEATS = 8;

/** Input actions as bits (design.md → Players and input; `interact` is in the set but unused by the demo). */
export const INPUT = { left: 1, right: 2, jump: 4, interact: 8 } as const;
/** Every input bit; other bits are not input. */
export const INPUT_MASK = 0b1111;

export interface SeatState {
  /** The input held during the last tick. */
  readonly input: number;
  readonly x: Fx;
  readonly vx: Fx;
}

export interface SkylineState {
  /** Ticks stepped since the start. */
  readonly tick: number;
  readonly levelId: string;
  readonly seats: readonly SeatState[];
}

// Placeholder constants, per second and converted to per tick once.
const ACCEL = perTick(perTick(fx(1800), TICK_HZ), TICK_HZ);
const DRAG = ratio(255, 256);
const EDGE = fx(4096);

export function initState(levelId: string, seats: number): SkylineState {
  const seat: SeatState = { input: 0, x: fx(0), vx: fx(0) };
  return { tick: 0, levelId, seats: Array.from({ length: seats }, () => seat) };
}

function stepSeat(seat: SeatState, input: number): SeatState {
  const push = ((input & INPUT.right) !== 0 ? 1 : 0) - ((input & INPUT.left) !== 0 ? 1 : 0);
  let vx = add(mul(seat.vx, DRAG), mulInt(ACCEL, push));
  // A pressed jump halves the speed, and interact reverses it: arbitrary, for more arithmetic.
  if ((input & INPUT.jump) !== 0 && (seat.input & INPUT.jump) === 0) vx = divInt(vx, 2);
  if ((input & INPUT.interact) !== 0) vx = neg(vx);
  const x = clamp(add(seat.x, vx), neg(EDGE), EDGE);
  // A seat at an edge stops there.
  return { input, x, vx: x === EDGE || x === neg(EDGE) ? fx(0) : vx };
}

/** One tick. `inputs[seat]` is that seat's held input bits; a missing entry is no input. */
export function step(state: SkylineState, inputs: readonly number[]): SkylineState {
  return {
    tick: state.tick + 1,
    levelId: state.levelId,
    seats: state.seats.map((seat, i) => stepSeat(seat, (inputs[i] ?? 0) & INPUT_MASK)),
  };
}

/** FNV-1a, 32 bits, over the bytes of 32-bit integers (as the probe game's hash). */
function mix(h: number, n: number): number {
  let out = h;
  for (let shift = 0; shift < 32; shift += 8) {
    out ^= (n >>> shift) & 0xff;
    out = Math.imul(out, 0x01000193);
  }
  return out;
}

/** A 32-bit hash of every field of the state; equal states hash equal on every engine. */
export function hashState(state: SkylineState): number {
  let h = mix(0x811c9dc5, state.tick);
  h = mix(h, state.levelId.length);
  for (let i = 0; i < state.levelId.length; i++) h = mix(h, state.levelId.charCodeAt(i));
  h = mix(h, state.seats.length);
  for (const seat of state.seats) {
    h = mix(h, seat.input);
    h = mix(h, seat.x);
    h = mix(h, seat.vx);
  }
  return h >>> 0;
}
