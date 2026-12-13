/**
 * Bodies against solid tiles and against each other (#67): a move sweeps x, then y, and stops flush
 * against the nearer of a solid tile (`moveBody`) and another body, so no two bodies ever overlap.
 * Pure.
 *
 * Other bodies are boxes that hold still during the move; the caller moves bodies one at a time
 * (`movement.ts` → `stepBodies`), each against the others where they stand at that moment, so after
 * every move no body overlaps another. Arithmetic is on the `Fx` raw integers, as in `collide.ts`.
 */
import { moveBody } from "./collide.ts";
import { type Fx, fromRaw, fx } from "./fixed.ts";
import type { Level } from "./level.ts";
import type { Box } from "./world.ts";

const ZERO = fx(0);

/** Whether two boxes share some width / some height / some area (touching edges do not count). */
export const overlapsX = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w;
export const overlapsY = (a: Box, b: Box): boolean => a.y < b.y + b.h && b.y < a.y + a.h;
export const overlaps = (a: Box, b: Box): boolean => overlapsX(a, b) && overlapsY(a, b);

/** Whether `rider` stands on `carrier`: its feet exactly on the carrier's head, sharing some width. */
export const standsOn = (rider: Box, carrier: Box): boolean =>
  rider.y + rider.h === carrier.y && overlapsX(rider, carrier);

export interface Contact {
  readonly box: Box;
  /** A tile or a body stopped the move along x / along y. */
  readonly hitX: boolean;
  readonly hitY: boolean;
  /** A tile stopped the move and no body stopped it as soon: the jump assists apply only then. */
  readonly tileX: boolean;
  readonly tileY: boolean;
}

/**
 * Where a body whose span on the axis starts at `start` (size `size`) stops when it moves by `delta`
 * and was free to reach `free`, given the other bodies' spans on that axis (`others`, those that
 * share the cross axis): `undefined` when no body stops it before `free`.
 */
function clip(
  start: number,
  size: number,
  delta: number,
  free: number,
  others: readonly (readonly [number, number])[],
): number | undefined {
  let at: number | undefined;
  for (const [o, osize] of others) {
    if (delta > 0 && o >= start + size && o - size < start + delta && o - size <= (at ?? free)) at = o - size;
    if (delta < 0 && o + osize <= start && o + osize > start + delta && o + osize >= (at ?? free)) at = o + osize;
  }
  return at;
}

/**
 * Moves `box` by `dx`, then `dy`, against the level's solid tiles and the boxes `others` (which must
 * not overlap it), each axis stopped flush against the first thing in its way. A box that overlaps
 * neither a solid tile nor another box before the move overlaps neither after it. The moves follow
 * `moveBody`'s limit (`MAX_MOVE`).
 */
export function moveAmong(level: Level, others: readonly Box[], box: Box, dx: Fx, dy: Fx): Contact {
  const tileX = moveBody(level, box, dx, ZERO);
  const atX = clip(
    box.x,
    box.w,
    dx,
    tileX.box.x,
    others.filter((o) => overlapsY(box, o)).map((o) => [o.x, o.w] as const),
  );
  const movedX: Box = atX === undefined ? tileX.box : { ...box, x: fromRaw(atX) };

  const tileY = moveBody(level, movedX, ZERO, dy);
  const atY = clip(
    movedX.y,
    movedX.h,
    dy,
    tileY.box.y,
    others.filter((o) => overlapsX(movedX, o)).map((o) => [o.y, o.h] as const),
  );
  const moved: Box = atY === undefined ? tileY.box : { ...movedX, y: fromRaw(atY) };

  return {
    box: moved,
    hitX: tileX.hitX || atX !== undefined,
    hitY: tileY.hitY || atY !== undefined,
    tileX: tileX.hitX && atX === undefined,
    tileY: tileY.hitY && atY === undefined,
  };
}
