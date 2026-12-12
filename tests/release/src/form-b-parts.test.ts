// Form B's decisions without staging: parts, the realtime move, starting the parts, arrival on B.
import type { BotSummary, RunSummary } from "@pet-game/bots/run";
import type { ReleaseManifest } from "@pet-game/release-manifest";
import { describe, expect, it } from "vitest";
import type { BotRun, StagingRun } from "./check.ts";
import {
  type Judgement,
  type Part,
  arrivedAt,
  expectsMove,
  formBSteps,
  inGameMovesOfHealth,
  judgeParts,
  partBuild,
  partBuilds,
  partsOf,
  warmedParts,
  startParts,
  stayedOnN,
  verdictOf,
} from "./form-b-parts.ts";

const SHA = "a".repeat(40);
const GAME = "probe-realtime";

function staging(realtime: { simVersions?: Record<string, number> } | null, standard = true): ReleaseManifest {
  return {
    version: 1,
    lineage: "staging",
    deployables: {
      ...(standard ? { "room-server-standard": { commit: SHA, build: "n1" } } : {}),
      ...(realtime === null ? {} : { "room-server-realtime": { commit: SHA, build: "rn1", ...realtime } }),
    },
  };
}

const SUMMARY: RunSummary = { room: "ROOMXX", ok: true, problems: [], bots: [] };
const never = new Promise<never>(() => {});

describe("partsOf", () => {
  const both = { standard: "std@sha256:1", realtime: "rt@sha256:2" };

  it("runs the lobby, then the realtime game, for the room servers the release contains", () => {
    expect(partsOf(staging({}), both)).toEqual(["lobby", "realtime"]);
    expect(partsOf(staging({}), { ...both, realtime: "" })).toEqual(["lobby"]);
    expect(partsOf(staging({}), { ...both, standard: "" })).toEqual(["realtime"]);
    expect(partsOf(staging({}), { standard: "", realtime: "" })).toEqual([]);
  });

  it("needs N on staging: no manifest, or no entry for a part's pools, leaves the part out", () => {
    expect(partsOf(null, both)).toEqual([]);
    expect(partsOf(staging(null), both)).toEqual(["lobby"]);
    expect(partsOf(staging({}, false), both)).toEqual([]); // the realtime room is created on the standard pool
  });
});

describe("warmedParts (#257)", () => {
  it("resolves B's host ahead only for the lobby: the realtime VM's address changes at each boot", () => {
    expect(warmedParts(["lobby", "realtime"])).toEqual(["lobby"]);
    expect(warmedParts(["realtime"])).toEqual([]);
  });
});

describe("expectsMove", () => {
  it("expects the move when B names the simVersion N runs, taken from N's entry", () => {
    const n = staging({ simVersions: { [GAME]: 2 } });
    expect(expectsMove(n, staging({ simVersions: { [GAME]: 2 } }), GAME, 9)).toBe(true);
    expect(expectsMove(n, staging({ simVersions: { [GAME]: 3 } }), GAME, 2)).toBe(false);
    expect(expectsMove(n, staging({}), GAME, 2)).toBe(false);
  });

  it("takes this checkout's simVersion for an N from before #142 part 3, which names none", () => {
    expect(expectsMove(staging({}), staging({ simVersions: { [GAME]: 1 } }), GAME, 1)).toBe(true);
    expect(expectsMove(staging({}), staging({ simVersions: { [GAME]: 1 } }), GAME, 2)).toBe(false);
  });
});

describe("startParts", () => {
  const waits: number[] = [];
  const wait = (ms: number) => {
    waits.push(ms);
    return Promise.resolve();
  };

  it("starts the parts in order, spaced, and lists those that play", async () => {
    waits.length = 0;
    const started: Part[] = [];
    const result = await startParts(
      ["lobby", "realtime"],
      (part) => {
        started.push(part);
        return { run: never, playing: Promise.resolve() };
      },
      wait,
      20_000,
    );
    expect(started).toEqual(["lobby", "realtime"]);
    expect(waits).toEqual([20_000]);
    expect(result.playing).toEqual(["lobby", "realtime"]);
    expect(result.notStarted).toEqual(new Map());
  });

  it("reports a part whose run fails before it plays, and still starts the next one (the release must run)", async () => {
    const result = await startParts(
      ["lobby", "realtime"],
      (part) =>
        part === "lobby"
          ? { run: Promise.reject(new Error("room creation: 503")), playing: never }
          : { run: never, playing: Promise.resolve() },
      wait,
      0,
    );
    expect(result.playing).toEqual(["realtime"]);
    expect(result.notStarted).toEqual(
      new Map([
        [
          "lobby",
          "the lobby bots did not start playing on staging's N (infrastructure): their run failed: room creation: 503",
        ],
      ]),
    );
    expect([...result.running.keys()]).toEqual(["lobby", "realtime"]);
  });

  it("reports a part whose run ends before it plays (the start timed out)", async () => {
    const result = await startParts(["realtime"], () => ({ run: Promise.resolve(SUMMARY), playing: never }), wait, 0);
    expect(result.notStarted).toEqual(
      new Map([
        ["realtime", "the realtime bots did not start playing on staging's N (infrastructure): their run ended"],
      ]),
    );
  });
});

