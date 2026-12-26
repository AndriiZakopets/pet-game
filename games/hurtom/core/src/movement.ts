/**
 * The bodies' tick (#66, #67): running, jumping, falling, the jump assists and stacking, against the
 * level's solid tiles and each other, held inside the shared camera's view. Pure.
 *
 * Per tick, in order:
 * 1. **Ground:** a body is grounded when a 1/65,536 px move down is stopped by a tile, or when it
 *    stands on another body (its feet exactly on that body's head, sharing some width): it is then
 *    that body's rider, and that body its carrier.
 * 2. **Timers** (state, so every screen agrees): pressing `jump` fills the jump buffer, standing on
 *    the ground fills coyote time; each counts down a tick at a time otherwise.
 * 3. **Jump:** a buffered press (this tick's included) jumps while grounded or in coyote time, and
 *    empties both timers. Nobody lifts anybody: a body with a rider on its head, or with a body
 *    falling toward its head from up to `fallBlock` above, does not jump, and its jump buffer
 *    empties (the press is ignored, not kept). Releasing `jump` while rising faster than the jump cut
 *    slows the rise to it, so a tap jumps lower than a hold (variable jump height). A buffered press released before landing still jumps, but the cut applies at
 *    once: a hop of about 9 px (to re-tune in #284).
 * 4. **Run:** the horizontal speed approaches the top speed in the held direction at the
 *    acceleration, or zero at the friction; the air rates are lower than the ground ones.
 * 5. **Gravity** up to the terminal speed. A rider that did not jump falls with its carrier's speed
 *    (never rising with it), so a tower falls together. The body moves by the mean of the speeds
 *    before and after gravity, which is exact for a constant acceleration, so the jump apex barely
 *    depends on the tick rate (a test compares 128 and 256 Hz).
 * 6. **Move** along x (held between the camera's bounds), then y, against tiles and the other bodies
 *    (`contact.ts`); a rider is also carried by its carrier's sideways move. A rising body stops under
 *    a body above. A sideways move stopped by a tile whose top is at most `corner` above the feet
 *    steps up onto it; a rising head stopped by a tile it overlaps by at most `corner` slides around
 *    the corner and keeps rising. Neither assist moves into another body or applies when a body
 *    stopped the move. A body stopped on an axis loses its speed on that axis.
 */
import { moveBody, solidAt } from "./collide.ts";
import { type Contact, moveAmong, overlaps, overlapsX, standsOn } from "./contact.ts";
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
  /**
   * The seat's part in the level (`sim.ts`, #73), which this file carries over unchanged: whether a
   * player holds the seat (1) or it is vacant (0); ticks since the body fell out of the level (0
   * while it plays); how many times it fell out this level.
   */
  readonly seated: number;
  readonly fallen: number;
  readonly respawns: number;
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

/** A seated player's body at rest at `x`, `y` with empty timers, in play, no respawns yet. */
export const restingSeat = (x: Fx, y: Fx, input = 0): SeatState => ({
  input,
  x,
  y,
  vx: ZERO,
  vy: ZERO,
  coyote: 0,
  buffer: 0,
  seated: 1,
  fallen: 0,
  respawns: 0,
});

/** `v` moved toward `target` by at most `rate`. */
const approach = (v: Fx, target: Fx, rate: Fx): Fx =>
  v < target ? min(add(v, rate), target) : max(sub(v, rate), target);

/**
 * Step-up: after a sideways move by `dx` from `box` was stopped by a tile at `stopped`, the body
 * climbs onto that tile if its top is at most `corner` above the feet, then moves on. `undefined`
 * when it does not apply, or when the climb would push into another body (a rider on the head
 * included: a carrier never lifts its rider). The climb needs no check for a tile ceiling: it lines
 * the body's top up 24 px above a tile edge, and while the climb is under `BODY_PX - TILE_PX` (8 px,
 * which `tickTuning` enforces) the body already covered every tile row it covers after the climb.
 */
