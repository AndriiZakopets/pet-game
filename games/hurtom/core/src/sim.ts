/**
 * The first game's simulation: state, one fixed tick, the level's flow and the state hash. Pure.
 *
 * Each tick every seated body in play runs, jumps and falls (`movement.ts`, #66) against the level's
 * solid tiles (`collide.ts`, #65), held inside the shared camera's view. Bodies are solid to each
 * other and stack (#67) and to the gates' solid parts; after the bodies, plates, buttons and gates
 * take their tick (`objects.ts`, #70), then the camera follows the bodies (`camera.ts`).
 *
 * The level's flow (#73; design.md → Win, → Falling out, respawn and restart):
 * - A body whose top passes the level's bottom is **out of play** at once: it no longer collides,
 *   presses plates or holds the camera, and its seat counts the respawn. After `respawnTicks` it
 *   reappears at rest on `respawnPoint` once no body in play covers that point. When several are
 *   ready, the one that has waited longest goes first, then the lowest, then the leftmost, so the
 *   result does not depend on the order of the seats; only seats taken on one tick during the level,
 *   which wait at the same place for the same time whatever their input, go in seat order. Only one
 *   body can take the point per tick.
 * - The level is **complete** on the tick every seated body is in play and wholly inside the exit
 *   zone; `doneTick` records it, and from then on a tick only counts (`isSafePoint` is true).
 * - A vacated seat (`seatVacated`) has no body and does not count; a seat taken before the level's
 *   first tick (`seatTaken`) stands on its own spawn point, one taken later appears at the respawn
 *   point. `startLevel` starts the next level, or the same one
 *   again for the host's restart, with the same seats.
 *
 * Each change to what a replay plays to bumps `SIM_VERSION` and re-records the goldens (README.md →
 * When the simulation changes).
 */
import { type Camera, initCamera, stepCamera, viewSpan } from "./camera.ts";
import { abs, add, fx, sub } from "./fixed.ts";
import { INPUT_MASK } from "./input.ts";
import type { Level } from "./level.ts";
import { overlaps } from "./contact.ts";
import { type SeatState, bodyBox, restingSeat, stepBodies } from "./movement.ts";
import { gateBoxes, initObjects, stepObjects } from "./objects.ts";
import { tickTuning } from "./tuning.ts";
import { BODY_PX, BODY_SIZE, MAX_SEATS, type Point, TILE_PX, VIEW_WIDTH_PX } from "./world.ts";

export { MAX_SEATS } from "./world.ts";
export { INPUT, INPUT_MASK } from "./input.ts";
export type { SeatState } from "./movement.ts";
export type { Camera } from "./camera.ts";

/** The version of the simulation rules; a replay plays only on the version it was recorded for. */
export const SIM_VERSION = 6;
/** Fixed tick rate (ADR-0005). */
export const TICK_HZ = 256;
/** The constants of `tuning.ts` per tick at `TICK_HZ`. */
export const TICK_TUNING = tickTuning(TICK_HZ);
/** Terminal fall speed per tick: the fastest a body moves down. */
export const MAX_FALL_SPEED = TICK_TUNING.maxFallSpeed;
/** The largest count a seat's `fallen` and `respawns` reach; they stop there (a signed 32-bit integer). */
export const MAX_COUNT = 0x7fff_ffff;

export interface HurtomState {
  /** Ticks stepped since the start; restarts and new levels keep counting. */
  readonly tick: number;
  readonly levelId: string;
  readonly camera: Camera;
  /** Per seat, in seat order; a vacant seat keeps its place (`VACANT_SEAT`). */
  readonly seats: readonly SeatState[];
  /** Per object of the level, in its order: a plate or button on (1) or off (0), a gate's opening in ticks (`objects.ts`). */
  readonly objects: readonly number[];
  /** The tick the level started on. */
  readonly startTick: number;
  /** The tick the level was completed on; 0 while it is played. */
  readonly doneTick: number;
}

/** A vacant seat: no player, no body. */
export const VACANT_SEAT: SeatState = { ...restingSeat(fx(0), fx(0)), seated: 0 };

/** Whether the seat's body is in play: seated and not fallen out. */
export const inPlay = (seat: SeatState): boolean => seat.seated === 1 && seat.fallen === 0;

/**
 * The level from its start with the given seats taken: each seated body at rest on its own spawn
 * point, respawn counts at 0, objects at rest, the camera centred on the bodies, at `tick`.
 */
