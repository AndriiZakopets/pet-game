/**
 * Replays (engineering.md → Testing 2, deterministic simulation; ADR-0011 level 3): a recorded
 * input sequence played through `step`, hashing the state after every tick. The same replay must
 * give the same hashes on Node and in every browser engine. Pure.
 */
import type { Level } from "./level.ts";
import { levelById } from "./levels/index.ts";
import { INPUT_MASK, MAX_SEATS, SIM_VERSION, type SkylineState, hashState, initState, step } from "./sim.ts";

/** A replay in memory. */
export interface Replay {
  readonly simVersion: number;
  readonly levelId: string;
  /** How many seats play, 1 to `MAX_SEATS`. */
  readonly seats: number;
  /** `inputs[t - 1][seat]`: the input bits that seat holds during tick `t` (ticks count from 1). */
  readonly inputs: readonly (readonly number[])[];
}

/** From tick `tick` on, `seat` holds `input` (until its next change). */
export type InputChange = readonly [tick: number, seat: number, input: number];

/** A replay as stored in a file: only the ticks where a seat's input changes. Every seat starts with no input. */
export interface ReplayData {
  readonly format: typeof REPLAY_FORMAT;
  readonly simVersion: number;
  readonly levelId: string;
  readonly seats: number;
  readonly ticks: number;
  /** Sorted by tick, then seat; each changes that seat's input. */
  readonly changes: readonly InputChange[];
}

/** The version of the file layout (`ReplayData`), apart from `simVersion`. */
export const REPLAY_FORMAT = 1;
/** One hour at 256 Hz: the longest replay a file may hold, so a bad file cannot ask for unbounded memory. */
export const MAX_TICKS = 256 * 3600;
const MAX_LEVEL_ID = 64;

/** A file that is not a valid replay. */
export class ReplayError extends Error {
  override name = "ReplayError";
}

export function encodeReplay(replay: Replay): ReplayData {
  const changes: InputChange[] = [];
  const held: number[] = Array.from({ length: replay.seats }, () => 0);
  replay.inputs.forEach((inputs, t) => {
    for (let seat = 0; seat < replay.seats; seat++) {
      const input = inputs[seat] ?? 0;
      if (input !== held[seat]) {
        changes.push([t + 1, seat, input]);
        held[seat] = input;
      }
    }
  });
  const { simVersion, levelId, seats } = replay;
  return { format: REPLAY_FORMAT, simVersion, levelId, seats, ticks: replay.inputs.length, changes };
}

const isInt = (value: unknown, lo: number, hi: number): value is number =>
  Number.isInteger(value) && Number(value) >= lo && Number(value) <= hi;

const field = (record: object, key: string): unknown => Reflect.get(record, key);

/** Reads a parsed replay file. Throws `ReplayError` on anything that is not a valid, canonical `ReplayData`. */
export function decodeReplay(value: unknown): Replay {
  if (typeof value !== "object" || value === null) throw new ReplayError("a replay is an object");
  const [format, simVersion, levelId, seats, ticks, changes] = [
    "format",
    "simVersion",
    "levelId",
    "seats",
    "ticks",
    "changes",
  ].map((key) => field(value, key));
  if (format !== REPLAY_FORMAT) throw new ReplayError(`unknown replay format ${String(format)}`);
  if (!isInt(simVersion, 1, Number.MAX_SAFE_INTEGER)) throw new ReplayError("bad simVersion");
  if (typeof levelId !== "string" || levelId.length === 0 || levelId.length > MAX_LEVEL_ID) {
    throw new ReplayError("bad levelId");
  }
  if (!isInt(seats, 1, MAX_SEATS)) throw new ReplayError("bad seats");
  if (!isInt(ticks, 0, MAX_TICKS)) throw new ReplayError("bad ticks");
  if (!Array.isArray(changes)) throw new ReplayError("changes is a list");

  const held: number[] = Array.from({ length: seats }, () => 0);
  const valid: InputChange[] = [];
  /** `tick × MAX_SEATS + seat` of the previous change: each change's must be larger. */
  let lastKey = 0;
  for (const change of changes as unknown[]) {
    if (!Array.isArray(change) || change.length !== 3) throw new ReplayError("a change is [tick, seat, input]");
    const [tick, seat, input] = change as unknown[];
    if (!isInt(tick, 1, ticks) || !isInt(seat, 0, seats - 1) || !isInt(input, 0, INPUT_MASK)) {
      throw new ReplayError(`change out of range: ${JSON.stringify(change)}`);
    }
    const key = tick * MAX_SEATS + seat;
    if (key <= lastKey) {
      throw new ReplayError(`changes out of order at ${JSON.stringify(change)}`);
    }
    if (input === held[seat]) throw new ReplayError(`change repeats the held input: ${JSON.stringify(change)}`);
    held[seat] = input;
    lastKey = key;
    valid.push([tick, seat, input]);
  }
  return { simVersion, levelId, seats, inputs: fill(valid, seats, ticks) };
}

/** `inputs[t - 1]` for every tick from the (already validated) changes. */
function fill(changes: readonly InputChange[], seats: number, ticks: number): number[][] {
  const held: number[] = Array.from({ length: seats }, () => 0);
  const inputs: number[][] = [];
  let next = 0;
  for (let tick = 1; tick <= ticks; tick++) {
    for (let change = changes[next]; change !== undefined && change[0] === tick; change = changes[++next]) {
      held[change[1]] = change[2];
    }
    inputs.push([...held]);
  }
  return inputs;
}

/**
 * The replay's level and the state it starts from. Throws `ReplayError` if it was recorded for
 * another `simVersion`, for a level this build does not know or for more seats than the level has.
 */
export function replayStart(replay: Replay): { readonly level: Level; readonly state: SkylineState } {
  if (replay.simVersion !== SIM_VERSION) {
    throw new ReplayError(`replay recorded for simVersion ${replay.simVersion}, the simulation is ${SIM_VERSION}`);
  }
  const level = levelById(replay.levelId);
  if (level === undefined) throw new ReplayError(`unknown level ${JSON.stringify(replay.levelId)}`);
  if (replay.seats > level.spawns.length)
    throw new ReplayError(`${replay.seats} seats, the level has ${level.spawns.length}`);
  return { level, state: initState(level, replay.seats) };
}

/**
 * Plays a replay from the start of its level and returns the state hash after every tick
 * (`hashes[t - 1]` after tick `t`). Throws `ReplayError` as `replayStart` does.
 */
export function runReplay(replay: Replay): number[] {
  const start = replayStart(replay);
  let state = start.state;
  return replay.inputs.map((inputs) => {
    state = step(start.level, state, inputs);
    return hashState(state);
  });
}
