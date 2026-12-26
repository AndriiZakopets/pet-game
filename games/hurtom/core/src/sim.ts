/**
 * The first game's simulation: state, one fixed tick and the state hash. Pure.
 *
 * Each tick every seat's body runs, jumps and falls (`movement.ts`, #66) against the level's solid
 * tiles (`collide.ts`, #65), held inside the shared camera's view, and then the camera follows the
 * bodies (`camera.ts`). Bodies are solid to each other and stack (#67) and to the gates' solid
 * parts; after the bodies, plates, buttons and gates take their tick (`objects.ts`, #70). Respawn
 * (#73) follows. Each change to what a replay plays to bumps `SIM_VERSION`
 * and re-records the goldens (README.md → When the simulation changes).
 */
import { type Camera, initCamera, stepCamera, viewSpan } from "./camera.ts";
import { type Fx, abs, add, fx, sub } from "./fixed.ts";
import { INPUT_MASK } from "./input.ts";
import type { Level } from "./level.ts";
import { overlaps, standsOn } from "./contact.ts";
import { type SeatState, bodyBox, restingSeat, stepBodies } from "./movement.ts";
import { gateBoxes, initObjects, stepObjects } from "./objects.ts";
import { tickTuning } from "./tuning.ts";
import { BODY_PX, type Point, TILE_PX, VIEW_HEIGHT_PX, VIEW_WIDTH_PX } from "./world.ts";

export { MAX_SEATS } from "./world.ts";
export { INPUT, INPUT_MASK } from "./input.ts";
export type { SeatState } from "./movement.ts";
export type { Camera } from "./camera.ts";

/** The version of the simulation rules; a replay plays only on the version it was recorded for. */
export const SIM_VERSION = 5;
/** Fixed tick rate (ADR-0005). */
export const TICK_HZ = 256;
/** The constants of `tuning.ts` per tick at `TICK_HZ`. */
export const TICK_TUNING = tickTuning(TICK_HZ);
/** Terminal fall speed per tick: the fastest a body moves down. */
export const MAX_FALL_SPEED = TICK_TUNING.maxFallSpeed;

export interface HurtomState {
  /** Ticks stepped since the start. */
  readonly tick: number;
  readonly levelId: string;
  readonly camera: Camera;
  readonly seats: readonly SeatState[];
  /** Per object of the level, in its order: a plate or button on (1) or off (0), a gate's opening in ticks (`objects.ts`). */
  readonly objects: readonly number[];
}

/** A body this far below the level's bottom respawns (a stand-in for the respawn rules of #73). */
const FALL_OUT = fx(2 * VIEW_HEIGHT_PX);

/** Every seat's body at rest on its spawn point, the camera centred on them. Throws if `seats` is more than the level's spawn points. */
export function initState(level: Level, seats: number): HurtomState {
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
    objects: initObjects(level),
  };
}

/**
 * The respawn point in the camera's view nearest its centre, ties to the lower x (design.md →
 * Falling out). Simply the point nearest the centre: one in view is at most half a view from it, one
 * out of view further. `compileLevel` makes sure a level has respawn points (its spawn points count)
 * and one in view at every camera position.
 */
export function respawnPoint(level: Level, camera: Camera): Point {
  const centre = add(camera.x, fx((VIEW_WIDTH_PX - BODY_PX) / 2));
  const distance = (p: Point): number => abs(sub(p.x, centre));
  return level.respawns.reduce((best, p) => {
    const d = distance(p) - distance(best);
    return d < 0 || (d === 0 && p.x < best.x) ? p : best;
  });
}

/**
 * Which bodies have fallen out: below `bottom`, or standing on a body that has (lowest first, so a
 * body landing on a waiting body waits too instead of playing on far below the level).
 */
function fallenOut(seats: readonly SeatState[], bottom: Fx): boolean[] {
  const out = seats.map((s) => s.y > bottom);
  const boxes = seats.map(bodyBox);
  const order = boxes.map((box, i) => ({ box, i })).toSorted((a, b) => b.box.y - a.box.y || a.box.x - b.box.x);
  for (const { box, i } of order) {
    if (!out[i]) out[i] = order.some((o) => out[o.i] === true && standsOn(box, o.box));
  }
  return out;
}

/**
 * One tick on `level`, which must be the state's level (`RangeError` otherwise). `inputs[seat]` is that
 * seat's held input bits; a missing entry is no input.
 *
 * Every body moves at once (`stepBodies`), against the gates' solid parts as they stand at the start
 * of the tick. A body far below the level, or standing on one, is put back
 * on the respawn point (`respawnPoint`), lowest first, once no body stands in the way; until then it
 * holds still where it is, so a respawn never overlaps a body (a stand-in for #73). Then the
 * plates, buttons and gates take their tick against the bodies where they ended (`stepObjects`), and
 * the camera follows.
 */
export function step(level: Level, state: HurtomState, inputs: readonly number[]): HurtomState {
  if (level.id !== state.levelId) throw new RangeError(`step: level ${level.id}, state of level ${state.levelId}`);
  const bottom = add(fx(level.rows * TILE_PX), FALL_OUT);
  const masked = state.seats.map((_, i) => (inputs[i] ?? 0) & INPUT_MASK);
  const moved = stepBodies(
    level,
    TICK_TUNING,
    state.seats,
    masked,
    viewSpan(state.camera),
    fallenOut(state.seats, bottom),
    gateBoxes(level, state.objects, TICK_TUNING.gateTicks),
  );
  const point = respawnPoint(level, state.camera);
  const spot = bodyBox(point);
  const out = [...moved];
  const fell = fallenOut(moved, bottom);
  const fallen = moved
    .map((seat, i) => ({ seat, i }))
    .filter(({ i }) => fell[i] === true)
    .toSorted((a, b) => b.seat.y - a.seat.y || a.seat.x - b.seat.x);
  for (const { seat, i } of fallen) {
    if (out.some((o) => overlaps(bodyBox(o), spot))) continue;
    out[i] = restingSeat(point.x, point.y, seat.input);
  }
  return {
    tick: state.tick + 1,
    levelId: state.levelId,
    camera: stepCamera(
      level,
      state.camera,
      out.map((s) => s.x),
      TICK_TUNING.cameraSpeed,
    ),
    seats: out,
    objects: stepObjects(level, TICK_TUNING.gateTicks, state.objects, state.seats, out),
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
export function hashState(state: HurtomState): number {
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
  h = mix(h, state.objects.length);
  for (const value of state.objects) h = mix(h, value);
  return h >>> 0;
}