function stepUp(level: Level, others: readonly Box[], box: Box, stopped: Box, dx: Fx, corner: Fx): Contact | undefined {
  const col = dx > 0 ? (stopped.x + stopped.w) >> TILE_SHIFT : (stopped.x >> TILE_SHIFT) - 1;
  // The topmost solid tile beside the body in that column; there is one, since it stopped the move.
  let top = box.y >> TILE_SHIFT;
  while (!solidAt(level, col, top)) top++;
  const climb = box.y + box.h - top * TILE_RAW;
  if (climb > corner) return undefined;
  const climbed = { ...box, y: fromRaw(top * TILE_RAW - box.h) };
  if (others.some((o) => overlaps(climbed, o))) return undefined;
  return moveAmong(level, others, climbed, dx, ZERO);
}

/**
 * Corner correction: a rising head stopped at `stopped` by the tile row above slides sideways by at
 * most `corner` (staying inside `view` and off other bodies) to clear the tiles it clips, then rises
 * on by `rest` (negative). `undefined` when no such slide clears it. The slide needs no check against
 * tiles: it lines one side of the body up with a tile edge, and while the shift is under `BODY_PX -
 * TILE_PX` (8 px, which `tickTuning` enforces) a body that needs it covers three tile columns, so
 * after the slide it covers only columns it already covered.
 */
function slideAround(
  level: Level,
  others: readonly Box[],
  stopped: Box,
  rest: Fx,
  corner: Fx,
  view: Span,
): Contact | undefined {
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
  const slid = { ...stopped, x: add(stopped.x, shift) };
  if (slid.x < view.lo || slid.x > view.hi || others.some((o) => overlaps(slid, o))) return undefined;
  return moveAmong(level, others, slid, ZERO, rest);
}

/** One body during a tick: its state, input, box at the start and what it means to do. */
interface Body {
  readonly seat: SeatState;
  readonly input: number;
  readonly box: Box;
  /** Whether the body holds still this tick (`stepBodies`' `held`). */
  readonly held: boolean;
}

/** What a body means to do this tick, decided from the start-of-tick positions (steps 1–5 above). */
interface Intent {
  /** The leftmost of the bodies it stands on when it stays on them (it did not jump); `undefined` otherwise. */
  readonly carrier: Body | undefined;
  /** Its own horizontal speed and its vertical speed after gravity. */
  readonly vx: Fx;
  readonly vy: Fx;
  /** Its vertical move this tick. */
  readonly dy: Fx;
  readonly coyote: number;
  readonly buffer: number;
}

/** A body's intent (steps 1–5) given every body at the start of the tick and the obstacles. */
function intend(level: Level, t: TickTuning, body: Body, bodies: readonly Body[], obstacles: readonly Box[]): Intent {
  const { seat, input, box } = body;
  const others = bodies.filter((o) => o !== body);
  // The bodies it stands on, left to right.
  const carriers = others.filter((o) => standsOn(box, o.box)).toSorted((a, b) => a.box.x - b.box.x);
  const grounded =
    carriers.length > 0 || moveBody(level, box, ZERO, STEP_DOWN).hitY || obstacles.some((o) => standsOn(box, o));
  // No lifting: someone on its head, or falling toward it from up to `fallBlock` above.
  const loaded = others.some(
    (o) =>
      overlapsX(o.box, box) &&
      o.box.y + o.box.h <= box.y &&
      (o.box.y + o.box.h === box.y || (o.seat.vy > 0 && box.y - (o.box.y + o.box.h) <= t.fallBlock)),
  );
  const holdsJump = holds(input, INPUT.jump);
  const pressed = holdsJump && !holds(seat.input, INPUT.jump);
  const jumped = (pressed || seat.buffer > 0) && (grounded || seat.coyote > 0) && !loaded;
  // A loaded body's press is ignored, not kept for later: no jump the moment the rider leaves.
  const buffer = jumped || loaded ? 0 : pressed ? t.bufferTicks : Math.max(0, seat.buffer - 1);
  const coyote = jumped ? 0 : grounded ? t.coyoteTicks : Math.max(0, seat.coyote - 1);

  const dir = (holds(input, INPUT.right) ? 1 : 0) - (holds(input, INPUT.left) ? 1 : 0);
  const accel = grounded ? t.groundAccel : t.airAccel;
  const friction = grounded ? t.groundFriction : t.airFriction;
  const vx = approach(seat.vx, mulInt(t.runSpeed, dir), dir === 0 ? friction : accel);

  // A rider that stays on falls with the slowest of its carriers (and never rises with one).
  const attached = !jumped && carriers.length > 0;
  const carried = carriers.reduce((v, o) => min(v, o.seat.vy), t.maxFallSpeed);
  let vy0 = jumped ? neg(t.jumpSpeed) : attached ? max(carried, ZERO) : seat.vy;
  if (!holdsJump && vy0 < neg(t.jumpCutSpeed)) vy0 = neg(t.jumpCutSpeed);
  const vy = min(add(vy0, t.gravity), t.maxFallSpeed);
  return { carrier: attached ? carriers[0] : undefined, vx, vy, dy: divInt(add(vy0, vy), 2), coyote, buffer };
}