/** A part's bots whose run ended before they played, with these problems. */
function ended(problems: string[]) {
  return { run: Promise.resolve({ ...SUMMARY, problems }), playing: never };
}

/** A clock the parts' attempts and waits move: each attempt ends after `ms(attempt)` or its own limit. */
function attempts(ms: (attempt: number) => number, playsOn = Infinity) {
  let clock = 0;
  const limits: (number | undefined)[] = [];
  const waits: number[] = [];
  const start = (_part: Part, startTimeoutMs?: number) => {
    limits.push(startTimeoutMs);
    clock += Math.min(ms(limits.length), startTimeoutMs ?? Infinity);
    return limits.length === playsOn
      ? { run: never, playing: Promise.resolve() }
      : ended([`bot 1: error start-failed (${limits.length})`]);
  };
  const wait = async (waited: number) => {
    waits.push(waited);
    clock += waited;
  };
  return { start, wait, limits, waits, now: () => clock };
}

describe("startParts with a retry (#223)", () => {
  const RETRY = { budgetMs: 240_000, maxAttempts: 3, retryMs: 5_000 };

  it("starts a part again in a new room when its run ends before it plays, and lists it once it plays", async () => {
    const a = attempts(() => 91_000, 2); // the standard pool's 90 s wait for a stopped VM, then `start-failed`
    const result = await startParts(["realtime"], a.start, a.wait, 20_000, { ...RETRY, now: a.now });
    expect(a.limits).toEqual([240_000, 144_000]);
    expect(a.waits).toEqual([5_000]);
    expect(result.playing).toEqual(["realtime"]);
    expect(result.notStarted).toEqual(new Map());
  });

  it("gives each attempt only the time left, so the start ends within the budget, and says why each ended", async () => {
    const a = attempts(() => 120_000);
    const result = await startParts(["realtime"], a.start, a.wait, 0, { ...RETRY, now: a.now });
    expect(a.limits).toEqual([240_000, 115_000]); // 120 s, a 5 s wait, then the 115 s left
    expect(a.now()).toBe(240_000);
    expect(result.notStarted.get("realtime")).toBe(
      "the realtime bots did not start playing on staging's N (infrastructure): " +
        "their run ended (bot 1: error start-failed (1)); then their run ended (bot 1: error start-failed (2))",
    );
  });

  it("creates at most `maxAttempts` rooms for a part that fails fast (the join limit)", async () => {
    const a = attempts(() => 1_000);
    const result = await startParts(["lobby"], a.start, a.wait, 0, { ...RETRY, now: a.now });
    expect(a.limits).toHaveLength(3);
    expect(a.waits).toEqual([5_000, 5_000]);
    expect(result.notStarted.has("lobby")).toBe(true);
  });

  it("calls `start` once, with no time limit of its own, without a retry (the rollback drill)", async () => {
    const a = attempts(() => 1_000);
    await startParts(["lobby"], a.start, a.wait, 0);
    expect(a.limits).toEqual([undefined]);
  });
});

describe("arrivedAt", () => {
  const B = "https://b";

  it("is the last bot's arrival once every bot is on the target", () => {
    const where = new Map([
      [0, { url: B, at: 5 }],
      [1, { url: B, at: 9 }],
    ]);
    expect(arrivedAt(where, 2, B)).toBe(9);
  });

  it("is null while a bot is elsewhere or has not followed a migrate", () => {
    expect(arrivedAt(new Map([[0, { url: B, at: 5 }]]), 2, B)).toBeNull();
    const split = new Map([
      [0, { url: B, at: 5 }],
      [1, { url: "https://n", at: 6 }],
    ]);
    expect(arrivedAt(split, 2, B)).toBeNull();
  });
});

