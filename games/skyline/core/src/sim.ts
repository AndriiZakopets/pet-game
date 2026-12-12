/**
 * The first game's simulation: state, one fixed tick and the state hash. Pure.
 *
 * Each tick every seat's body runs, jumps and falls (`movement.ts`, #66) against the level's solid
 * tiles (`collide.ts`, #65), held inside the shared camera's view, and then the camera follows the
 * bodies (`camera.ts`). Bodies still pass through each other and through objects: stacking (#67),
 * gates (#70) and respawn (#73) follow. Each change to what a replay plays to bumps `SIM_VERSION`
 * and re-records the goldens (README.md → When the simulation changes).
 */
import { type Camera, inView, initCamera, stepCamera, viewSpan } from "./camera.ts";
import { abs, add, fx, sub } from "./fixed.ts";
import { INPUT_MASK } from "./input.ts";
import type { Level } from "./level.ts";
import { type SeatState, restingSeat, stepBody } from "./movement.ts";
import { tickTuning } from "./tuning.ts";
import { BODY_PX, type Point, TILE_PX, VIEW_HEIGHT_PX, VIEW_WIDTH_PX } from "./world.ts";

export { MAX_SEATS } from "./world.ts";
export { INPUT, INPUT_MASK } from "./input.ts";
export type { SeatState } from "./movement.ts";
export type { Camera } from "./camera.ts";

/** The version of the simulation rules; a replay plays only on the version it was recorded for. */
export const SIM_VERSION = 3;
/** Fixed tick rate (ADR-0005). */
export const TICK_HZ = 256;
/** The constants of `tuning.ts` per tick at `TICK_HZ`. */
export const TICK_TUNING = tickTuning(TICK_HZ);
/** Terminal fall speed per tick: the fastest a body moves down. */
export const MAX_FALL_SPEED = TICK_TUNING.maxFallSpeed;

export interface SkylineState {
  /** Ticks stepped since the start. */
  readonly tick: number;
  readonly levelId: string;
  readonly camera: Camera;
  readonly seats: readonly SeatState[];
}

/** A body this far below the level's bottom respawns (a stand-in for the respawn rules of #73). */
const FALL_OUT = fx(2 * VIEW_HEIGHT_PX);

/** Every seat's body at rest on its spawn point, the camera centred on them. Throws if `seats` is more than the level's spawn points. */
export function initState(level: Level, seats: number): SkylineState {
  if (seats > level.spawns.length) throw new RangeError(`initState: ${seats} seats, ${level.spawns.length} spawns`);
  const spawns = level.spawns.slice(0, seats);
  return {
    tick: 0,
    levelId: level.id,
    camera: initCamera(
      level,
      spawns.map((p) => p.x),
    ),
    seats: spawns.map((p) => restingSeat(p.x, p.y)),
  };
}

/**
 * The respawn point in the camera's view nearest its centre, ties to the lower x (design.md →
 * Falling out). `compileLevel` makes sure one is in view at every camera position and that a level
 * has respawn points (its spawn points count).
 */
export function respawnPoint(level: Level, camera: Camera): Point {
  const centre = add(camera.x, fx((VIEW_WIDTH_PX - BODY_PX) / 2));
  const before = (a: Point, b: Point): boolean => {
    const [inA, inB] = [inView(camera, a.x), inView(camera, b.x)];
    if (inA !== inB) return inA;
    const [da, db] = [abs(sub(a.x, centre)), abs(sub(b.x, centre))];
    return da < db || (da === db && a.x < b.x);
  };
  return level.respawns.reduce((best, p) => (before(p, best) ? p : best));
}

/** One tick on `level`, which must be the state's level (`RangeError` otherwise). `inputs[seat]` is that seat's held input bits; a missing entry is no input. */
export function step(level: Level, state: SkylineState, inputs: readonly number[]): SkylineState {
  if (level.id !== state.levelId) throw new RangeError(`step: level ${level.id}, state of level ${state.levelId}`);
  const view = viewSpan(state.camera);
  const bottom = add(fx(level.rows * TILE_PX), FALL_OUT);
  const seats = state.seats.map((seat, i) => {
    const input = (inputs[i] ?? 0) & INPUT_MASK;
    const moved = stepBody(level, TICK_TUNING, seat, input, view);
    if (moved.y <= bottom) return moved;
    // Stand-in until #73: back at once to the in-view respawn point nearest the camera's centre.
    const point = respawnPoint(level, state.camera);
    return restingSeat(point.x, point.y, input);
  });
  return {
    tick: state.tick + 1,
    levelId: state.levelId,
    camera: stepCamera(
      level,
      state.camera,
      seats.map((s) => s.x),
      TICK_TUNING.cameraSpeed,
    ),
    seats,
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
  h = mix(h, state.camera.x);
  h = mix(h, state.seats.length);
  for (const seat of state.seats) {
    h = mix(h, seat.input);
    h = mix(h, seat.x);
    h = mix(h, seat.y);
    h = mix(h, seat.vx);
    h = mix(h, seat.vy);
    h = mix(h, seat.coyote);
    h = mix(h, seat.buffer);
  }
  return h >>> 0;
}