/**
 * One tick of every body: `seats[i]` holding `inputs[i]` (missing: none), each left edge kept within
 * `view`. Bodies with `held[i]` hold still (their input is recorded) but still block the others.
 * `obstacles` (the gates' solid parts, #70) block every body as tiles do and hold still; a body
 * standing on one is grounded, but neither assist climbs onto or slides around one.
 *
 * Stacking (#67; design.md → Stacking): each body decides its intent from where every body stands at
 * the start of the tick, then the bodies move one at a time, lowest first (the start y descending,
 * then x ascending), each against the tiles and the other bodies where they stand at that moment.
 * Two bodies cannot tie on that order without overlapping, so the result does not depend on the
 * order of the seats. A carrier moves before its riders: a rider that stays on is carried by the
 * carrier's actual sideways move on top of its own, and falls with it.
 */
export function stepBodies(
  level: Level,
  t: TickTuning,
  seats: readonly SeatState[],
  inputs: readonly number[],
  view: Span,
  held: readonly boolean[] = [],
  obstacles: readonly Box[] = [],
): SeatState[] {
  const bodies: Body[] = seats.map((seat, i) => ({
    seat,
    input: inputs[i] ?? 0,
    box: bodyBox(seat),
    held: held[i] ?? false,
  }));
  const order = bodies.filter((b) => !b.held).toSorted((a, b) => b.box.y - a.box.y || a.box.x - b.box.x);
  const now = new Map<Body, Box>();
  const out = new Map<Body, SeatState>();
  for (const body of order) {
    const { seat, input, box } = body;
    const plan = intend(level, t, body, bodies, obstacles);
    const others = [...bodies.filter((o) => o !== body).map((o) => now.get(o) ?? o.box), ...obstacles];
    const carry =
      plan.carrier === undefined ? ZERO : sub((now.get(plan.carrier) ?? plan.carrier.box).x, plan.carrier.box.x);
    const want = add(plan.vx, carry);
    const dx = sub(min(max(add(seat.x, want), view.lo), view.hi), seat.x);
    let mx = moveAmong(level, others, box, dx, ZERO);
    if (mx.tileX) mx = stepUp(level, others, box, mx.box, dx, t.corner) ?? mx;
    let my = moveAmong(level, others, mx.box, ZERO, plan.dy);
    if (plan.dy < 0 && my.tileY) {
      my = slideAround(level, others, my.box, sub(plan.dy, sub(my.box.y, mx.box.y)), t.corner, view) ?? my;
    }
    now.set(body, my.box);
    out.set(body, {
      ...seat,
      input,
      x: my.box.x,
      y: my.box.y,
      vx: mx.hitX || dx !== want ? ZERO : plan.vx,
      vy: my.hitY ? ZERO : plan.vy,
      coyote: plan.coyote,
      buffer: plan.buffer,
    });
  }
  return bodies.map((b) => out.get(b) ?? { ...b.seat, input: b.input });
}

/** One tick of one body alone: `seat` holding `input`, its left edge kept within `view`. */
export function stepBody(level: Level, t: TickTuning, seat: SeatState, input: number, view: Span): SeatState {
  const [next = seat] = stepBodies(level, t, [seat], [input], view);
  return next;
}
