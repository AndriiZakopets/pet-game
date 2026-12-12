/**
 * One player body's tick (#66): running, jumping, falling and the jump assists, against the level's
 * solid tiles and held inside the shared camera's view. Pure.
 *
 * Per tick, in order:
 * 1. **Ground:** a body is grounded when a 1/65,536 px move down is stopped by a tile.
 * 2. **Timers** (state, so every screen agrees): pressing `jump` fills the jump buffer, standing on
 *    the ground fills coyote time; each counts down a tick at a time otherwise.
 * 3. **Jump:** a buffered press (this tick's included) jumps while grounded or in coyote time, and
 *    empties both timers. Releasing `jump` while rising faster than the jump cut slows the rise to
 *    it, so a tap jumps lower than a hold (variable jump height). A buffered press released before
 *    landing still jumps, but the cut applies at once: a hop of about 9 px (to re-tune in #284).
 * 4. **Run:** the horizontal speed approaches the top speed in the held direction at the
 *    acceleration, or zero at the friction; the air rates are lower than the ground ones.
 * 5. **Gravity** up to the terminal speed. The body moves by the mean of the speeds before and after
 *    gravity, which is exact for a constant acceleration, so the jump apex barely depends on the tick
 *    rate (a test compares 128 and 256 Hz).
 * 6. **Move** along x (held between the camera's bounds), then y. A sideways move stopped by a tile
 *    whose top is at most `corner` above the feet steps up onto it; a rising head stopped by a tile
 *    it overlaps by at most `corner` slides around the corner and keeps rising. A body stopped on an
 *    axis loses its speed on that axis.
 */
import { type Moved, moveBody, solidAt } from "./collide.ts";
import { type Fx, add, divInt, fromRaw, fx, max, min, mulInt, neg, sub } from "./fixed.ts";
import { INPUT, holds } from "./input.ts";
import type { Level } from "./level.ts";
import type { TickTuning } from "./tuning.ts";
import { BODY_SIZE, type Box, TILE_RAW, TILE_SHIFT } from "./world.ts";

export interface SeatState {
  /** The input held during the last tick. */
  readonly input: number;
  /** The body's top-left corner and velocity (per tick), y down. */
  readonly x: Fx;
  readonly y: Fx;
  readonly vx: Fx;
  readonly vy: Fx;
  /** Coyote time: ticks after this one in which a jump still works without ground. */
  readonly coyote: number;
  /** Jump buffer: ticks after this one in which an earlier `jump` press still jumps. */
  readonly buffer: number;
}

/** The left edge's range a body may take: from `lo` to `hi`, both inclusive (the camera's view). */
export interface Span {
  readonly lo: Fx;
  readonly hi: Fx;
}

const ZERO = fx(0);
const STEP_DOWN = fromRaw(1);

export const bodyBox = (seat: { readonly x: Fx; readonly y: Fx }): Box => ({
  x: seat.x,
  y: seat.y,
  w: BODY_SIZE,
  h: BODY_SIZE,
});

/** A body at rest at `x`, `y` with empty timers. */
export const restingSeat = (x: Fx, y: Fx, input = 0): SeatState => ({
  input,
  x,
  y,
  vx: ZERO,
  vy: ZERO,
  coyote: 0,
  buffer: 0,
});

/** `v` moved toward `target` by at most `rate`. */
const approach = (v: Fx, target: Fx, rate: Fx): Fx =>
  v < target ? min(add(v, rate), target) : max(sub(v, rate), target);

/**
 * Step-up: after a sideways move by `dx` from `box` was stopped at `stopped`, the body climbs onto
 * the blocking tile if its top is at most `corner` above the feet, then moves on. `undefined` when
 * it does not apply. The climb needs no check for a ceiling: it lines the body's top up 24 px above a
 * tile edge, and while the climb is under `BODY_PX - TILE_PX` (8 px, which `tickTuning` enforces) the
 * body already covered every tile row it covers after the climb.
 */
