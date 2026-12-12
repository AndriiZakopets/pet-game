/**
 * Golden replays: a replay file plus the hashes it must play to (`replays/*.json`). Node
 * (`golden.test.ts`) and Chromium, Firefox and WebKit (`e2e/replays.spec.ts`)
 * play every file and compare. Pure.
 */
import { type Replay, type ReplayData, ReplayError, decodeReplay, encodeReplay, runReplay } from "./replay.ts";
import { hashState, initState } from "./sim.ts";

/** One second at 256 Hz: a checkpoint shows roughly where two runs started to differ. */
export const CHECKPOINT_EVERY = 256;

export interface ReplayHashes {
  /** The state hash after the last tick (of the initial state for an empty replay). */
  readonly hash: number;
  /** The state hash after every `CHECKPOINT_EVERY` ticks. */
  readonly checkpoints: readonly number[];
}

/** A golden replay file: the replay, its name and the hashes it was recorded with. */
export interface GoldenData extends ReplayData {
  readonly name: string;
  readonly expected: ReplayHashes;
}

export interface GoldenReplay {
  readonly name: string;
  readonly replay: Replay;
  readonly expected: ReplayHashes;
}

/** Plays a replay and keeps the hashes a golden file records. */
export function replayHashes(replay: Replay): ReplayHashes {
  const hashes = runReplay(replay);
  return {
    hash: hashes.at(-1) ?? hashState(initState(replay.levelId, replay.seats)),
    checkpoints: hashes.filter((_, i) => (i + 1) % CHECKPOINT_EVERY === 0),
  };
}

/** A golden file for a replay, with the hashes it plays to on this engine. */
export function recordGolden(name: string, replay: Replay): GoldenData {
  return { name, ...encodeReplay(replay), expected: replayHashes(replay) };
}

const isUint32 = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffffffff;

/** Reads a parsed golden file. Throws `ReplayError` on anything else. */
export function decodeGolden(value: unknown): GoldenReplay {
  if (typeof value !== "object" || value === null || !("name" in value) || !("expected" in value)) {
    throw new ReplayError("a golden replay has a name and expected hashes");
  }
  const { name, expected } = value;
  if (typeof name !== "string" || name.length === 0) throw new ReplayError("bad golden replay name");
  if (
    typeof expected !== "object" ||
    expected === null ||
    !("hash" in expected) ||
    !("checkpoints" in expected) ||
    !isUint32(expected.hash) ||
    !Array.isArray(expected.checkpoints) ||
    !expected.checkpoints.every(isUint32)
  ) {
    throw new ReplayError(`${name}: bad expected hashes`);
  }
  const replay = decodeReplay(value);
  return { name, replay, expected: { hash: expected.hash, checkpoints: expected.checkpoints } };
}

export interface GoldenResult {
  readonly name: string;
  readonly expected: ReplayHashes;
  readonly actual: ReplayHashes;
  /** Why the actual hashes differ from the expected ones, naming the replay; `null` when they match. */
  readonly mismatch: string | null;
}

/** Plays a golden replay on this engine and compares the hashes. */
export function playGolden(golden: GoldenReplay): GoldenResult {
  const { name, expected } = golden;
  const actual = replayHashes(golden.replay);
  const at = expected.checkpoints.findIndex((hash, i) => actual.checkpoints[i] !== hash);
  let mismatch: string | null = null;
  if (actual.checkpoints.length !== expected.checkpoints.length) {
    mismatch = `${name}: ${actual.checkpoints.length} checkpoints, ${expected.checkpoints.length} recorded`;
  } else if (at !== -1) {
    mismatch = `${name}: hash differs at tick ${(at + 1) * CHECKPOINT_EVERY}`;
  } else if (actual.hash !== expected.hash) {
    mismatch = `${name}: final hash ${actual.hash}, recorded ${expected.hash}`;
  }
  return { name, expected, actual, mismatch };
}

/** Reads and plays parsed golden files (the browser test's entry point: it hands the files' JSON in). */
export const playGoldenFiles = (values: readonly unknown[]): GoldenResult[] =>
  values.map((value) => playGolden(decodeGolden(value)));
