// The probe squares' view, pure: which keys press which buttons, where each square is drawn
// between two ticks, and the game's own strings (i18n.md rule 8: the `probe-realtime` namespace).
import type { GameClientTexts } from "@pet-game/game-contract";
import { BUTTON, RULES, SUB, type SquaresState } from "@pet-game/probe-core";
// The catalogs live with the manifest (its `i18n`); the client bundles them for its own strings.
import en from "@pet-game/probe-manifest/messages/probe-realtime/en.json" with { type: "json" };
import uk from "@pet-game/probe-manifest/messages/probe-realtime/uk.json" with { type: "json" };

/** `KeyboardEvent.code`, so the keys sit in the same place on every layout (Ukrainian too). */
const KEYS: Readonly<Record<string, number>> = {
  ArrowLeft: BUTTON.left,
  KeyA: BUTTON.left,
  ArrowRight: BUTTON.right,
  KeyD: BUTTON.right,
  ArrowUp: BUTTON.jump,
  KeyW: BUTTON.jump,
  Space: BUTTON.jump,
};

/** The fields of a `KeyboardEvent` that decide whether the game takes the key. */
export interface KeyPress {
  readonly code: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

/**
 * The button a key presses, or 0 for any other key. A key with Alt, Ctrl or Meta held stays the
 * browser's (Alt+← goes back, Ctrl+D bookmarks): the game never traps it (accessibility.md rule 1).
 */
export function buttonOf(key: KeyPress): number {
  if (key.altKey || key.ctrlKey || key.metaKey) return 0;
  return KEYS[key.code] ?? 0;
}

/** The drawn room in pixels: the simulation's width, the floor and a strip of ground below it. */
export const FIELD = { width: RULES.width / SUB, height: RULES.floorY / SUB + 40, floorY: RULES.floorY / SUB } as const;

export interface DrawnSquare {
  readonly seat: number;
  /** Top-left corner in pixels, interpolated. */
  readonly x: number;
  readonly y: number;
  /** What it stands on: a seat, `FLOOR` (-1) or `AIR` (-2), as in the current tick. */
  readonly ground: number;
}

/** The squares `alpha` of the way from `previous` to `current`; a square new in `current` is not interpolated. */
export function drawnSquares(previous: SquaresState, current: SquaresState, alpha: number): DrawnSquare[] {
  const before = new Map(previous.squares.map((s) => [s.seat, s]));
  return current.squares.map((s) => {
    const from = before.get(s.seat) ?? s;
    return {
      seat: s.seat,
      x: (from.x + (s.x - from.x) * alpha) / SUB,
      y: (from.y + (s.y - from.y) * alpha) / SUB,
      ground: s.ground,
    };
  });
}

const CATALOGS: Readonly<Record<string, typeof uk>> = { uk, en };

/** The game's strings in `locale`, or in Ukrainian, the primary locale. */
export function texts(locale: string): GameClientTexts {
  const m = CATALOGS[locale] ?? uk;
  return { label: m["probe-realtime.game.label"], help: m["probe-realtime.game.help"] };
}

/** One colour per seat; the seat number is drawn too, so colour is never the only cue. */
export const SEAT_COLOURS = ["#c2410c", "#1d4ed8", "#15803d", "#7e22ce", "#b91c1c", "#0e7490", "#a16207", "#be185d"];
