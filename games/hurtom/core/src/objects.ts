/**
 * Plates, buttons and gates (#70; design.md → Button and gate): their tick and their cues. Pure.
 *
 * State: `HurtomState.objects[i]` belongs to `level.objects[i]`. A plate or button holds `ON` (1)
 * or `OFF` (0); a gate holds how far open it is in ticks, from 0 (closed) to `gateTicks` (open).
 *
 * Per tick, after the bodies have moved (`sim.ts` → `step`), in order:
 * 1. **Plate:** on while any body overlaps it, off otherwise.
 * 2. **Button:** toggles when a seat whose body overlaps it presses `interact` (holds it on this tick
 *    and did not on the tick before); however many seats press on one tick, it toggles once.
 * 3. **Gate:** one tick toward open while any plate or button that links it is on (the values of
 *    steps 1 and 2), one tick toward closed otherwise. Its top edge stays put and its bottom edge
 *    moves: up to open, down to close (`gateBox`); fully open, nothing of it is left, so a body
 *    standing on it falls then. A closing step that would overlap a body is not
 *    taken: the gate stops and waits until the body has left, so it never pushes a body anywhere.
 *
 * Every rule reads all bodies at once and no seat's index, so the result does not depend on the
 * order of the seats. Crates (#68) press plates once they are bodies too.
 */
import { floor, fx } from "./fixed.ts";
import { overlaps } from "./contact.ts";
import { INPUT, holds } from "./input.ts";
import type { Gate, Level } from "./level.ts";
import { type SeatState, bodyBox } from "./movement.ts";
import type { Box } from "./world.ts";

export const OFF = 0;
export const ON = 1;

/** Whether any of the boxes `by` overlaps `box`. */
const touched = (box: Box, by: readonly Box[]): boolean => by.some((b) => overlaps(b, box));

/** Whether any plate or button that links `gate` is on in `state`. */
const wanted = (state: readonly number[], gate: Gate): boolean => gate.sources.some((s) => state[s] === ON);

/** Every object at the level's start: plates and buttons off, gates closed. */
export const initObjects = (level: Level): number[] => level.objects.map(() => OFF);

/**
 * The solid part of `gate` when it is `opening` ticks of `travel` open: its top `h - ⌊h × opening /
 * travel⌋` whole pixels; `undefined` when it is fully open.
 */
export function gateBox(gate: Gate, opening: number, travel: number): Box | undefined {
  const h = floor(gate.box.h);
  const solid = h - Math.floor((h * opening) / travel);
  return solid > 0 ? { ...gate.box, h: fx(solid) } : undefined;
}

/** The solid parts of the level's gates in `objects`' state: what bodies collide with. */
export function gateBoxes(level: Level, objects: readonly number[], travel: number): Box[] {
  const boxes: Box[] = [];
  level.objects.forEach((o, i) => {
    if (o.kind !== "gate") return;
    const box = gateBox(o, objects[i] ?? OFF, travel);
    if (box !== undefined) boxes.push(box);
  });
  return boxes;
}

/**
 * One tick of every object (steps 1 to 3 above): `before` are the seats at the start of the tick
 * (their `input` is the tick before's), `after` the seats once the bodies have moved.
 */
export function stepObjects(
  level: Level,
  travel: number,
  objects: readonly number[],
  before: readonly SeatState[],
  after: readonly SeatState[],
): number[] {
  const bodies = after.map(bodyBox);
  const pressing = after
    .filter((s, i) => holds(s.input, INPUT.interact) && !holds(before[i]?.input ?? 0, INPUT.interact))
    .map(bodyBox);
  // Steps 1 and 2: every plate and button; gates keep their value for now.
  const sources = level.objects.map((o, i) => {
    const was = objects[i] ?? OFF;
    if (o.kind === "plate") return { o, now: touched(o.box, bodies) ? ON : OFF };
    if (o.kind === "button") return { o, now: touched(o.box, pressing) ? (was === ON ? OFF : ON) : was };
    return { o, now: was };
  });
  return sources.map(({ o, now }) => {
    if (o.kind !== "gate") return now;
    if (o.sources.some((s) => sources[s]?.now === ON)) return Math.min(now + 1, travel);
    if (now === 0) return 0;
    const closer = gateBox(o, now - 1, travel);
    return closer !== undefined && touched(closer, bodies) ? now : now - 1;
  });
}

/** A cue for the renderer and audio (#75, #77): what happened to object `id` on a tick. */
export interface Cue {
  /**
   * `on` / `off`: a plate or button turned on / off. `opening` / `closing`: a gate started toward
   * open / closed (whether one of its sources is on changed). `open` / `closed`: a gate got there.
   */
  readonly kind: "on" | "off" | "opening" | "closing" | "open" | "closed";
  readonly id: string;
}

/**
 * The cues of the tick from `before` to `after` (two consecutive states' `objects` on `level`), in
 * level order. Derived from the states alone, so a client computes them from the snapshots it has.
 */
export function objectCues(level: Level, before: readonly number[], after: readonly number[], travel: number): Cue[] {
  const cues: Cue[] = [];
  level.objects.forEach((o, i) => {
    const was = before[i] ?? OFF;
    const now = after[i] ?? OFF;
    if (o.kind !== "gate") {
      if (was !== now) cues.push({ kind: now === ON ? "on" : "off", id: o.id });
      return;
    }
    const want = wanted(after, o);
    if (want !== wanted(before, o)) cues.push({ kind: want ? "opening" : "closing", id: o.id });
    if (now === travel && was !== travel) cues.push({ kind: "open", id: o.id });
    if (now === 0 && was !== 0) cues.push({ kind: "closed", id: o.id });
  });
  return cues;
}