const PASSED: Judgement = { notStarted: null, failed: [], untested: null };
const NOT_STARTED: Judgement = {
  notStarted: "the realtime bots did not start playing on staging's N (infrastructure): their run ended",
  failed: [],
  untested: null,
};
const FAILED: Judgement = {
  notStarted: null,
  failed: ["realtime bot 2 resumed after 3100 ms, over 2000 ms"],
  untested: null,
};
const UNTESTED: Judgement = { notStarted: null, failed: [], untested: "N kept the realtime room in its game" };

function steps(
  release: number,
  judge: () => Promise<ReadonlyMap<Part, Judgement>>,
  parts: readonly Part[] = ["lobby", "realtime"],
) {
  const calls: string[] = [];
  const run = formBSteps({
    parts,
    record: async (verdict, judged) => void calls.push(`record ${verdict} ${judged.join(",")}`),
    start: async () => (calls.push("start"), parts),
    beforeRelease: async (playing) => void calls.push(`beforeRelease ${playing.join(",")}`),
    release: async () => (calls.push("release"), release),
    judge: async () => (calls.push("judge"), judge()),
  });
  return { calls, run };
}

const each = (lobby: Judgement, realtime: Judgement) =>
  new Map<Part, Judgement>([
    ["lobby", lobby],
    ["realtime", realtime],
  ]);

describe("formBSteps", () => {
  it("holds every build as unjudged before anything else, then records each part's verdict on its own build", async () => {
    const passed = steps(0, async () => each(PASSED, PASSED));
    await expect(passed.run).resolves.toBe(0);
    expect(passed.calls).toEqual([
      "record unjudged lobby,realtime",
      "start",
      "beforeRelease lobby,realtime",
      "release",
      "judge",
      "record passed lobby,realtime",
    ]);
    const mixed = steps(0, async () => each(PASSED, FAILED));
    await expect(mixed.run).resolves.toBe(1);
    expect(mixed.calls.slice(5)).toEqual(["record failed realtime", "record passed lobby"]);
  });

  it("reads N between the bots playing on it and the release, with the parts that play", async () => {
    // N's /health is read there: before the bots, the realtime VM is usually stopped; after the
    // release, N is gone (release run 48651386140, round 1 of #208).
    const calls: string[] = [];
    await formBSteps({
      parts: ["lobby", "realtime"],
      record: async () => {},
      start: async () => (calls.push("start"), ["lobby"]),
      beforeRelease: async (playing) => void calls.push(`beforeRelease ${playing.join(",")}`),
      release: async () => (calls.push("release"), 0),
      judge: async () => new Map(),
    });
    expect(calls).toEqual(["start", "beforeRelease lobby", "release"]);
  });

  it("leaves the unjudged hold when the judgement dies, and does not judge a failed release", async () => {
    const dies = steps(0, async () => {
      throw new Error("manifest-get failed");
    });
    await expect(dies.run).rejects.toThrow("manifest-get failed");
    expect(dies.calls).toEqual([
      "record unjudged lobby,realtime",
      "start",
      "beforeRelease lobby,realtime",
      "release",
      "judge",
    ]);
    const releaseFailed = steps(3, async () => each(PASSED, PASSED));
    await expect(releaseFailed.run).resolves.toBe(3);
    expect(releaseFailed.calls).toEqual([
      "record unjudged lobby,realtime",
      "start",
      "beforeRelease lobby,realtime",
      "release",
    ]);
  });

  it("records a part that judged nothing of B as unjudged, lifts the part that passed, and still fails the job", async () => {
    const notStarted = steps(0, async () => each(PASSED, NOT_STARTED));
    await expect(notStarted.run).resolves.toBe(1);
    expect(notStarted.calls.slice(5)).toEqual(["record unjudged realtime", "record passed lobby"]);
    const untested = steps(0, async () => each(PASSED, UNTESTED));
    await expect(untested.run).resolves.toBe(1);
    expect(untested.calls.slice(5)).toEqual(["record unjudged realtime", "record passed lobby"]);
    // A part the judgement does not name was not judged.
    const missing = steps(0, async () => new Map([["lobby", PASSED]]));
    await expect(missing.run).resolves.toBe(1);
    expect(missing.calls.slice(5)).toEqual(["record unjudged realtime", "record passed lobby"]);
  });
});

