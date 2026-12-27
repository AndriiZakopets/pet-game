// Hurtom's view, pure: which keys press which inputs, what a frame shows (the scene) between two
// ticks, and the game's own strings (i18n.md rule 8: the `hurtom` namespace). The scene is plain
// data in pixels, so the renderer (`draw.ts` now, the PixiJS one of #75 later) only draws it, and
// the canvas's `data-*` mirrors are read from it.
import type { GameClientTexts, RoundResult } from "@pet-game/game-contract";
import {
  BODY_PX,
  type Box,
  type HurtomState,
  INPUT,
  type Level,
  TICK_HZ,
  TICK_TUNING,
  TILE,
  TILE_PX,
  VIEW_HEIGHT_PX,
  VIEW_WIDTH_PX,
  gateBox,
  inPlay,
  levelResult,
  toNumber,
} from "@pet-game/hurtom-core";
// The catalogs live with the manifest (its `i18n`); the client bundles them for its own strings.
import en from "@pet-game/hurtom-manifest/messages/en.json" with { type: "json" };
import uk from "@pet-game/hurtom-manifest/messages/uk.json" with { type: "json" };

/**
 * `KeyboardEvent.code`, so the keys sit in the same place on every layout (Ukrainian too). Remapping and
 * the gamepad are #76's; these are the four inputs the game has, and Esc, which opens the shell's menu,
 * is none of them.
 */
const KEYS: Readonly<Record<string, number>> = {
  ArrowLeft: INPUT.left,
  KeyA: INPUT.left,
  ArrowRight: INPUT.right,
  KeyD: INPUT.right,
  ArrowUp: INPUT.jump,
  KeyW: INPUT.jump,
  Space: INPUT.jump,
  ArrowDown: INPUT.interact,
  KeyE: INPUT.interact,
};

