/**
 * The shared camera (#66; design.md → Camera): one view, the same on the server and every screen,
 * part of the authoritative state. Pure.
 *
 * The camera moves horizontally only (a level is as high as the view). Each tick it heads for the
 * position that centres the players' mean x, at most `cameraSpeed` a tick, clamped to the level's
 * ends. It never pushes a player: it also stays where every body is still inside the view. So a
 * player at an edge holds the camera there and the other players are held at its opposite bound
 * (`viewSpan`, which the movement step keeps every body in); with players at both edges it holds
 * still, and it never pushes anyone into a solid tile. Decided by the agent (2026-12-12), owner to
 * confirm in play: design.md → Camera.
 */
import { type Fx, add, clamp, divInt, fx, max, min, neg, sub } from "./fixed.ts";
import type { Level } from "./level.ts";
import type { Span } from "./movement.ts";
import { BODY_PX, TILE_PX, VIEW_WIDTH_PX } from "./world.ts";

export interface Camera {
  /** The view's left edge in world coordinates; the view is `VIEW_WIDTH_PX` wide. */
  readonly x: Fx;
}

/** The left edges a body may take inside the camera's view. */
export const viewSpan = (camera: Camera): Span => ({ lo: camera.x, hi: add(camera.x, fx(VIEW_WIDTH_PX - BODY_PX)) });

/** Whether a body with left edge `x` is wholly inside the view. */
export const inView = (camera: Camera, x: Fx): boolean => {
  const span = viewSpan(camera);
  return x >= span.lo && x <= span.hi;
};

/** The camera's left edges that keep every body (left edges `xs`, at least one) in view and the view in the level. */
function allowed(level: Level, xs: readonly Fx[]): Span {
  const right = xs.reduce(max);
  const left = xs.reduce(min);
  const end = fx(level.cols * TILE_PX - VIEW_WIDTH_PX);
  return { lo: max(fx(0), sub(right, fx(VIEW_WIDTH_PX - BODY_PX))), hi: min(end, left) };
}

/** The left edge that centres the mean of the bodies' left edges `xs` (at least one). */
function centred(xs: readonly Fx[]): Fx {
  const left = xs.reduce(min);
  // Offsets from the leftmost body stay within a view, so their sum cannot overflow.
  const offsets = xs.reduce((sum, x) => add(sum, sub(x, left)), fx(0));
  return add(add(left, divInt(offsets, xs.length)), fx((BODY_PX - VIEW_WIDTH_PX) / 2));
}

/** The camera at the start: centred on the bodies, inside the level, every body in view. No bodies: the level's left end. */
export function initCamera(level: Level, xs: readonly Fx[]): Camera {
  if (xs.length === 0) return { x: fx(0) };
  const range = allowed(level, xs);
  return { x: clamp(centred(xs), range.lo, range.hi) };
}

/**
 * One tick of the camera after the bodies moved to left edges `xs`, which must all be inside the
 * camera's view (the movement step keeps them there). No bodies: it holds.
 */
export function stepCamera(level: Level, camera: Camera, xs: readonly Fx[], speed: Fx): Camera {
  if (xs.length === 0) return camera;
  const range = allowed(level, xs);
  const move = clamp(sub(centred(xs), camera.x), neg(speed), speed);
  return { x: clamp(add(camera.x, move), range.lo, range.hi) };
}