function freshLevel(caller: string, level: Level, seated: readonly boolean[], tick: number): HurtomState {
  if (seated.length > level.spawns.length) {
    throw new RangeError(`${caller}: ${seated.length} seats, ${level.spawns.length} spawns`);
  }
  const seats = seated.map((taken, i) => {
    const p = level.spawns[i];
    return taken && p !== undefined ? restingSeat(p.x, p.y) : VACANT_SEAT;
  });
  return {
    tick,
    levelId: level.id,
    camera: initCamera(
      level,
      seats.filter(inPlay).map((s) => s.x),
    ),
    seats,
    objects: initObjects(level),
    startTick: tick,
    doneTick: 0,
  };
}

/** Every seat taken, each body at rest on its spawn point, the camera centred on them. Throws if `seats` is more than the level's spawn points. */
export const initState = (level: Level, seats: number): HurtomState =>
  freshLevel(
    "initState",
    level,
    Array.from({ length: Math.max(0, seats) }, () => true),
    0,
  );

/**
 * `level` from its start with the state's seats: the next level, or the state's own for the host's
 * restart (design.md → Falling out, respawn and restart: it resets everyone). The tick goes on;
 * vacant seats stay vacant. Throws if the state has more seats than the level has spawn points.
 */
export const startLevel = (level: Level, state: HurtomState): HurtomState =>
  freshLevel(
    "startLevel",
    level,
    state.seats.map((s) => s.seated === 1),
    state.tick,
  );

/** Seat `seat` vacated (the seat hold ran out, or the player left): its body is gone and it no longer counts at the exit. */
export function seatVacated(state: HurtomState, seat: number): HurtomState {
  if (state.seats[seat] === undefined) return state;
  return { ...state, seats: state.seats.map((s, i) => (i === seat ? VACANT_SEAT : s)) };
}

/**
 * Seat `seat` taken on `level` (the state's, `RangeError` otherwise). Before the level's first tick
 * its body stands on the seat's own spawn point and the camera centres on the bodies again, so
 * players seated one by one at the start (the kit's `addPlayer`) start together (design.md → Demo
 * level). Later it appears at the respawn point on the next tick that point is free, without
 * counting a respawn. A seat already seated is left alone. Throws for a seat outside 0 to
 * `MAX_SEATS - 1`.
 */
