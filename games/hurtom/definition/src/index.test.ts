import { describeGameConformance } from "@pet-game/game-contract/testing";
import {
  type HurtomState,
  INPUT,
  INPUT_MASK,
  SIM_VERSION,
  SNAPSHOT_CODEC_VERSION,
  TICK_HZ,
  encodeKeyframe,
  hashState,
  inPlay,
  levelById,
  levelResult,
} from "@pet-game/hurtom-core";
import { hurtom } from "@pet-game/hurtom-manifest";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  LEVEL_ID,
  SNAPSHOT_EVERY,
  createHurtomGame,
  decodeState,
  hurtomDefinition,
  hurtomDelta,
  hurtomGame as game,
  levelOf,
} from "./index.ts";

/** Seats `0 … seats - 1` taken before the first tick, as the kit does at the start. */
function seated(seats: number, from: HurtomState = game.initialState()): HurtomState {
  let state = from;
  for (let seat = 0; seat < seats; seat++) state = game.addPlayer(state, seat);
  return state;
}

function run(state: HurtomState, ticks: number, inputs: (tick: number) => readonly number[]): HurtomState {
  let out = state;
  for (let t = 0; t < ticks; t++) out = game.step(out, inputs(t));
  return out;
}

describe("hurtomGame", () => {
  it("runs the core at 256 Hz with eight seats, snapshots at 128 Hz through the core's delta codec", () => {
    expect(game.tickHz).toBe(TICK_HZ);
    expect(game.tickHz).toBe(256);
    expect(game.snapshotEvery).toBe(SNAPSHOT_EVERY);
    expect(game.tickHz / SNAPSHOT_EVERY).toBe(128);
    expect(game.simVersion).toBe(SIM_VERSION);
    expect(game.maxPlayers).toBe(8);
    expect(game.inputMask).toBe(INPUT_MASK);
    expect(game.delta).toBe(hurtomDelta);
  });

  it("starts on the level of LEVEL_ID with no seat taken", () => {
    const state = game.initialState();
    expect(state.levelId).toBe(LEVEL_ID);
    expect(state.seats).toEqual([]);
    expect(levelOf(state)).toBe(levelById(LEVEL_ID));
  });

  it("puts players seated before the first tick on their own spawn points", () => {
    const level = levelOf(game.initialState());
    const state = seated(3);
    expect(state.seats.map((s) => [s.x, s.y])).toEqual(level.spawns.slice(0, 3).map((p) => [p.x, p.y]));
    expect(state.seats.every(inPlay)).toBe(true);
  });

  it("keeps a seat's character while the seat is held and removes it when the seat is vacated", () => {
    const state = run(seated(2), 64, () => [INPUT.right, 0]);
    const vacated = game.removePlayer(state, 1);
    expect(vacated.seats[0]).toEqual(state.seats[0]);
    expect(vacated.seats[1]?.seated).toBe(0);
    // Taken again mid-level, it comes in at the respawn point rather than at its spawn point.
    const back = game.addPlayer(vacated, 1);
    expect(back.seats[1]?.seated).toBe(1);
    expect(back.seats[1] !== undefined && inPlay(back.seats[1])).toBe(false);
  });

  it("plays the demo level", () => {
    expect(LEVEL_ID).toBe("demo");
  });

  it("finishes a level when every player is in the exit: a safe point with a result", () => {
    // test-room's exit is a walk to the right; the demo level's solutions are its replays (core).
    const room = createHurtomGame("test-room");
    let state = room.addPlayer(room.addPlayer(room.initialState(), 0), 1);
    expect(room.isSafePoint(state, 0)).toBe(false);
    for (let t = 0; t < 10 * TICK_HZ; t++) state = room.step(state, [INPUT.right, INPUT.right]);
    expect(room.isSafePoint(state, state.tick)).toBe(true);
    expect(levelResult(state)).toMatchObject({ levelId: "test-room", players: [{ seat: 0 }, { seat: 1 }] });
  });

  it("restarts the level from its spawn points with the same seats, the tick going on (#301)", () => {
    const room = createHurtomGame("test-room");
    let state = room.addPlayer(room.addPlayer(room.initialState(), 0), 1);
    const start = state;
    for (let t = 0; t < 10 * TICK_HZ; t++) state = room.step(state, [INPUT.right, INPUT.right]);
    expect(levelResult(state)).not.toBeNull();
    // A player who takes a seat after the finish has no body and no place in the result until the restart.
    const late = room.addPlayer(state, 2);
    expect(late.seats[2]).toMatchObject({ seated: 1 });
    expect(late.seats.map(inPlay)).toEqual([true, true, false]);
    expect(levelResult(late)?.players.map((p) => p.seat)).toEqual([0, 1]);
    const restarted = room.restart?.(late);
    expect(restarted).toMatchObject({ tick: late.tick, startTick: late.tick, doneTick: 0, levelId: "test-room" });
    expect(restarted?.seats.map((s) => [s.x, s.y, s.seated, s.respawns])).toEqual(
      [0, 1, 2].map((seat) => {
        const spawn = levelOf(start).spawns[seat];
        return [spawn?.x, spawn?.y, 1, 0];
      }),
    );
    expect(room.isSafePoint(restarted ?? late, late.tick)).toBe(false);
    expect(levelResult(restarted ?? late)).toBeNull();
    // Mid-level too ("Restart level"), and every client reads the restarted state as a delta
    // against the finished one it holds, exactly.
    expect(room.restart?.(start)).toEqual(start);
    if (restarted === undefined) throw new Error("hurtom has a restart");
    expect(hurtomDelta.decode(late, hurtomDelta.encode(late, restarted))).toEqual(restarted);
    expect(hurtomDelta.decode(state, hurtomDelta.encode(state, restarted))).toEqual(restarted);
  });

  it("refuses an unknown level", () => {
    expect(() => createHurtomGame("no-such-level")).toThrow(RangeError);
    expect(() => levelOf({ ...game.initialState(), levelId: "no-such-level" })).toThrow(RangeError);
  });

  it("plays another level when asked", () => {
    expect(createHurtomGame("test-steps").initialState().levelId).toBe("test-steps");
  });
});