function stepUp(level: Level, box: Box, stopped: Box, dx: Fx, corner: Fx): Moved | undefined {
  const col = dx > 0 ? (stopped.x + stopped.w) >> TILE_SHIFT : (stopped.x >> TILE_SHIFT) - 1;
  // The topmost solid tile beside the body in that column; there is one, since it stopped the move.
  let top = box.y >> TILE_SHIFT;
  while (!solidAt(level, col, top)) top++;
  const climb = box.y + box.h - top * TILE_RAW;
  if (climb > corner) return undefined;
  return moveBody(level, { ...box, y: fromRaw(top * TILE_RAW - box.h) }, dx, ZERO);
}

/**
 * Corner correction: a rising head stopped at `stopped` by the tile row above slides sideways by at
 * most `corner` (staying inside `view`) to clear the tiles it clips, then rises on by `rest`
 * (negative). `undefined` when no such slide clears it. The slide itself needs no collision check: it
 * lines one side of the body up with a tile edge, and while the shift is under `BODY_PX - TILE_PX`
 * (8 px, which `tickTuning` enforces) a body that needs it covers three tile columns, so after the
 * slide it covers only columns it already covered.
 */
function slideAround(level: Level, stopped: Box, rest: Fx, corner: Fx, view: Span): Moved | undefined {
  const row = (stopped.y >> TILE_SHIFT) - 1;
  // The first and last solid tile above the head; there is one, since it stopped the rise.
  let first = stopped.x >> TILE_SHIFT;
  while (!solidAt(level, first, row)) first++;
  let last = (stopped.x + stopped.w - 1) >> TILE_SHIFT;
  while (!solidAt(level, last, row)) last--;
  const right = fromRaw((last + 1) * TILE_RAW - stopped.x);
  const left = fromRaw(first * TILE_RAW - (stopped.x + stopped.w));
  // At most one of them is that short: the head clips tiles on one side only.
  const shift = right <= corner ? right : left >= neg(corner) ? left : undefined;
  if (shift === undefined) return undefined;
  const x = add(stopped.x, shift);
  if (x < view.lo || x > view.hi) return undefined;
  return moveBody(level, { ...stopped, x }, ZERO, rest);
}

/** One tick of one body: `seat` holding `input`, its left edge kept within `view`. */
export function stepBody(level: Level, t: TickTuning, seat: SeatState, input: number, view: Span): SeatState {
  const box = bodyBox(seat);
  const grounded = moveBody(level, box, ZERO, STEP_DOWN).hitY;
  const holdsJump = holds(input, INPUT.jump);
  const pressed = holdsJump && !holds(seat.input, INPUT.jump);
  const jumped = (pressed || seat.buffer > 0) && (grounded || seat.coyote > 0);
  const buffer = jumped ? 0 : pressed ? t.bufferTicks : Math.max(0, seat.buffer - 1);
  const coyote = jumped ? 0 : grounded ? t.coyoteTicks : Math.max(0, seat.coyote - 1);

  const dir = (holds(input, INPUT.right) ? 1 : 0) - (holds(input, INPUT.left) ? 1 : 0);
  const accel = grounded ? t.groundAccel : t.airAccel;
  const friction = grounded ? t.groundFriction : t.airFriction;
  const vx = approach(seat.vx, mulInt(t.runSpeed, dir), dir === 0 ? friction : accel);

  let vy0 = jumped ? neg(t.jumpSpeed) : seat.vy;
  if (!holdsJump && vy0 < neg(t.jumpCutSpeed)) vy0 = neg(t.jumpCutSpeed);
  const vy1 = min(add(vy0, t.gravity), t.maxFallSpeed);
  const dy = divInt(add(vy0, vy1), 2);

  const toX = min(max(add(seat.x, vx), view.lo), view.hi);
  const dx = sub(toX, seat.x);
  let mx = moveBody(level, box, dx, ZERO);
  if (mx.hitX) mx = stepUp(level, box, mx.box, dx, t.corner) ?? mx;
  let my = moveBody(level, mx.box, ZERO, dy);
  if (dy < 0 && my.hitY) my = slideAround(level, my.box, sub(dy, sub(my.box.y, mx.box.y)), t.corner, view) ?? my;

  return {
    input,
    x: my.box.x,
    y: my.box.y,
    vx: mx.hitX || dx !== vx ? ZERO : vx,
    vy: my.hitY ? ZERO : vy1,
    coyote,
    buffer,
  };
}