export function seatTaken(level: Level, state: HurtomState, seat: number): HurtomState {
  if (level.id !== state.levelId) throw new RangeError(`seatTaken: level ${level.id}, state of level ${state.levelId}`);
  if (!Number.isInteger(seat) || seat < 0 || seat >= MAX_SEATS) throw new RangeError(`seatTaken: seat ${seat}`);
  if (state.seats[seat]?.seated === 1) return state;
  // The seat's spawn point while the level has not started yet; `undefined` once it has.
  const spawn = state.tick === state.startTick && state.doneTick === 0 ? level.spawns[seat] : undefined;
  const body =
    spawn === undefined
      ? { ...VACANT_SEAT, seated: 1, fallen: TICK_TUNING.respawnTicks }
      : restingSeat(spawn.x, spawn.y);
  const seats = Array.from({ length: Math.max(state.seats.length, seat + 1) }, (_, i) =>
    i === seat ? body : (state.seats[i] ?? VACANT_SEAT),
  );
  if (spawn === undefined) return { ...state, seats };
  return {
    ...state,
    seats,
    camera: initCamera(
      level,
      seats.filter(inPlay).map((s) => s.x),
    ),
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

/** Whether every seated body is in play and wholly inside the exit zone; false with nobody seated. */
function allAtExit(level: Level, seats: readonly SeatState[]): boolean {
  const seated = seats.filter((s) => s.seated === 1);
  const exit = level.exit;
  return (
    seated.length > 0 &&
    seated.every(
      (s) =>
        inPlay(s) &&
        s.x >= exit.x &&
        s.y >= exit.y &&
        add(s.x, BODY_SIZE) <= add(exit.x, exit.w) &&
        add(s.y, BODY_SIZE) <= add(exit.y, exit.h),
    )
  );
}

const count = (n: number): number => Math.min(n + 1, MAX_COUNT);

/** One seat during a tick: its index, state at the start, input and state so far. */
interface Tick {
  readonly i: number;
  readonly before: SeatState;
  readonly input: number;
  after: SeatState;
}

/**
 * One tick on `level`, which must be the state's level (`RangeError` otherwise). `inputs[seat]` is that
 * seat's held input bits; a missing entry is no input. A completed level only counts the tick.
 *
 * The bodies in play move at once (`stepBodies`), against the gates' solid parts as they stand at the
 * start of the tick; a body whose top passes the level's bottom falls out. Bodies that had waited
 * `respawnTicks` respawn on `respawnPoint` (the camera's at the start of the tick) while it is free,
 * in the order the comment at the top gives. Then the plates, buttons and gates take their tick
 * against the bodies in play, the camera follows them, and the level is complete if every seated
 * body stands in the exit zone.
 */
export function step(level: Level, state: HurtomState, inputs: readonly number[]): HurtomState {
  if (level.id !== state.levelId) throw new RangeError(`step: level ${level.id}, state of level ${state.levelId}`);
  if (state.doneTick !== 0) return { ...state, tick: state.tick + 1 };
  const bottom = fx(level.rows * TILE_PX);
  const seats: Tick[] = state.seats.map((before, i) => ({
    i,
    before,
    input: (inputs[i] ?? 0) & INPUT_MASK,
    after: before,
  }));
  const playing = seats.filter((t) => inPlay(t.before));
  const moved = new Map(
    stepBodies(
      level,
      TICK_TUNING,
      playing.map((t) => t.before),
      playing.map((t) => t.input),
      viewSpan(state.camera),
      gateBoxes(level, state.objects, TICK_TUNING.gateTicks),
    ).map((body, k) => [playing[k], body]),
  );
  for (const t of seats) {
    const body = moved.get(t);
    if (body !== undefined) {
      t.after = body.y >= bottom ? { ...body, fallen: 1, respawns: count(body.respawns) } : body;
    } else if (t.before.seated === 1) {
      // A fallen body holds still out of play, recording its input; its wait counts on.
      t.after = { ...t.before, input: t.input, fallen: count(t.before.fallen) };
    }
  }

  // Respawn: those that had waited long enough, longest first, then lowest, then leftmost.
  const point = respawnPoint(level, state.camera);
  const spot = bodyBox(point);
  const ready = seats
    .filter((t) => t.before.seated === 1 && t.before.fallen >= TICK_TUNING.respawnTicks)
    .toSorted(
      (a, b) => b.before.fallen - a.before.fallen || b.before.y - a.before.y || a.before.x - b.before.x || a.i - b.i,
    );
  for (const t of ready) {
    if (seats.some((o) => inPlay(o.after) && overlaps(bodyBox(o.after), spot))) continue;
    t.after = { ...restingSeat(point.x, point.y, t.input), respawns: t.before.respawns };
  }

  const after = seats.filter((t) => inPlay(t.after));
  const out = seats.map((t) => t.after);
  return {
    tick: state.tick + 1,
    levelId: state.levelId,
    camera: stepCamera(
      level,
      state.camera,
      after.map((t) => t.after.x),
      TICK_TUNING.cameraSpeed,
    ),
    seats: out,
    objects: stepObjects(
      level,
      TICK_TUNING.gateTicks,
      state.objects,
      after.map((t) => t.before),
      after.map((t) => t.after),
    ),
    startTick: state.startTick,
    doneTick: allAtExit(level, out) ? state.tick + 1 : 0,
  };
}

/** Whether the room may migrate now (ADR-0017 → Safe points): between levels, once the level is complete. */
export const isSafePoint = (state: HurtomState): boolean => state.doneTick !== 0;

/** One seated player's part in a completed level. */
export interface PlayerResult {
  readonly seat: number;
  readonly respawns: number;
}

/** A completed level, for the round's results (`roundEnded`). */
export interface LevelResult {
  readonly levelId: string;
  /** The level's time in ticks of `TICK_HZ`, from its start to the tick it was completed on. */
  readonly ticks: number;
  /** The seated players, in seat order. */
  readonly players: readonly PlayerResult[];
}

/**
 * The result of the state's level once it is complete; `null` while it is played. It lists the
 * seated bodies in play: on the completing tick every seated player, and later never a seat taken
 * after it (seated, but with no body until a restart). Read it on the completing tick: a seat
 * vacated afterwards drops out of it.
 */
export function levelResult(state: HurtomState): LevelResult | null {
  if (state.doneTick === 0) return null;
  return {
    levelId: state.levelId,
    ticks: state.doneTick - state.startTick,
    players: state.seats.flatMap((s, seat) => (inPlay(s) ? [{ seat, respawns: s.respawns }] : [])),
  };
}

/** The level after `levelId` in `sequence`; `undefined` after the last (the game ends) or for an id not in it. */
export function nextLevel(sequence: readonly string[], levelId: string): string | undefined {
  const at = sequence.indexOf(levelId);
  return at < 0 ? undefined : sequence[at + 1];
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
    h = mix(h, seat.seated);
    h = mix(h, seat.fallen);
    h = mix(h, seat.respawns);
  }
  h = mix(h, state.objects.length);
  for (const value of state.objects) h = mix(h, value);
  h = mix(h, state.startTick);
  h = mix(h, state.doneTick);
  return h >>> 0;
}
