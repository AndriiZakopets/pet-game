/**
 * Every movement and camera constant in one table, in per-second units (#66; ADR-0005: constants per
 * second, the tick rate is part of `simVersion`). `tickTuning` converts the table once to per-tick
 * `Fx` values at a tick rate, so a tick-rate change is a `SIM_VERSION` bump and a re-tune, not a
 * rewrite. Pure.
 *
 * The values start from research 001's prototype, which the owner played: run 180 px/s, gravity
 * 1,800 px/s², jump 540 px/s (an 81 px apex: one player cannot reach a ledge a body higher, two can),
 * terminal fall 720 px/s, and the approved assists (6 px corner correction and step-up, 100 ms jump
 * buffer, 80 ms coyote time). Acceleration, friction, the jump cut and the camera speed are new:
 * decided by the agent (2026-12-12), owner to confirm in play (#66 → Notes). Changing any value
 * changes what replays play to: bump `SIM_VERSION` (README.md → When the simulation changes).
 */
import { type Fx, fx, perTick } from "./fixed.ts";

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
  /** Jump buffer: a press this long before landing jumps on landing. */
  bufferMs: 100,
  /** Coyote time: a jump still works this long after walking off an edge. */
  coyoteMs: 80,
  /** The shared camera's top speed while it follows the players. */
  cameraSpeed: 360,
} as const;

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
  readonly bufferTicks: number;
  readonly coyoteTicks: number;
  readonly cameraSpeed: Fx;
}

/** `ms` milliseconds in whole ticks at `hz`, rounded to the nearest (halves up). */
export const msToTicks = (ms: number, hz: number): number => Math.floor((ms * hz + 500) / 1000);

/** The table converted once to per-tick values at `hz` ticks a second. */
export function tickTuning(hz: number): TickTuning {
  const speed = (v: number): Fx => perTick(fx(v), hz);
  const accel = (a: number): Fx => perTick(perTick(fx(a), hz), hz);
  return {
    hz,
    runSpeed: speed(TUNING.runSpeed),
    groundAccel: accel(TUNING.groundAccel),
    airAccel: accel(TUNING.airAccel),
    groundFriction: accel(TUNING.groundFriction),
    airFriction: accel(TUNING.airFriction),
    gravity: accel(TUNING.gravity),
    maxFallSpeed: speed(TUNING.maxFallSpeed),
    jumpSpeed: speed(TUNING.jumpSpeed),
    jumpCutSpeed: speed(TUNING.jumpCutSpeed),
    corner: fx(TUNING.cornerPx),
    bufferTicks: msToTicks(TUNING.bufferMs, hz),
    coyoteTicks: msToTicks(TUNING.coyoteMs, hz),
    cameraSpeed: speed(TUNING.cameraSpeed),
  };
}
