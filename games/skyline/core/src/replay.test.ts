import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { MAX_TICKS, REPLAY_FORMAT, type Replay, ReplayError, decodeReplay, encodeReplay, runReplay } from "./replay.ts";
import { INPUT, INPUT_MASK, MAX_SEATS, SIM_VERSION, hashState, initState, step } from "./sim.ts";

/** Random replays: 1–8 seats, up to 3 s, inputs that stay held for a while as a player's do. */
const replayArb: fc.Arbitrary<Replay> = fc
  .record({
    seats: fc.integer({ min: 1, max: MAX_SEATS }),
    ticks: fc.integer({ min: 0, max: 768 }),
    levelId: fc.string({ minLength: 1, maxLength: 64 }),
    seed: fc.array(fc.tuple(fc.nat(767), fc.nat(MAX_SEATS - 1), fc.integer({ min: 0, max: INPUT_MASK }))),
  })
  .map(({ seats, ticks, levelId, seed }) => {
    const held = Array.from({ length: seats }, () => 0);
    const changes = seed.filter(([tick, seat]) => tick < ticks && seat < seats).toSorted((a, b) => a[0] - b[0]);
    const inputs: number[][] = [];
    for (let t = 0, next = 0; t < ticks; t++) {
      for (let c = changes[next]; c !== undefined && c[0] === t; c = changes[++next]) held[c[1]] = c[2];
      inputs.push([...held]);
    }
    return { simVersion: SIM_VERSION, levelId, seats, inputs };
  });

describe("runReplay", () => {
  test.prop([replayArb])("gives the same hash at every tick when a replay runs twice", (replay) => {
    const first = runReplay(replay);
    expect(first).toHaveLength(replay.inputs.length);
    expect(runReplay(replay)).toEqual(first);
    // A replay read back from its file plays the same, too.
    expect(runReplay(decodeReplay(encodeReplay(replay)))).toEqual(first);
  });

  it("hashes the state after each tick's step", () => {
    const replay: Replay = {
      simVersion: SIM_VERSION,
      levelId: "l",
      seats: 2,
      inputs: [
        [INPUT.right, 0],
        [0, 0],
      ],
    };
    const one = step(initState("l", 2), [INPUT.right, 0]);
    expect(runReplay(replay)).toEqual([hashState(one), hashState(step(one, [0, 0]))]);
  });

  it("refuses a replay recorded for another simVersion", () => {
    expect(() => runReplay({ simVersion: SIM_VERSION + 1, levelId: "l", seats: 1, inputs: [] })).toThrow(
      new ReplayError(`replay recorded for simVersion ${SIM_VERSION + 1}, the simulation is ${SIM_VERSION}`),
    );
  });
});

