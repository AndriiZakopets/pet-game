// The Node half of the golden replay harness: plays every file in `replays/` and compares it with
// the hashes it was recorded with. The browser half is `e2e/replays.spec.ts`.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CHECKPOINT_EVERY,
  type GoldenData,
  decodeGolden,
  playGolden,
  playGoldenFiles,
  recordGolden,
  replayHashes,
} from "./golden.ts";
import { levelById } from "./levels/index.ts";
import { type Replay, ReplayError } from "./replay.ts";
import { INPUT, SIM_VERSION, TICK_HZ, hashState, initState } from "./sim.ts";

const dir = new URL("../replays/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
const parsed: unknown[] = files.map((file) => JSON.parse(readFileSync(new URL(file, dir), "utf8")));
const goldens = parsed.map(decodeGolden);

describe("golden replays in replays/ (Node)", () => {
  it("there are some, one of them 100 s long (ADR-0006 → Consequences: 25,600 ticks)", () => {
    expect(goldens.length).toBeGreaterThanOrEqual(2);
    expect(goldens.some((g) => g.replay.inputs.length >= 100 * TICK_HZ)).toBe(true);
  });

  it("are recorded for the current simVersion", () => {
    expect(goldens.map((g) => [g.name, g.replay.simVersion])).toEqual(goldens.map((g) => [g.name, SIM_VERSION]));
  });

  // The same entry point the browsers run (e2e/replays.spec.ts).
  it.each(playGoldenFiles(parsed))("$name plays to its recorded hashes", ({ mismatch }) => {
    expect(mismatch).toBeNull();
  });
});

const replay: Replay = {
  simVersion: SIM_VERSION,
  levelId: "test-room",
  seats: 1,
  inputs: Array.from({ length: 600 }, (_, t) => [t < 300 ? INPUT.right : INPUT.left]),
};
const roundTrip = (data: GoldenData) => decodeGolden(JSON.parse(JSON.stringify(data)));

describe("recordGolden and playGolden", () => {
  it("records a file that plays back without a mismatch", () => {
    const data = recordGolden("walk", replay);
    expect(data.name).toBe("walk");
    expect(data.expected.checkpoints).toHaveLength(Math.floor(600 / CHECKPOINT_EVERY));
    const result = playGolden(roundTrip(data));
    expect(result).toEqual({ name: "walk", expected: data.expected, actual: data.expected, mismatch: null });
  });

  it("fails and names the replay when a checkpoint differs", () => {
    const data = recordGolden("walk", replay);
    const tampered = {
      ...data,
      expected: { ...data.expected, checkpoints: [1, ...data.expected.checkpoints.slice(1)] },
    };
    expect(playGolden(roundTrip(tampered)).mismatch).toBe("walk: hash differs at tick 256");
  });

  it("fails and names the replay when the final hash differs", () => {
    const data = recordGolden("walk", replay);
    const tampered = { ...data, expected: { ...data.expected, hash: (data.expected.hash + 1) >>> 0 } };
    expect(playGolden(roundTrip(tampered)).mismatch).toBe(
      `walk: final hash ${data.expected.hash}, recorded ${tampered.expected.hash}`,
    );
  });

  it("fails and names the replay when the checkpoint count differs", () => {
    const data = recordGolden("walk", replay);
    const tampered = { ...data, expected: { ...data.expected, checkpoints: [] } };
    expect(playGolden(roundTrip(tampered)).mismatch).toBe("walk: 2 checkpoints, 0 recorded");
  });

  it("accepts hashes from 0 to 2^32 - 1", () => {
    for (const hash of [0, 0xffffffff]) {
      expect(
        decodeGolden({ ...recordGolden("walk", replay), expected: { hash, checkpoints: [hash] } }).expected,
      ).toEqual({
        hash,
        checkpoints: [hash],
      });
    }
  });

  it("hashes the initial state for an empty replay", () => {
    expect(replayHashes({ ...replay, inputs: [] })).toEqual({
      hash: hashState(initState(levelById("test-room")!, 1)),
      checkpoints: [],
    });
  });
});

describe("decodeGolden", () => {
  const valid = recordGolden("walk", replay);

  it.each([
    ["null", null, "a golden replay has a name and expected hashes"],
    ["a string", "walk", "a golden replay has a name and expected hashes"],
    ["no name", { ...valid, name: undefined }, "bad golden replay name"],
    ["an empty name", { ...valid, name: "" }, "bad golden replay name"],
    ["no expected hashes", { name: "walk" }, "a golden replay has a name and expected hashes"],
    ["expected null", { ...valid, expected: null }, "walk: bad expected hashes"],
    ["expected a number", { ...valid, expected: 5 }, "walk: bad expected hashes"],
    ["no final hash", { ...valid, expected: { checkpoints: [] } }, "walk: bad expected hashes"],
    ["no checkpoints", { ...valid, expected: { hash: 1 } }, "walk: bad expected hashes"],
    ["a negative hash", { ...valid, expected: { hash: -1, checkpoints: [] } }, "walk: bad expected hashes"],
    ["a hash over 32 bits", { ...valid, expected: { hash: 2 ** 32, checkpoints: [] } }, "walk: bad expected hashes"],
    ["a string hash", { ...valid, expected: { hash: "1", checkpoints: [] } }, "walk: bad expected hashes"],
    ["checkpoints not a list", { ...valid, expected: { hash: 1, checkpoints: 1 } }, "walk: bad expected hashes"],
    ["a bad checkpoint", { ...valid, expected: { hash: 1, checkpoints: [1.5] } }, "walk: bad expected hashes"],
    ["a bad replay", { ...valid, seats: 0 }, "bad seats"],
  ])("rejects %s", (_, value, message) => {
    expect(() => decodeGolden(value)).toThrow(new ReplayError(message));
  });
});