describe("verdictOf", () => {
  it("fails on a failed assertion whatever else; holds unjudged when it judged nothing of B", () => {
    expect(verdictOf(PASSED)).toBe("passed");
    expect(verdictOf(FAILED)).toBe("failed");
    expect(verdictOf(NOT_STARTED)).toBe("unjudged");
    expect(verdictOf(UNTESTED)).toBe("unjudged");
    expect(verdictOf({ ...UNTESTED, failed: FAILED.failed })).toBe("failed");
  });
});

describe("stayedOnN", () => {
  const B = "https://rt/staging/b/b2";
  it("is true when no bot moved and none is on B: N kept the room in its game", () => {
    expect(
      stayedOnN(
        [
          { moves: 0, url: "https://rt/staging/b/n1" },
          { moves: 0, url: "https://rt/staging/b/n1" },
        ],
        B,
      ),
    ).toBe(true);
  });

  it("is false when B's entry names no URL: that is B's fault, judged by the move assertions", () => {
    expect(stayedOnN([{ moves: 0, url: "https://rt/staging/b/n1" }], null)).toBe(false);
  });

  it("is false once any bot moved or reached B, or with no bots", () => {
    expect(
      stayedOnN(
        [
          { moves: 1, url: B },
          { moves: 0, url: "https://rt/staging/b/n1" },
        ],
        B,
      ),
    ).toBe(false);
    expect(stayedOnN([{ moves: 0, url: B }], B)).toBe(false);
    expect(stayedOnN([], B)).toBe(false);
  });
});

/** A whole part: each bot with its own identity and seat in the room; bot 1 as `first`. */
function team(first: BotSummary, rest: BotSummary, size = 7, problems: string[] = []): BotRun {
  return {
    room: "ROOMXX",
    problems,
    bots: Array.from({ length: size }, (_, i) => {
      const one = i === 0 ? first : rest;
      const view = { you: `p${i}`, code: "ROOMXX" };
      return { ...one, playerId: `p${i}`, firstView: view, lastView: view, firstSeat: i, seat: i };
    }),
  };
}

function only(judged: Map<Part, Judgement>, part: Part): Judgement | undefined {
  return judged.get(part);
}

