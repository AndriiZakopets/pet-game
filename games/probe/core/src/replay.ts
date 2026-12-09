/**
 * Golden replays (engineering.md → Testing 2, deterministic simulation; ADR-0011 level 3): a
 * recorded sequence of joins, leaves and button changes played through `step`. The same replay
 * must give the same hashes in Node and in every browser engine. Pure.
 */
import { EMPTY, type SquaresState, addSquare, hashSquares, removeSquare, step } from "./squares.ts";

/** `[tick, "join" | "leave", seat]` or `[tick, "buttons", seat, bits]`; applied before that tick's step. */
export type ReplayEvent =
  | readonly [tick: number, kind: "join" | "leave", seat: number]
  | readonly [tick: number, kind: "buttons", seat: number, bits: number];

export interface ReplayScript {
  readonly name: string;
  readonly simVersion: number;
  readonly ticks: number;
  /** Sorted by tick. */
  readonly events: readonly ReplayEvent[];
}

export interface ReplayResult {
  /** The state hash after every `CHECKPOINT_EVERY` ticks. */
  readonly checkpoints: readonly number[];
  /** The state hash after the last tick. */
  readonly hash: number;
}

export interface GoldenReplay extends ReplayScript {
  readonly expected: ReplayResult;
}

/** One second at 256 Hz. */
export const CHECKPOINT_EVERY = 256;

export function playReplay(script: ReplayScript): ReplayResult {
  let state: SquaresState = EMPTY;
  const held: number[] = [];
  const checkpoints: number[] = [];
  let next = 0;
  for (let tick = 1; tick <= script.ticks; tick++) {
    for (let event = script.events[next]; event !== undefined && event[0] <= tick; event = script.events[++next]) {
      const [, kind, seat, bits = 0] = event;
      if (kind === "join") state = addSquare(state, seat);
      else if (kind === "leave") {
        state = removeSquare(state, seat);
        held[seat] = 0;
      } else held[seat] = bits;
    }
    state = step(state, held);
    if (tick % CHECKPOINT_EVERY === 0) checkpoints.push(hashSquares(state));
  }
  return { checkpoints, hash: hashSquares(state) };
}

function isEvent(value: unknown): value is ReplayEvent {
  if (!Array.isArray(value) || typeof value[0] !== "number" || typeof value[2] !== "number") return false;
  if (value.length === 3) return value[1] === "join" || value[1] === "leave";
  return value.length === 4 && value[1] === "buttons" && typeof value[3] === "number";
}

function isResult(value: unknown): value is ReplayResult {
  if (typeof value !== "object" || value === null || !("hash" in value) || !("checkpoints" in value)) return false;
  const { hash, checkpoints } = value;
  return typeof hash === "number" && Array.isArray(checkpoints) && checkpoints.every((c) => typeof c === "number");
}

function isGoldenReplay(value: unknown): value is GoldenReplay {
  if (typeof value !== "object" || value === null) return false;
  if (!("name" in value && "simVersion" in value && "ticks" in value && "events" in value && "expected" in value)) {
    return false;
  }
  const { name, simVersion, ticks, events, expected } = value;
  return (
    typeof name === "string" &&
    typeof simVersion === "number" &&
    typeof ticks === "number" &&
    Array.isArray(events) &&
    events.every(isEvent) &&
    isResult(expected)
  );
}

/** Narrows a parsed fixture file; throws on anything else, so a broken fixture fails loudly. */
export function toGoldenReplay(value: unknown): GoldenReplay {
  if (!isGoldenReplay(value)) throw new Error("not a golden replay fixture");
  return value;
}
