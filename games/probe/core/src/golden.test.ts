import { describe, expect, it } from "vitest";
import { GOLDEN_REPLAYS, playGoldenReplays } from "./golden.ts";
import { CHECKPOINT_EVERY, playReplay, toGoldenReplay } from "./replay.ts";
import { SIM_VERSION } from "./squares.ts";

describe("golden replays (Node)", () => {
  it.each(playGoldenReplays())("$name hashes as recorded", ({ result, expected }) => {
    expect(result).toEqual(expected);
  });

  it("are recorded for the current simVersion", () => {
    for (const g of GOLDEN_REPLAYS) {
      expect(g.simVersion).toBe(SIM_VERSION);
      expect(g.expected.checkpoints).toHaveLength(Math.floor(g.ticks / CHECKPOINT_EVERY));
    }
  });
});

describe("playReplay", () => {
  it("applies joins, button changes and leaves at their ticks", () => {
    const still = playReplay({ name: "", simVersion: 1, ticks: 512, events: [[1, "join", 0]] });
    const moved = playReplay({
      name: "",
      simVersion: 1,
      ticks: 512,
      events: [
        [1, "join", 0],
        [300, "buttons", 0, 2],
      ],
    });
    const left = playReplay({
      name: "",
      simVersion: 1,
      ticks: 512,
      events: [
        [1, "join", 0],
        [300, "buttons", 0, 2],
        [400, "leave", 0],
      ],
    });
    expect(moved.checkpoints[0]).toBe(still.checkpoints[0]);
    expect(moved.hash).not.toBe(still.hash);
    expect(left.hash).not.toBe(moved.hash);
  });
});

describe("toGoldenReplay", () => {
  const valid = {
    name: "x",
    simVersion: 1,
    ticks: 1,
    events: [[1, "join", 0]],
    expected: { hash: 1, checkpoints: [] },
  };

  it("accepts a fixture", () => {
    expect(toGoldenReplay(valid)).toBe(valid);
  });

  it.each([
    null,
    { ...valid, name: 1 },
    { ...valid, events: [[1, "jump", 0]] },
    { ...valid, events: [[1, "buttons", 0]] },
    { ...valid, events: [["1", "join", 0]] },
    { ...valid, expected: { hash: "1", checkpoints: [] } },
    { ...valid, expected: { hash: 1, checkpoints: ["a"] } },
  ])("rejects %j", (value) => {
    expect(() => toGoldenReplay(value)).toThrow("not a golden replay fixture");
  });
});
