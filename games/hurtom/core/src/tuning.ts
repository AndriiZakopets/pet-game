/**
 * Every movement and camera constant in one table, in per-second units (#66; ADR-0005: constants per
 * second, the tick rate is part of `simVersion`). `tickTuning` converts the table once to per-tick
 * `Fx` values at a tick rate, so a tick-rate change is a `SIM_VERSION` bump and a re-tune, not a
 * rewrite. Pure.
 *
 * The values start from research 001's prototype, which the owner played: run 180 px/s, gravity
 * 1,800 px/s², jump 540 px/s, terminal fall 720 px/s, and the approved assists (6 px corner
 * correction and step-up, 100 ms jump buffer, 80 ms coyote time). Reach: one jump lands on a ledge up
 * to 87 px above the feet (the 81 px apex plus the 6 px step-up), and up to 111 px from a carrier's
 * head, so a ledge that needs a carrier sits 88 to 111 px above the floor (design.md → Demo level).
 * The no-lifting distance (48 px, `FALL_BLOCK` in research 001) is the prototype's too. Acceleration,
 * friction, the jump cut, the camera speed and the gate's travel (#70) are new: decided by the agent (2026-12-12), owner to confirm in play (#66 → Notes). Changing any value
 * changes what replays play to: bump `SIM_VERSION` (README.md → When the simulation changes).
 *
 * Limit: `cornerPx` stays under `BODY_PX - TILE_PX` (8 px); `tickTuning` refuses more. Corner
 * correction and step-up move the body onto a tile edge without a collision check, which is safe only
 * while the corner is that short (`movement.ts` → `stepUp`, `slideAround`).
 */
import { type Fx, fx, perTick } from "./fixed.ts";
import { BODY_PX, TILE_PX } from "./world.ts";

/** The constants in per-second units: speeds in px/s, accelerations in px/s², lengths in px, times in ms. */
export const TUNING = {
  /** Top running speed. */
  runSpeed: 180,
  /** Speeding up toward the top speed while `left` or `right` is held, on the ground and in the air. */
  groundAccel: 2400,
  airAccel: 1500,
  /** Slowing down to a stop with neither held (or both). */
  groundFriction: 3000,
  airFriction: 600,
  gravity: 1800,
  /** Terminal fall speed. */
  maxFallSpeed: 720,
  /** Upward speed at the start of a jump. */
  jumpSpeed: 540,
  /** Variable jump height: releasing `jump` while rising faster than this cuts the rising speed to it. */
  jumpCutSpeed: 180,
  /** Corner correction (a rising head) and step-up (feet moving sideways): the most the body slides or climbs. */
  cornerPx: 6,
  /** No lifting: no jump while a body falls toward the head from this close (research 001 → Stacks and jump rules). */
  fallBlockPx: 48,
  /** Jump buffer: a press this long before landing jumps on landing. */
  bufferMs: 100,
  /** Coyote time: a jump still works this long after walking off an edge. */
  coyoteMs: 80,
  /** The shared camera's top speed while it follows the players. */
  cameraSpeed: 360,
  /** A gate's travel from closed to open, or back (design.md → Button and gate: a short time, tuned). */
  gateMs: 500,
  /** How long a body that fell out waits before it respawns (design.md → Falling out: about 1 s). */
  respawnMs: 1000,
} as const;

/** A table with `TUNING`'s fields: per-second units. */
export type Tuning = { readonly [K in keyof typeof TUNING]: number };

/** `TUNING` per tick: speeds in px per tick, accelerations in px per tick², times in whole ticks. */
export interface TickTuning {
  readonly hz: number;
  readonly runSpeed: Fx;
  readonly groundAccel: Fx;
  readonly airAccel: Fx;
  readonly groundFriction: Fx;
  readonly airFriction: Fx;
  readonly gravity: Fx;
  readonly maxFallSpeed: Fx;
  readonly jumpSpeed: Fx;
  readonly jumpCutSpeed: Fx;
  readonly corner: Fx;
  readonly fallBlock: Fx;
  readonly bufferTicks: number;
  readonly coyoteTicks: number;
  readonly cameraSpeed: Fx;
  /** A gate's travel in ticks, at least 1. */
  readonly gateTicks: number;
  /** The respawn wait in ticks, at least 1. */
  readonly respawnTicks: number;
}

/** `ms` milliseconds in whole ticks at `hz`, rounded to the nearest (halves up). */
export const msToTicks = (ms: number, hz: number): number => Math.floor((ms * hz + 500) / 1000);

/**
 * The table (`TUNING` unless given) converted once to per-tick values at `hz` ticks a second. Throws a
 * `RangeError` when `cornerPx` is `BODY_PX - TILE_PX` or more (see Limit above).
 */
export function tickTuning(hz: number, table: Tuning = TUNING): TickTuning {
  if (table.cornerPx >= BODY_PX - TILE_PX) {
    throw new RangeError(`tickTuning: cornerPx ${table.cornerPx} must be under ${BODY_PX - TILE_PX}`);
  }
  const speed = (v: number): Fx => perTick(fx(v), hz);
  const accel = (a: number): Fx => perTick(perTick(fx(a), hz), hz);
  return {
    hz,
    runSpeed: speed(table.runSpeed),
    groundAccel: accel(table.groundAccel),
    airAccel: accel(table.airAccel),
    groundFriction: accel(table.groundFriction),
    airFriction: accel(table.airFriction),
    gravity: accel(table.gravity),
    maxFallSpeed: speed(table.maxFallSpeed),
    jumpSpeed: speed(table.jumpSpeed),
    jumpCutSpeed: speed(table.jumpCutSpeed),
    corner: fx(table.cornerPx),
    fallBlock: fx(table.fallBlockPx),
    bufferTicks: msToTicks(table.bufferMs, hz),
    coyoteTicks: msToTicks(table.coyoteMs, hz),
    cameraSpeed: speed(table.cameraSpeed),
    gateTicks: Math.max(1, msToTicks(table.gateMs, hz)),
    respawnTicks: Math.max(1, msToTicks(table.respawnMs, hz)),
  };
}
