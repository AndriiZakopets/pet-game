/**
 * Bodies against solid tiles (#65): exact, fixed-point and without tunnelling. Pure.
 *
 * A move sweeps one axis at a time, x first, then y. Along each axis it visits every tile column
 * (or row) the body's leading edge enters, in order, and stops the body flush against the first
 * solid one, so no speed can carry a body through a tile. The level's sides and top are walls; its
 * bottom is open, so a body can fall out (design.md → Falling out). Positions stay exact: a body
 * stopped by a tile ends on the tile's edge, a multiple of `TILE_RAW`.
 *
 * Raw arithmetic: tile indices and edges are computed on the `Fx` raw integers, which stay far
 * below 2^31 for levels up to `MAX_COLS`; results go back through `fromRaw`, which checks the range.
 */
import { type Fx, fromRaw, fx, neg } from "./fixed.ts";
import { type Level, TILE } from "./level.ts";
import { type Box, TILE_RAW, TILE_SHIFT, VIEW_WIDTH_PX } from "./world.ts";

/** The longest move `moveBody` takes on each axis: one view width, far above any speed the game reaches. */
export const MAX_MOVE: Fx = fx(VIEW_WIDTH_PX);

const tooLong = (d: Fx): boolean => d > MAX_MOVE || d < neg(MAX_MOVE);

/** Whether the tile at `col`, `row` blocks a body. Outside the level the sides and top block; below it nothing does. */
export function solidAt(level: Level, col: number, row: number): boolean {
  if (col < 0 || col >= level.cols || row < 0) return true;
  if (row >= level.rows) return false;
  return level.tiles[row * level.cols + col] === TILE.solid;
}

/** The first and last tile index a span `[start, start + size)` covers. */
const span = (start: number, size: number): readonly [number, number] => [
  start >> TILE_SHIFT,
  (start + size - 1) >> TILE_SHIFT,
];

/** Whether any part of the box covers a solid tile (or a wall outside the level). */
export function overlapsSolid(level: Level, box: Box): boolean {
  const [c0, c1] = span(box.x, box.w);
  const [r0, r1] = span(box.y, box.h);
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) if (solidAt(level, col, row)) return true;
  }
  return false;
}

export interface Moved {
  readonly box: Box;
  /** A tile stopped the move along x / along y. */
  readonly hitX: boolean;
  readonly hitY: boolean;
}

/**
 * Where the leading edge of a span stops when it moves by `delta` on one axis. `lineSolid(i)` says
 * whether tile line `i` (a column for x, a row for y) blocks across the other axis's span; `limit`
 * is the last line worth visiting when moving forward (lines past the level's bottom never block).
 */
function sweep(
  start: number,
  size: number,
  delta: number,
  lineSolid: (i: number) => boolean,
  limit: number,
): { readonly at: number; readonly hit: boolean } {
  if (delta > 0) {
    const from = ((start + size - 1) >> TILE_SHIFT) + 1;
    const to = Math.min((start + size + delta - 1) >> TILE_SHIFT, limit);
    for (let i = from; i <= to; i++) if (lineSolid(i)) return { at: i * TILE_RAW - size, hit: true };
  } else if (delta < 0) {
    // Lines before the level's top or left side are walls, so this loop ends by line −1.
    const from = (start >> TILE_SHIFT) - 1;
    const to = (start + delta) >> TILE_SHIFT;
    for (let i = from; i >= to; i--) if (lineSolid(i)) return { at: (i + 1) * TILE_RAW, hit: true };
  }
  return { at: start + delta, hit: false };
}

/**
 * Moves a box by `dx`, `dy` against the level's solid tiles: along x first, then y, each stopped
 * flush against the first solid tile in its way. A box that does not overlap a solid tile before
 * the move does not overlap one after it.
 *
 * Precondition: |dx| and |dy| are at most `MAX_MOVE` (one view a tick), so the raw edge
 * arithmetic stays far from 32-bit overflow; a larger move throws a `RangeError`.
 */
export function moveBody(level: Level, box: Box, dx: Fx, dy: Fx): Moved {
  if (tooLong(dx) || tooLong(dy)) {
    throw new RangeError(`moveBody: move ${dx}, ${dy} (raw) is longer than one view`);
  }
  const [r0, r1] = span(box.y, box.h);
  const columnSolid = (col: number): boolean => {
    for (let row = r0; row <= r1; row++) if (solidAt(level, col, row)) return true;
    return false;
  };
  // Every column past the right side is a wall, so the first one bounds the forward sweep.
  const x = sweep(box.x, box.w, dx, columnSolid, level.cols);

  const [c0, c1] = span(x.at, box.w);
  const rowSolid = (row: number): boolean => {
    for (let col = c0; col <= c1; col++) if (solidAt(level, col, row)) return true;
    return false;
  };
  const y = sweep(box.y, box.h, dy, rowSolid, level.rows - 1);

  return { box: { ...box, x: fromRaw(x.at), y: fromRaw(y.at) }, hitX: x.hit, hitY: y.hit };
}
