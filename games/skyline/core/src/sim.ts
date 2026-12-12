/**
 * The first game's simulation: state, one fixed tick and the state hash. Pure.
 *
 * **A placeholder body step until #66.** Each seat's body starts at its level's spawn point, walks
 * at a constant speed while `left` or `right` is held, falls under gravity up to a terminal speed,
 * jumps at a fixed speed when `jump` is pressed on the ground, and collides with the level's solid
 * tiles (`collide.ts`, #65). Bodies pass through each other and through objects. Movement (#66)
 * replaces the body step and its constants; stacking (#67), gates (#70) and respawn (#73) follow.
 * Each change to what a replay plays to bumps `SIM_VERSION` and re-records the goldens
 * (README.md → When the simulation changes).
 */
import { moveBody } from "./collide.ts";
import { type Fx, add, fromRaw, fx, min, mulInt, neg, perTick } from "./fixed.ts";
import type { Level } from "./level.ts";
import { BODY_SIZE, type Box, TILE_PX, VIEW_HEIGHT_PX } from "./world.ts";

export { MAX_SEATS } from "./world.ts";

/** The version of the simulation rules; a replay plays only on the version it was recorded for. */
export const SIM_VERSION = 2;
/** Fixed tick rate (ADR-0005). */
export const TICK_HZ = 256;

/** Input actions as bits (design.md → Players and input; `interact` is in the set but unused by the demo). */
export const INPUT = { left: 1, right: 2, jump: 4, interact: 8 } as const;
/** Every input bit; other bits are not input. */
export const INPUT_MASK = 0b1111;

export interface SeatState {
  /** The input held during the last tick. */
  readonly input: number;
  /** The body's top-left corner and velocity (per tick), y down. */
  readonly x: Fx;
  readonly y: Fx;
  readonly vx: Fx;
  readonly vy: Fx;
}

export interface SkylineState {
  /** Ticks stepped since the start. */
  readonly tick: number;
  readonly levelId: string;
  readonly seats: readonly SeatState[];
}

// Placeholder constants (#66 tunes the real ones), per second and converted to per tick once.
const WALK_SPEED = perTick(fx(120), TICK_HZ);
const GRAVITY = perTick(perTick(fx(1800), TICK_HZ), TICK_HZ);
const JUMP_SPEED = perTick(fx(500), TICK_HZ);
/** Terminal fall speed per tick: the fastest a body moves down. */
export const MAX_FALL_SPEED = perTick(fx(600), TICK_HZ);
/** A body this far below the level's bottom goes back to its spawn point (a stand-in for respawn, #73). */
const FALL_OUT = fx(2 * VIEW_HEIGHT_PX);
const STEP_DOWN = fromRaw(1);

/** Every seat's body at rest on its spawn point. Throws if `seats` is more than the level's spawn points. */
export function initState(level: Level, seats: number): SkylineState {
  if (seats > level.spawns.length) throw new RangeError(`initState: ${seats} seats, ${level.spawns.length} spawns`);
  return {
    tick: 0,
    levelId: level.id,
    seats: level.spawns.slice(0, seats).map((p) => ({ input: 0, x: p.x, y: p.y, vx: fx(0), vy: fx(0) })),
  };
}

const bodyBox = (seat: SeatState): Box => ({ x: seat.x, y: seat.y, w: BODY_SIZE, h: BODY_SIZE });

function stepSeat(level: Level, seat: SeatState, index: number, input: number): SeatState {
  const box = bodyBox(seat);
  const grounded = moveBody(level, box, fx(0), STEP_DOWN).hitY;
  const push = ((input & INPUT.right) !== 0 ? 1 : 0) - ((input & INPUT.left) !== 0 ? 1 : 0);
  const vx = mulInt(WALK_SPEED, push);
  const jumped = grounded && (input & INPUT.jump) !== 0 && (seat.input & INPUT.jump) === 0;
  const fall = jumped ? neg(JUMP_SPEED) : min(add(seat.vy, GRAVITY), MAX_FALL_SPEED);
  const moved = moveBody(level, box, vx, fall);
  const vy = moved.hitY ? fx(0) : fall;
  const spawn = level.spawns[index]; // always there: initState gives a seat only per spawn point
  if (spawn !== undefined && moved.box.y > add(fx(level.rows * TILE_PX), FALL_OUT)) {
    return { input, x: spawn.x, y: spawn.y, vx: fx(0), vy: fx(0) };
  }
  return { input, x: moved.box.x, y: moved.box.y, vx, vy };
}

/** One tick on `level`, which must be the state's level (`RangeError` otherwise). `inputs[seat]` is that seat's held input bits; a missing entry is no input. */
export function step(level: Level, state: SkylineState, inputs: readonly number[]): SkylineState {
  if (level.id !== state.levelId) throw new RangeError(`step: level ${level.id}, state of level ${state.levelId}`);
  return {
    tick: state.tick + 1,
    levelId: state.levelId,
    seats: state.seats.map((seat, i) => stepSeat(level, seat, i, (inputs[i] ?? 0) & INPUT_MASK)),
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
    h = mix(h, seat.y);
    h = mix(h, seat.vx);
    h = mix(h, seat.vy);
  }
  return h >>> 0;
}
