import { INPUT } from "@pet-game/hurtom-core";
import { hurtomDefinition } from "@pet-game/hurtom-definition";
import { probeRealtimeDefinition } from "@pet-game/probe-definition";
import { DEFAULT_REALTIME_CONFIG } from "@pet-game/sync-realtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REALTIME_GAMES, type RealtimeEntry, realtimeGames } from "./games.ts";
import { simVersionsOf } from "./runtime.ts";

describe("the realtime pool's registry", () => {
  it("lists each realtime-pool game once", () => {
    const ids = REALTIME_GAMES.map((g) => g.manifest.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const game of REALTIME_GAMES) expect(game.manifest.hosting.pool).toBe("realtime");
  });

  it("gives the build's simVersions from the definitions", () => {
    const games = new Map(REALTIME_GAMES.map((g) => [g.manifest.id, g]));
    expect(simVersionsOf(games)).toEqual({
      "probe-realtime": probeRealtimeDefinition.sync.simVersion,
      hurtom: hurtomDefinition.sync.simVersion,
    });
  });
});

describe("hurtom on the realtime pool", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const entry = REALTIME_GAMES.find((g) => g.manifest.id === "hurtom");
  const quiet = { sendEach: () => {} };

  it("freezes a finished level as a room snapshot that a new process resumes, hash for hash (live-compatibility.md rule 6)", async () => {
    if (entry === undefined) throw new Error("hurtom is not registered");
    const start = entry.start({ config: DEFAULT_REALTIME_CONFIG });
    // A finished level is the game's safe point. The demo level's solutions are the core's replays;
    // here two players play a little and the level is marked done on that tick.
    const game = hurtomDefinition.sync;
    let state = game.addPlayer(game.addPlayer(game.initialState(), 0), 1);
    for (let t = 0; t < 256; t++) state = game.step(state, [INPUT.right, INPUT.jump]);
    state = { ...state, doneTick: state.tick };
    expect(game.isSafePoint(state, state.tick)).toBe(true);
    const finished = {
      simVersion: game.simVersion,
      tick: state.tick,
      seats: [0, 1],
      state: Buffer.from(game.encodeState(state)).toString("base64"),
      hash: game.hashState(state),
    };
    const resumed = start(quiet, finished);
    expect(resumed.resumed).toBe(true);
    const frozen = resumed.freezeAtSafePoint?.();
    vi.advanceTimersByTime(50);
    const snapshot = await frozen;
    resumed.stop();
    expect(snapshot).toMatchObject({ simVersion: game.simVersion, seats: [0, 1] });
    const moved = start(quiet, snapshot ?? finished);
    expect(moved.resumed).toBe(true);
    moved.stop();
    // A snapshot this build cannot read starts no resumed game.
    expect(start(quiet, { ...finished, state: "AAAA" }).resumed).toBe(false);
  });
});

describe("hurtom's restart and the local stack's level (#301)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const quiet = { sendEach: () => {} };
  const start = (games: readonly RealtimeEntry[], id: string) => {
    const entry = games.find((g) => g.manifest.id === id);
    if (entry === undefined) throw new Error(`${id} is not registered`);
    return entry.start({ config: DEFAULT_REALTIME_CONFIG })(quiet);
  };

  it("offers the host's restart for hurtom, which has one, and none for the probe game", () => {
    const hurtom = start(REALTIME_GAMES, "hurtom");
    hurtom.setSeats([0, 1]);
    vi.advanceTimersByTime(20);
    expect(hurtom.restart?.()).toBe(true);
    hurtom.stop();
    expect(hurtom.restart?.()).toBe(false);
    const probe = start(REALTIME_GAMES, "probe-realtime");
    expect("restart" in probe).toBe(false);
    probe.stop();
  });

  it("plays the level a local stack names, with the same simVersion, and refuses one the build does not know", () => {
    const games = realtimeGames("test-room");
    expect(simVersionsOf(new Map(games.map((g) => [g.manifest.id, g])))).toEqual(
      simVersionsOf(new Map(REALTIME_GAMES.map((g) => [g.manifest.id, g]))),
    );
    expect(() => realtimeGames("no-such-level")).toThrow(RangeError);
  });
});
