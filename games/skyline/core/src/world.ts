/**
 * The world's fixed dimensions, in pixels of the simulation (design.md → Rules). Pure constants.
 *
 * Owner decision (2026-12-12, #65; design.md → Owner decisions): a 16 px tile, a 24 px body (the player of
 * research 001's prototype) and a 32 × 18 tile view (512 × 288 px, 16:9). Changing any of them
 * changes what replays play to: bump `SIM_VERSION` (README.md → When the simulation changes).
 */
import { type Fx, fx } from "./fixed.ts";

/** Seats a level can have (design.md → Players and input). */
export const MAX_SEATS = 8;

/** A tile's side. A power of two, so a position's tile is a shift (`TILE_SHIFT`). */
export const TILE_PX = 16;
/** `Fx` raw value >> `TILE_SHIFT` is the tile index: 16 fraction bits plus log2(TILE_PX). */
export const TILE_SHIFT = 20;
/** One tile in `Fx` raw units. */
export const TILE_RAW = TILE_PX * 65536;

/** The shared camera's view in tiles; a level is exactly as high as the view (design.md → Camera). */
export const VIEW_COLS = 32;
export const VIEW_ROWS = 18;
export const VIEW_WIDTH_PX = VIEW_COLS * TILE_PX;
export const VIEW_HEIGHT_PX = VIEW_ROWS * TILE_PX;

/** The widest level in tiles: 16,384 px keeps every position far inside the `Fx` range. */
export const MAX_COLS = 1024;

/** Every player's body is a square of this side (design.md → Players and input: same size). */
export const BODY_PX = 24;
export const BODY_SIZE: Fx = fx(BODY_PX);

/** An axis-aligned box in world coordinates (y grows down); `x`, `y` is the top-left corner. */
export interface Box {
  readonly x: Fx;
  readonly y: Fx;
  readonly w: Fx;
  readonly h: Fx;
}

/** A point in world coordinates. */
export interface Point {
  readonly x: Fx;
  readonly y: Fx;
}
