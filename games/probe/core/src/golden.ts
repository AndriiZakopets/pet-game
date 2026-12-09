/**
 * The checked-in golden replays (`fixtures/replay-*.json`, written by `fixtures/generate.ts`).
 * Node (`golden.test.ts`) and the three browsers (`apps/web/e2e/replay.spec.ts`) play them and
 * compare with the recorded hashes.
 */
import replay1 from "../fixtures/replay-1.json" with { type: "json" };
import replay2 from "../fixtures/replay-2.json" with { type: "json" };
import { type GoldenReplay, type ReplayResult, playReplay, toGoldenReplay } from "./replay.ts";

export const GOLDEN_REPLAYS: readonly GoldenReplay[] = [toGoldenReplay(replay1), toGoldenReplay(replay2)];

export interface PlayedReplay {
  readonly name: string;
  readonly result: ReplayResult;
  readonly expected: ReplayResult;
}

/** Plays every golden replay in this engine. */
export function playGoldenReplays(): PlayedReplay[] {
  return GOLDEN_REPLAYS.map((g) => ({ name: g.name, result: playReplay(g), expected: g.expected }));
}
