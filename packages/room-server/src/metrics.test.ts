import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { type GameMinute, addSamples, metricsLines, percentile } from "./metrics.ts";

const minute = (over: Partial<GameMinute> = {}): GameMinute => ({
  game: "probe-realtime",
  rooms: 0,
  players: 0,
  messages: 0,
  reconnects: 0,
  tickMs: [],
  ...over,
});

describe("percentile", () => {
  it("is null for no values", () => {
    expect(percentile([], 99)).toBeNull();
  });

  it("takes the nearest rank", () => {
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(hundred, 99)).toBe(99);
    expect(percentile(hundred, 100)).toBe(100);
    expect(percentile(hundred, 50)).toBe(50);
    expect(percentile([5, 1, 3], 99)).toBe(5);
    expect(percentile([0.2], 99)).toBe(0.2);
  });

  test.prop([
    fc.array(fc.double({ min: 0, max: 1e6, noNaN: true }), { minLength: 1 }),
    fc.integer({ min: 1, max: 99 }),
  ])("lies within the values and never falls as p grows", (values, p) => {
    const at = percentile(values, p) ?? Number.NaN;
    expect(at).toBeGreaterThanOrEqual(Math.min(...values));
    expect(at).toBeLessThanOrEqual(Math.max(...values));
    expect(percentile(values, p + 1) ?? Number.NaN).toBeGreaterThanOrEqual(at);
  });
});

describe("addSamples", () => {
  it("appends up to the bound and drops the rest", () => {
    const samples = [1];
    addSamples(samples, [2, 3], 4);
    expect(samples).toEqual([1, 2, 3]);
    addSamples(samples, [4, 5, 6], 4);
    expect(samples).toEqual([1, 2, 3, 4]);
    addSamples(samples, [7], 4);
    expect(samples).toEqual([1, 2, 3, 4]);
  });

  test.prop([fc.array(fc.array(fc.double({ noNaN: true }))), fc.integer({ min: 0, max: 50 })])(
    "never holds more than the bound",
    (batches, max) => {
      const samples: number[] = [];
      for (const batch of batches) addSamples(samples, batch, max);
      expect(samples.length).toBeLessThanOrEqual(max);
      expect(samples).toEqual(batches.flat().slice(0, max));
    },
  );
});

describe("metricsLines", () => {
  it("writes nothing for a game with no rooms and no activity", () => {
    expect(metricsLines([minute(), minute({ game: "probe-event" })])).toEqual([]);
  });

  it("writes one line per active game, with the tick p99 only where a loop ran", () => {
    const ticks = Array.from({ length: 1000 }, (_, i) => (i === 999 ? 9 : 0.2));
    expect(
      metricsLines([
        minute({ rooms: 2, players: 7, messages: 1234, reconnects: 1, tickMs: ticks }),
        minute({ game: "probe-event", rooms: 1, players: 2, messages: 5 }),
        minute({ game: "idle" }),
      ]),
    ).toEqual([
      { game: "probe-realtime", rooms: 2, players: 7, messages: 1234, reconnects: 1, tickP99Ms: 0.2 },
      { game: "probe-event", rooms: 1, players: 2, messages: 5, reconnects: 0 },
    ]);
  });

  it("writes a line for a minute of activity in a room that closed since", () => {
    expect(metricsLines([minute({ messages: 3, reconnects: 1 })])).toEqual([
      { game: "probe-realtime", rooms: 0, players: 0, messages: 3, reconnects: 1 },
    ]);
  });

  it("rounds the tick p99 to microseconds and carries no room or player id", () => {
    const [line] = metricsLines([minute({ rooms: 1, tickMs: [0.123_456_7] })]);
    expect(line?.tickP99Ms).toBe(0.123);
    expect(Object.keys(line ?? {}).toSorted()).toEqual(
      ["game", "messages", "players", "reconnects", "rooms", "tickP99Ms"].toSorted(),
    );
  });
});