describe("encodeReplay and decodeReplay", () => {
  test.prop([replayArb])("decode(encode(replay)) is the replay", (replay) => {
    expect(decodeReplay(encodeReplay(replay))).toEqual(replay);
  });

  test.prop([replayArb])("encode(decode(file)) is the file (one form per replay)", (replay) => {
    const file = encodeReplay(replay);
    expect(encodeReplay(decodeReplay(JSON.parse(JSON.stringify(file))))).toEqual(file);
  });

  it("stores only the changes of input", () => {
    const replay: Replay = {
      simVersion: SIM_VERSION,
      levelId: "level",
      seats: 2,
      inputs: [
        [0, 0],
        [INPUT.left, 0],
        [INPUT.left, INPUT.jump],
        [0, INPUT.jump],
      ],
    };
    expect(encodeReplay(replay)).toEqual({
      format: REPLAY_FORMAT,
      simVersion: SIM_VERSION,
      levelId: "level",
      seats: 2,
      ticks: 4,
      changes: [
        [2, 0, INPUT.left],
        [3, 1, INPUT.jump],
        [4, 0, 0],
      ],
    });
  });

  it("reads a missing seat in a tick as no input", () => {
    const replay: Replay = { simVersion: SIM_VERSION, levelId: "l", seats: 2, inputs: [[INPUT.left]] };
    expect(encodeReplay(replay).changes).toEqual([[1, 0, INPUT.left]]);
  });

  const valid = { format: REPLAY_FORMAT, simVersion: 1, levelId: "l", seats: 2, ticks: 3, changes: [[2, 1, 3]] };

  it("accepts a levelId of 64 characters and the last seat", () => {
    const id = "x".repeat(64);
    expect(decodeReplay({ ...valid, levelId: id, seats: 8, changes: [[1, 7, 1]] }).levelId).toBe(id);
  });

  it("decodes a valid file", () => {
    expect(decodeReplay(valid)).toEqual({
      simVersion: 1,
      levelId: "l",
      seats: 2,
      inputs: [
        [0, 0],
        [0, 3],
        [0, 3],
      ],
    });
  });

  it.each([
    ["not an object", null, "a replay is an object"],
    ["a string", "replay", "a replay is an object"],
    ["an unknown format", { ...valid, format: 2 }, "unknown replay format 2"],
    ["no format", { ...valid, format: undefined }, "unknown replay format undefined"],
    ["simVersion 0", { ...valid, simVersion: 0 }, "bad simVersion"],
    ["a fractional simVersion", { ...valid, simVersion: 1.5 }, "bad simVersion"],
    ["an empty levelId", { ...valid, levelId: "" }, "bad levelId"],
    ["a long levelId", { ...valid, levelId: "x".repeat(65) }, "bad levelId"],
    ["a numeric levelId", { ...valid, levelId: 1 }, "bad levelId"],
    ["no seats", { ...valid, seats: 0 }, "bad seats"],
    ["nine seats", { ...valid, seats: 9 }, "bad seats"],
    ["negative ticks", { ...valid, ticks: -1 }, "bad ticks"],
    ["too many ticks", { ...valid, ticks: MAX_TICKS + 1 }, "bad ticks"],
    ["changes not a list", { ...valid, changes: {} }, "changes is a list"],
    ["a change of two numbers", { ...valid, changes: [[1, 0]] }, "a change is [tick, seat, input]"],
    ["a change that is not a list", { ...valid, changes: [3] }, "a change is [tick, seat, input]"],
    ["tick 0", { ...valid, changes: [[0, 0, 1]] }, "change out of range: [0,0,1]"],
    ["a tick past the end", { ...valid, changes: [[4, 0, 1]] }, "change out of range: [4,0,1]"],
    ["a seat past the last", { ...valid, changes: [[1, 2, 1]] }, "change out of range: [1,2,1]"],
    ["a negative seat", { ...valid, changes: [[1, -1, 1]] }, "change out of range: [1,-1,1]"],
    ["an input bit outside the set", { ...valid, changes: [[1, 0, 16]] }, "change out of range: [1,0,16]"],
    ["a negative input", { ...valid, changes: [[1, 0, -1]] }, "change out of range: [1,0,-1]"],
    [
      "ticks out of order",
      {
        ...valid,
        changes: [
          [2, 0, 1],
          [1, 1, 1],
        ],
      },
      "changes out of order at [1,1,1]",
    ],
    [
      "seats out of order in a tick",
      {
        ...valid,
        changes: [
          [1, 1, 1],
          [1, 0, 1],
        ],
      },
      "changes out of order at [1,0,1]",
    ],
    [
      "a seat changed twice in a tick",
      {
        ...valid,
        changes: [
          [1, 0, 1],
          [1, 0, 2],
        ],
      },
      "changes out of order at [1,0,2]",
    ],
    ["a change to no input at the start", { ...valid, changes: [[1, 0, 0]] }, "change repeats the held input: [1,0,0]"],
    [
      "a change to the input already held",
      {
        ...valid,
        changes: [
          [1, 0, 5],
          [2, 0, 5],
        ],
      },
      "change repeats the held input: [2,0,5]",
    ],
  ])("rejects %s", (_, value, message) => {
    expect(() => decodeReplay(value)).toThrow(new ReplayError(message));
  });

  it("names its errors ReplayError", () => {
    expect(new ReplayError("x").name).toBe("ReplayError");
  });
});