/** The fields of a `KeyboardEvent` that decide whether the game takes the key. */
export interface KeyPress {
  readonly code: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

/**
 * The input a key presses, or 0 for any other key. A key with Alt, Ctrl or Meta held stays the
 * browser's (Alt+← goes back, Ctrl+D bookmarks): the game never traps it (accessibility.md rule 1).
 */
export function inputOf(key: KeyPress): number {
  if (key.altKey || key.ctrlKey || key.metaKey) return 0;
  return KEYS[key.code] ?? 0;
}

/** The drawn view in pixels: the level's view, 32 × 18 tiles of 16 px. */
export const VIEW = { width: VIEW_WIDTH_PX, height: VIEW_HEIGHT_PX } as const;

/** A rectangle in world pixels (x right, y down), top-left corner. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SceneBody extends Rect {
  readonly seat: number;
}

/** A point in world pixels. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A gate: where it stands closed and its solid part now. */
export interface SceneGate {
  /** The gate's whole box, drawn as a frame so an open gate still shows where it stands. */
  readonly frame: Rect;
  /** The part that is solid now, or null while the gate is fully open. */
  readonly solid: Rect | null;
}

/**
 * The line from a plate or button to a gate it opens, so a player sees what each one works: from
 * the plate's edge nearest the gate, level with the plate, to the gate's near edge, or to under the
 * gate and up to it when the gate hangs above the plate's height. `on` while the plate is on.
 */
export interface SceneLink {
  readonly points: readonly Point[];
  readonly on: boolean;
}

/** What one frame shows, in world pixels; `cameraX` is the view's left edge. */
export interface Scene {
  readonly cameraX: number;
  /** Solid tiles, merged into runs along each row. */
  readonly solids: readonly Rect[];
  readonly exit: Rect;
  /**
   * Plates and buttons; one that is on is drawn pressed, half its height and resting on its bottom
   * edge, so its state shows by shape as well as colour (accessibility.md rule 3).
   */
  readonly plates: readonly (Rect & { readonly on: boolean })[];
  readonly buttons: readonly (Rect & { readonly on: boolean })[];
  readonly gates: readonly SceneGate[];
  /** One line from each plate and button to each gate it opens. */
  readonly links: readonly SceneLink[];
  /** The bodies in play (core README → Rendering: a fallen or waiting body is not drawn). */
  readonly bodies: readonly SceneBody[];
}

const rect = (box: Box): Rect => ({ x: toNumber(box.x), y: toNumber(box.y), w: toNumber(box.w), h: toNumber(box.h) });

/** The level's solid tiles as runs along each row, so a renderer draws a few rectangles, not every tile. */
export function solidRuns(level: Level): Rect[] {
  const known = RUNS.get(level);
  if (known !== undefined) return known;
  const runs = tileRuns(level);
  RUNS.set(level, runs);
  return runs;
}

/** Each level's runs, computed once: levels are compiled once and never change. */
const RUNS = new WeakMap<Level, Rect[]>();

function tileRuns(level: Level): Rect[] {
  const runs: Rect[] = [];
  for (let row = 0; row < level.rows; row++) {
    let start = -1;
    for (let col = 0; col <= level.cols; col++) {
      const solid = col < level.cols && level.tiles[row * level.cols + col] === TILE.solid;
      if (solid && start < 0) start = col;
      if (!solid && start >= 0) {
        runs.push({ x: start * TILE_PX, y: row * TILE_PX, w: (col - start) * TILE_PX, h: TILE_PX });
        start = -1;
      }
    }
  }
  return runs;
}

/** A plate or button: its box while off; pressed, the lower half of it, while on. */
function pressable(box: Box, value: number): Rect & { readonly on: boolean } {
  const r = rect(box);
  if (value !== 1) return { ...r, on: false };
  const h = r.h / 2;
  return { x: r.x, y: r.y + r.h - h, w: r.w, h, on: true };
}

/** The line from a plate's box to a gate's box (see `SceneLink`). */
function linkPoints(from: Rect, gate: Rect): Point[] {
  const y = from.y + from.h / 2;
  const right = gate.x >= from.x + from.w; // the gate stands right of the plate
  const start = { x: right ? from.x + from.w : from.x, y };
  if (y >= gate.y && y <= gate.y + gate.h) return [start, { x: right ? gate.x : gate.x + gate.w, y }];
  const middle = gate.x + gate.w / 2;
  return [start, { x: middle, y }, { x: middle, y: y < gate.y ? gate.y : gate.y + gate.h }];
}

const lerp = (from: number, to: number, alpha: number): number => from + (to - from) * alpha;

/**
 * The scene `alpha` of the way from `previous` to `current` (ADR-0005: interpolate between ticks).
 * A body that was not in play in `previous` (it just came in or respawned) is drawn where it is.
 */
export function sceneOf(level: Level, previous: HurtomState, current: HurtomState, alpha: number): Scene {
  const objects = level.objects.map((object, i) => ({ object, value: current.objects[i] ?? 0 }));
  return {
    cameraX: lerp(toNumber(previous.camera.x), toNumber(current.camera.x), alpha),
    solids: solidRuns(level),
    exit: rect(level.exit),
    plates: objects.flatMap(({ object, value }) => (object.kind === "plate" ? [pressable(object.box, value)] : [])),
    buttons: objects.flatMap(({ object, value }) => (object.kind === "button" ? [pressable(object.box, value)] : [])),
    gates: objects.flatMap(({ object, value }) => {
      if (object.kind !== "gate") return [];
      const box = gateBox(object, value, TICK_TUNING.gateTicks);
      return [{ frame: rect(object.box), solid: box === undefined ? null : rect(box) }];
    }),
    links: objects.flatMap(({ object, value }) => {
      if (object.kind === "gate") return [];
      const from = rect(object.box);
      return objects.flatMap(({ object: gate }) =>
        gate.kind === "gate" && object.links.includes(gate.id)
          ? [{ points: linkPoints(from, rect(gate.box)), on: value === 1 }]
          : [],
      );
    }),
    bodies: current.seats.flatMap((seat, i) => {
      if (!inPlay(seat)) return [];
      const before = previous.seats[i];
      const from = before !== undefined && inPlay(before) ? before : seat;
      return [
        {
          seat: i,
          x: lerp(toNumber(from.x), toNumber(seat.x), alpha),
          y: lerp(toNumber(from.y), toNumber(seat.y), alpha),
          w: BODY_PX,
          h: BODY_PX,
        },
      ];
    }),
  };
}

const CATALOGS: Readonly<Record<string, typeof uk>> = { uk, en };

/** The game's strings in `locale`, or in Ukrainian, the primary locale. */
export function texts(locale: string): GameClientTexts {
  const m = CATALOGS[locale] ?? uk;
  return { label: m["hurtom.game.label"], help: m["hurtom.game.help"], resultValue: m["hurtom.results.value"] };
}

/**
 * The level's result as the shell shows it (#301): the core's `levelResult` with its time in
 * milliseconds and each player's respawns as the number the results name; `null` while the level
 * is played. Read it from an authoritative snapshot, never from the predicted state.
 */
export function roundResultOf(state: HurtomState): RoundResult | null {
  const result = levelResult(state);
  if (result === null) return null;
  return {
    timeMs: Math.round((result.ticks * 1_000) / TICK_HZ),
    players: result.players.map((p) => ({ seat: p.seat, value: p.respawns })),
  };
}

/** One colour per seat; the seat number is drawn too, so colour is never the only cue. */
export const SEAT_COLOURS = ["#c2410c", "#1d4ed8", "#15803d", "#7e22ce", "#b91c1c", "#0e7490", "#a16207", "#be185d"];

/** The colour of the body in `seat`: what the shell's player list shows beside the nickname (#262). */
export function seatColour(seat: number): string | null {
  return SEAT_COLOURS[seat] ?? null;
}

/** The widest a nickname above a body may be, in pixels: four bodies. */
export const LABEL_MAX_WIDTH = 96;

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * The nickname to draw above a body: the whole name when it fits `maxWidth`, otherwise the
 * longest start of it (whole graphemes, a trailing space dropped) plus "…" that fits, or "…"
 * alone. `measure` is the canvas's text width. The result is drawn as text, never as markup.
 */
export function fitLabel(name: string, maxWidth: number, measure: (text: string) => number): string {
  if (measure(name) <= maxWidth) return name;
  const graphemes = Array.from(GRAPHEMES.segment(name), (s) => s.segment);
  for (let count = graphemes.length - 1; count > 0; count--) {
    const label = `${graphemes.slice(0, count).join("").trimEnd()}…`;
    if (measure(label) <= maxWidth) return label;
  }
  return "…";
}

/** A nickname as drawn: the fitted text and its width in pixels. */
export interface FittedLabel {
  readonly text: string;
  readonly width: number;
}

/**
 * `fitLabel` with each nickname's result kept, so a frame measures only a name it has not seen
 * (the fit runs up to ~24 `measureText` calls). `measure` must not change while the fitter lives:
 * make a new one for another font.
 */
export function labelFitter(maxWidth: number, measure: (text: string) => number): (name: string) => FittedLabel {
  const known = new Map<string, FittedLabel>();
  return (name) => {
    const seen = known.get(name);
    if (seen !== undefined) return seen;
    const text = fitLabel(name, maxWidth, measure);
    const fitted = { text, width: measure(text) };
    known.set(name, fitted);
    return fitted;
  };
}

/** The most device pixels the canvas holds: 2560 × 1440, so a 4K screen stays fast. */
export const BACKING_MAX_PIXELS = 2560 * 1440;

/**
 * The canvas's backing store for a shown size in CSS pixels at a device pixel ratio: one pixel per
 * device pixel, so text and edges are drawn at the display's resolution, bounded by
 * `BACKING_MAX_PIXELS` at the shown aspect ratio. A ratio that is not a positive number counts as
 * 1, and the store is at least 1 × 1 (a hidden canvas).
 */
export function backingSize(cssWidth: number, cssHeight: number, dpr: number): { width: number; height: number } {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const area = cssWidth * cssHeight * ratio * ratio;
  const scale = area > BACKING_MAX_PIXELS ? ratio * Math.sqrt(BACKING_MAX_PIXELS / area) : ratio;
  return {
    width: Math.max(1, Math.round(cssWidth * scale)),
    height: Math.max(1, Math.round(cssHeight * scale)),
  };
}

/** A nickname's height in pixels: the next line up when two would touch. */
export const LABEL_LINE = 12;
/** The gap between a nickname's baseline and the top of its body. */
export const LABEL_GAP = 4;
/** The least horizontal space between two nicknames on one line. */
const LABEL_SPACE = 4;

export interface LabelBox {
  readonly seat: number;
  /** The body's horizontal centre and top, in view pixels. */
  readonly centerX: number;
  readonly top: number;
  /** The fitted nickname's width, in pixels. */
  readonly width: number;
}

export interface PlacedLabel {
  readonly seat: number;
  /** The nickname's horizontal centre and baseline, in view pixels. */
  readonly x: number;
  readonly y: number;
}

/**
 * Where each nickname goes: centred over its body, kept inside the view, on the lowest line above
 * the body where it touches no nickname placed before it, so two players side by side never draw
 * their names over each other (as the probe's squares do).
 */
export function placeLabels(boxes: readonly LabelBox[], viewWidth: number): PlacedLabel[] {
  const placed: { readonly label: PlacedLabel; readonly left: number; readonly right: number }[] = [];
  for (const box of boxes.toSorted((a, b) => a.centerX - b.centerX || a.seat - b.seat)) {
    const half = box.width / 2;
    const x = Math.min(Math.max(box.centerX, half), Math.max(viewWidth - half, half));
    const left = x - half;
    const right = x + half;
    let y = box.top - LABEL_GAP;
    while (
      placed.some(
        (p) => Math.abs(p.label.y - y) < LABEL_LINE && left < p.right + LABEL_SPACE && p.left < right + LABEL_SPACE,
      )
    )
      y -= LABEL_LINE;
    placed.push({ label: { seat: box.seat, x, y }, left, right });
  }
  return placed.map((p) => p.label).toSorted((a, b) => a.seat - b.seat);
}
