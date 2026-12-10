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

const PASSED = { notStarted: [], failed: [] };
const NOT_STARTED = ["the realtime bots did not start playing on staging's N (infrastructure): their run ended"];
const ASSERTION = ["realtime: bot 2 resumed after 3100 ms (over 2000 ms)"];

function steps(release: number, judge: () => Promise<Judgement>) {
  const calls: string[] = [];
  const run = formBSteps({
    record: async (verdict) => void calls.push(`record ${verdict}`),
    start: async () => void calls.push("start"),
    release: async () => (calls.push("release"), release),
    judge: async () => (calls.push("judge"), judge()),
  });
  return { calls, run };
}

it("holds the builds as unjudged before anything else, then records the judgement", async () => {
  const passed = steps(0, async () => PASSED);
  await expect(passed.run).resolves.toBe(0);
  expect(passed.calls).toEqual(["record unjudged", "start", "release", "judge", "record passed"]);
  const failed = steps(0, async () => ({ notStarted: [], failed: ASSERTION }));
  await expect(failed.run).resolves.toBe(1);
  expect(failed.calls.at(-1)).toBe("record failed");
});

describe("formBSteps", () => {
  it("leaves the unjudged hold when the judgement dies, and does not judge a failed release", async () => {
    const dies = steps(0, async () => {
      throw new Error("manifest-get failed");
    });
    await expect(dies.run).rejects.toThrow("manifest-get failed");
    expect(dies.calls).toEqual(["record unjudged", "start", "release", "judge"]);
    const releaseFailed = steps(3, async () => PASSED);
    await expect(releaseFailed.run).resolves.toBe(3);
    expect(releaseFailed.calls).toEqual(["record unjudged", "start", "release"]);
  });

  it("records bots that never played on N as unjudged, and still fails the job", async () => {
    const notStarted = steps(0, async () => ({ notStarted: NOT_STARTED, failed: [] }));
    await expect(notStarted.run).resolves.toBe(1);
    expect(notStarted.calls.at(-1)).toBe("record unjudged");
  });
});

describe("verdictOf", () => {
  it("fails on a failed assertion, even when another part never started; holds unjudged when nothing failed but a part never started", () => {
    expect(verdictOf(PASSED)).toBe("passed");
    expect(verdictOf({ notStarted: [], failed: ASSERTION })).toBe("failed");
    expect(verdictOf({ notStarted: NOT_STARTED, failed: [] })).toBe("unjudged");
    expect(verdictOf({ notStarted: NOT_STARTED, failed: ASSERTION })).toBe("failed");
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