describe("judgeParts", () => {
  const N_URL = "https://rt/staging/b/n1";
  const B_URL = "https://rt/staging/b/b2";
  const LOBBY_B = "https://b-b2---room-standard";
  const SAFE = { tick: 2_560, hash: 77 };
  const bot = (overrides: Partial<BotSummary> = {}): BotSummary => ({
    playerId: "p",
    firstView: null,
    lastView: null,
    firstSeat: 0,
    seat: 0,
    migrates: 2,
    transport: "websocket",
    status: "playing",
    snapshots: 1_000,
    frames: 500,
    frozenFrames: 0,
    ticksBack: 0,
    rttMs: 1,
    moves: 1,
    maxResumeGapMs: 150,
    lastMove: { openMs: 50, welcomeMs: 60, resumedMs: 150 },
    gameMoves: [{ before: SAFE, firstTickAfter: 2_600 }],
    url: B_URL,
    simVersion: 1,
    errors: [],
    ...overrides,
  });
  // N kept the room: the start hand-off only, still on N.
  const kept = (overrides: Partial<BotSummary> = {}) =>
    bot({ migrates: 1, moves: 0, maxResumeGapMs: null, lastMove: null, gameMoves: [], url: N_URL, ...overrides });
  const report = (realtime: BotRun | null, lobby: BotRun | null = null): StagingRun => ({
    realtime,
    lobby,
    targets: { realtime: B_URL, lobby: LOBBY_B },
    reachedB: { realtime: realtime?.bots.every((b) => b.url === B_URL) === true ? 3_000 : null, lobby: 2_000 },
    sameSimVersion: true,
    deadlineMs: 300_000,
    maxResumeGapMs: 2_000,
  });

  it("passes a realtime room that moved to B and resumed", () => {
    const judged = judgeParts(report(team(bot(), bot())), ["realtime"], new Map(), true);
    expect(only(judged, "realtime")).toEqual({ notStarted: null, failed: [], untested: null });
  });

  it("leaves a room N kept untested when N did not report in-game moves on, with healthy bots (rule 1 held)", () => {
    for (const flag of [false, null]) {
      const judged = only(judgeParts(report(team(kept(), kept())), ["realtime"], new Map(), flag), "realtime");
      expect(judged?.failed).toEqual([]);
      expect(judged?.untested).toMatch(/move into B is untested/);
      expect(verdictOf(judged ?? PASSED)).toBe("unjudged");
    }
  });

  it("fails a room N kept when its bots were dropped or froze (rule 1), whatever N's flag", () => {
    const dropped = team(kept({ errors: ["control channel closed: 1001"], status: "frozen" }), kept(), 7, [
      "bot 1: control channel closed: 1001",
    ]);
    const judged = only(judgeParts(report(dropped), ["realtime"], new Map(), false), "realtime");
    expect(judged?.failed).toEqual([
      "realtime: bot 1: control channel closed: 1001",
      "realtime bot 1 ended frozen on N: the room did not play on (rule 1)",
    ]);
    expect(verdictOf(judged ?? PASSED)).toBe("failed");
  });

  it("fails a room N kept although N reported in-game moves on", () => {
    const judged = only(judgeParts(report(team(kept(), kept())), ["realtime"], new Map(), true), "realtime");
    expect(judged?.failed).toEqual(["N had in-game moves and still kept the realtime room in its game (assertion 4)"]);
    expect(judged?.untested).toBeNull();
  });

  it("fails a room that reached B but did not resume there", () => {
    const stuck = bot({ maxResumeGapMs: null, lastMove: { openMs: 50, welcomeMs: 60, resumedMs: null } });
    const judged = only(judgeParts(report(team(stuck, bot())), ["realtime"], new Map(), true), "realtime");
    expect(judged?.failed).toEqual(["realtime bot 1 resumed after null ms, over 2000 ms (assertion 2)"]);
  });

  it("judges a room B had no URL for by the move, not as kept by N", () => {
    const noUrl = { ...report(team(kept(), kept())), targets: { realtime: null, lobby: LOBBY_B } };
    const judged = only(judgeParts(noUrl, ["realtime"], new Map(), false), "realtime");
    expect(judged?.untested).toBeNull();
    expect(verdictOf(judged ?? PASSED)).toBe("failed");
  });

  it("marks a part that did not start on N with startParts' reason, and judges the other on its own", () => {
    const why = "the realtime bots did not start playing on staging's N (infrastructure): their run ended";
    const lobbyBot = bot({ url: LOBBY_B, gameMoves: [], status: "not started", migrates: 1 });
    const lobby = team(lobbyBot, lobbyBot, 4);
    const judged = judgeParts(report(null, lobby), ["lobby", "realtime"], new Map([["realtime", why]]), null);
    expect(only(judged, "realtime")).toEqual({ notStarted: why, failed: [], untested: null });
    expect(only(judged, "lobby")).toEqual({ notStarted: null, failed: [], untested: null });
    // A part with no run and no reason was not played either.
    expect(only(judgeParts(report(null), ["realtime"], new Map(), null), "realtime")?.notStarted).toBe(
      "the realtime bots did not play on N",
    );
  });
});

describe("partBuilds", () => {
  it("names each part's room-server build, from its own variable or BUILD", () => {
    expect(partBuilds(["lobby", "realtime"], { BUILD: "abc1234-r9" })).toEqual([
      "room-server-standard=abc1234-r9",
      "room-server-realtime=abc1234-r9",
    ]);
    expect(partBuilds(["realtime"], { BUILD: "x", REALTIME_BUILD: "y" })).toEqual(["room-server-realtime=y"]);
    expect(() => partBuilds(["lobby"], {})).toThrow(/no build id/);
  });
});

describe("partBuild", () => {
  it("is the build B's URL names for each part (#223)", () => {
    expect(partBuild("lobby", { BUILD: "x", STANDARD_BUILD: "s" })).toBe("s");
    expect(partBuild("realtime", { BUILD: "x", STANDARD_BUILD: "s" })).toBe("x");
    expect(() => partBuild("realtime", { STANDARD_BUILD: "s" })).toThrow(/room-server-realtime/);
  });
});

describe("inGameMovesOfHealth", () => {
  it("reads N's flag, and null for a body without it, an empty body or one that is not JSON", () => {
    expect(inGameMovesOfHealth('{"status":"ok","inGameMoves":true}')).toBe(true);
    expect(inGameMovesOfHealth('{"status":"ok","inGameMoves":false}')).toBe(false);
    expect(inGameMovesOfHealth('{"status":"ok"}')).toBeNull();
    expect(inGameMovesOfHealth('{"inGameMoves":"yes"}')).toBeNull();
    // Release run 48651386140: N was already removed after the move, "Unexpected end of JSON input".
    expect(inGameMovesOfHealth("")).toBeNull();
    expect(inGameMovesOfHealth("<html>502</html>")).toBeNull();
    expect(inGameMovesOfHealth("null")).toBeNull();
  });
});