describe("the state codecs", () => {
  const state = run(seated(4), 300, (t) => [INPUT.right, INPUT.jump, t % 2 === 0 ? INPUT.left : 0, 0]);

  it("decode a keyframe to the state and its hash", () => {
    const decoded = decodeState(game.encodeState(state));
    expect(decoded).toEqual(state);
    expect(decoded === null ? 0 : game.hashState(decoded)).toBe(hashState(state));
  });

  it("refuse a keyframe of a level this build does not know, or with another objects count", () => {
    expect(decodeState(encodeKeyframe({ ...state, levelId: "no-such-level" }))).toBeNull();
    expect(decodeState(encodeKeyframe({ ...state, objects: [1] }))).toBeNull();
  });

  it("refuse a delta as a keyframe, and random bytes", () => {
    const later = run(state, 14, () => [INPUT.right, 0, 0, 0]);
    const delta = hurtomDelta.encode(state, later);
    expect(decodeState(delta)).toBeNull();
    expect(decodeState(new Uint8Array([0xff, 1, 2]))).toBeNull();
  });

  it("carry a delta against its base exactly, and a keyframe when the seats change", () => {
    const later = run(state, 14, () => [INPUT.right, 0, INPUT.jump, 0]);
    expect(hurtomDelta.decode(state, hurtomDelta.encode(state, later))).toEqual(later);
    const joined = game.addPlayer(later, 6);
    expect(hurtomDelta.decode(state, hurtomDelta.encode(state, joined))).toEqual(joined);
    expect(hurtomDelta.decode(state, new Uint8Array([0xff]))).toBeNull();
  });

  it("is the manifest's snapshot version, and migrate passes only that version through", () => {
    expect(hurtom.versions.snapshot).toBe(SNAPSHOT_CODEC_VERSION);
    expect(hurtom.versions.simVersion).toBe(SIM_VERSION);
    const bytes = game.encodeState(state);
    expect(hurtomDefinition.snapshot.migrate(SNAPSHOT_CODEC_VERSION, bytes)).toBe(bytes);
    expect(hurtomDefinition.snapshot.migrate(SNAPSHOT_CODEC_VERSION + 1, bytes)).toBeNull();
  });
});

describe("hurtomDefinition", () => {
  it("names the manifest and the kit's game", () => {
    expect(hurtomDefinition.manifest).toBe(hurtom);
    expect(hurtomDefinition.sync).toBe(game);
  });
});

/** Seats join before the first tick, then each tick gives every seat its buttons; some seats leave on the way. */
const scripts = fc.record({
  seats: fc.integer({ min: 1, max: 8 }),
  ticks: fc.array(fc.array(fc.nat({ max: INPUT_MASK }), { minLength: 8, maxLength: 8 }), { maxLength: 300 }),
  leaves: fc.array(fc.record({ at: fc.nat({ max: 300 }), seat: fc.nat({ max: 7 }) }), { maxLength: 3 }),
});

function play({
  seats,
  ticks,
  leaves,
}: {
  seats: number;
  ticks: number[][];
  leaves: { at: number; seat: number }[];
}): HurtomState {
  let state = seated(seats);
  ticks.forEach((inputs, t) => {
    for (const leave of leaves) if (leave.at === t) state = game.removePlayer(state, leave.seat);
    state = game.step(state, inputs);
  });
  return state;
}

describeGameConformance({
  manifest: hurtom,
  definition: {
    definition: hurtomDefinition,
    states: scripts.map(play),
    // Snapshot codec version 1 is the first: no older version to migrate.
    olderSnapshots: [],
    inputs: scripts,
    play,
  },
});
