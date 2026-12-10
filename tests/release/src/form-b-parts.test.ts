// Form B's decisions without staging: parts, the realtime move, starting the parts, arrival on B.
import type { RunSummary } from "@pet-game/bots/run";
import type { ReleaseManifest } from "@pet-game/release-manifest";
import { describe, expect, it } from "vitest";
import {
  type Judgement,
  type Part,
  arrivedAt,
  expectsMove,
  formBSteps,
  partBuilds,
  partsOf,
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
    expect(result.problems).toEqual([]);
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
    expect(result.problems).toEqual([
      "the lobby bots did not start playing on staging's N (infrastructure): their run failed: room creation: 503",
    ]);
    expect([...result.running.keys()]).toEqual(["lobby", "realtime"]);
  });

  it("reports a part whose run ends before it plays (the start timed out)", async () => {
    const result = await startParts(["realtime"], () => ({ run: Promise.resolve(SUMMARY), playing: never }), wait, 0);
    expect(result.problems).toEqual([
      "the realtime bots did not start playing on staging's N (infrastructure): their run ended",
    ]);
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
    start: async () => void calls.push("start"),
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
      "release",
      "judge",
      "record passed lobby,realtime",
    ]);
    const mixed = steps(0, async () => each(PASSED, FAILED));
    await expect(mixed.run).resolves.toBe(1);
    expect(mixed.calls.slice(4)).toEqual(["record failed realtime", "record passed lobby"]);
  });

  it("leaves the unjudged hold when the judgement dies, and does not judge a failed release", async () => {
    const dies = steps(0, async () => {
      throw new Error("manifest-get failed");
    });
    await expect(dies.run).rejects.toThrow("manifest-get failed");
    expect(dies.calls).toEqual(["record unjudged lobby,realtime", "start", "release", "judge"]);
    const releaseFailed = steps(3, async () => each(PASSED, PASSED));
    await expect(releaseFailed.run).resolves.toBe(3);
    expect(releaseFailed.calls).toEqual(["record unjudged lobby,realtime", "start", "release"]);
  });

  it("records a part that judged nothing of B as unjudged, lifts the part that passed, and still fails the job", async () => {
    const notStarted = steps(0, async () => each(PASSED, NOT_STARTED));
    await expect(notStarted.run).resolves.toBe(1);
    expect(notStarted.calls.slice(4)).toEqual(["record unjudged realtime", "record passed lobby"]);
    const untested = steps(0, async () => each(PASSED, UNTESTED));
    await expect(untested.run).resolves.toBe(1);
    expect(untested.calls.slice(4)).toEqual(["record unjudged realtime", "record passed lobby"]);
    // A part the judgement does not name was not judged.
    const missing = steps(0, async () => new Map([["lobby", PASSED]]));
    await expect(missing.run).resolves.toBe(1);
    expect(missing.calls.slice(4)).toEqual(["record unjudged realtime", "record passed lobby"]);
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
