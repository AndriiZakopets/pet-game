// The rollback drill's judgement on a drill that kept every game, and on each way one breaks.
import type { BotSummary } from "@pet-game/bots/run";
import type { ReleaseManifest } from "@pet-game/release-manifest";
import { describe, expect, it } from "vitest";
import type { BotRun } from "./check.ts";
import { type DrillRun, canaryFaultWatcher, checkDrill, drillParts } from "./drill-parts.ts";

const SHA = "a".repeat(40);
const MAIN = "https://room-standard-1.europe-central2.run.app";
const RT_N = "https://rt/staging/b/r1";
const IMAGE = (n: number) => `europe-central2-docker.pkg.dev/p/releases/x@sha256:${String(n).repeat(64)}`;

function manifest(over: Partial<ReleaseManifest["deployables"]> = {}): ReleaseManifest {
  return {
    version: 1,
    lineage: "staging",
    commit: SHA,
    deployables: {
      "room-server-standard": { commit: SHA, build: "s1", image: IMAGE(1), url: "https://b-s1" },
      "room-server-realtime": { commit: SHA, build: "r1", image: IMAGE(2), url: RT_N, simVersions: { p: 1 } },
      web: { commit: SHA, build: "w1", archive: "gs://p/web/w1.tar.gz", url: "https://w" },
      ...over,
    },
  };
}

function bot(i: number, over: Partial<BotSummary> = {}): BotSummary {
  return {
    playerId: `p${i}`,
    firstView: { you: `p${i}`, code: "ROOMXX" },
    lastView: { you: `p${i}`, code: "ROOMXX" },
    firstSeat: i,
    seat: i,
    migrates: 1,
    transport: "websocket",
    status: "playing",
    snapshots: 1_000,
    frames: 500,
    frozenFrames: 0,
    ticksBack: 0,
    rttMs: 1,
    moves: 0,
    maxResumeGapMs: null,
    lastMove: null,
    gameMoves: [],
    url: RT_N,
    simVersion: 1,
    errors: [],
    ...over,
  };
}

const group = (size: number, make: (i: number) => BotSummary, problems: string[] = []): BotRun => ({
  room: "ROOMXX",
  problems,
  bots: Array.from({ length: size }, (_, i) => make(i)),
});
const realtime = (first: Partial<BotSummary> = {}, problems: string[] = []) =>
  group(7, (i) => bot(i, i === 0 ? first : {}), problems);
const lobby = () => group(4, (i) => bot(i, { migrates: 0, status: "not started", transport: null, url: MAIN }));

function watch(...chunks: string[]): boolean {
  const watcher = canaryFaultWatcher();
  for (const chunk of chunks) watcher.feed(chunk);
  return watcher.seen();
}

function drill(over: Partial<DrillRun> = {}): DrillRun {
  return {
    status: 1,
    faultSeen: true,
    before: manifest(),
    after: manifest(),
    darkTag: "b-s2",
    tagsAfter: ["b-s1", "b-s0"],
    parts: ["lobby", "realtime"],
    bots: new Map([
      ["lobby", lobby()],
      ["realtime", realtime()],
    ]),
    notStarted: new Map(),
    mainUrl: MAIN,
    maxResumeGapMs: 2_000,
    ...over,
  };
}

describe("drillParts", () => {
  it("plays every part staging runs a room server for", () => {
    expect(drillParts(manifest())).toEqual(["lobby", "realtime"]);
    expect(drillParts(manifest({ "room-server-realtime": undefined }))).toEqual(["lobby"]);
    expect(drillParts(null)).toEqual([]);
  });
});

describe("canaryFaultWatcher", () => {
  const FAULT = 'room create answered 503 {"error":"fault-injected"}';

  it("sees the fault only after the canary started, also across chunks", () => {
    expect(watch('{"ok":true}\n', "release-lineage: canary for 300 s\n", FAULT)).toBe(true);
    expect(watch("release-lineage: can", "ary for 300 s\n", "...fault-inj", 'ected"}')).toBe(true);
  });

  it("does not count a fault in the smoke before the canary, or no fault at all", () => {
    expect(watch(FAULT, "\nrelease of staging failed")).toBe(false);
    expect(watch(FAULT, "release-lineage: canary for 300 s\n", '{"ok":true}')).toBe(false);
    expect(watch("release-lineage: canary for 300 s\n", "timeout")).toBe(false);
  });
});

describe("checkDrill", () => {
  it("passes a drill whose canary failed on the fault, with staging back on N and the bots playing there", () => {
    expect(checkDrill(drill())).toEqual([]);
  });

  it("fails when the release passed, or failed on something other than the fault", () => {
    expect(checkDrill(drill({ status: 0, faultSeen: false }))).toEqual([
      "the release passed: the injected fault did not fail its canary",
    ]);
    expect(checkDrill(drill({ status: 1, faultSeen: false }))).toEqual([
      "the release failed (exit 1), but not on the injected fault in its canary (fault-injected)",
    ]);
  });

  it("fails when staging's manifest is not back to N", () => {
    const left = manifest({
      "room-server-standard": {
        commit: SHA,
        build: "s1",
        image: IMAGE(1),
        url: "https://b-s1",
        candidate: { commit: SHA, build: "s2", image: IMAGE(1) },
      },
      "room-server-realtime": { commit: SHA, build: "r2", image: IMAGE(2), url: "https://rt/staging/b/r2" },
    });
    expect(checkDrill(drill({ after: left }))).toEqual([
      "room-server-standard still has the candidate s2",
      "room-server-realtime is r2, not N's r1 (or its entry changed)",
    ]);
    expect(checkDrill(drill({ after: { ...manifest(), commit: "b".repeat(40) } }))).toEqual([
      `staging's commit is ${"b".repeat(40)}, not ${SHA} as before`,
    ]);
    expect(checkDrill(drill({ after: null }))).toEqual(["staging's manifest after the drill was not read"]);
  });

  it("fails when the dark tag is still there, or the tags were not read", () => {
    expect(checkDrill(drill({ tagsAfter: ["b-s1", "b-s2"] }))).toEqual([
      "room-standard still has the dark tag b-s2: the rollback did not untag it",
    ]);
    expect(checkDrill(drill({ tagsAfter: null }))).toEqual(["room-standard's tags after the drill were not read"]);
  });

  it("ignores the order of an entry's fields", () => {
    const n = manifest();
    const standard = n.deployables["room-server-standard"];
    const reordered = manifest({
      "room-server-standard": { url: "https://b-s1", image: IMAGE(1), build: "s1", commit: SHA },
    });
    expect(standard?.build).toBe("s1");
    expect(checkDrill(drill({ after: reordered }))).toEqual([]);
  });

  it("fails when the bots on N moved, froze, dropped or did not play (assertions 1–3)", () => {
    const moved = realtime({ moves: 1, migrates: 2, url: "https://rt/staging/b/r2", maxResumeGapMs: 100 });
    expect(
      checkDrill(
        drill({
          bots: new Map([
            ["lobby", lobby()],
            ["realtime", moved],
          ]),
        }),
      ),
    ).toEqual([
      "realtime bot 1 moved 1 times, not 0 (assertion 2)",
      "realtime bot 1 followed 2 migrates, not 1: a disconnect that was no move (assertion 2)",
      "realtime bot 1 ended on https://rt/staging/b/r2, not N's https://rt/staging/b/r1",
    ]);
    const frozen = realtime({ status: "frozen" }, ["bot 1: control channel closed: 1006"]);
    expect(
      checkDrill(
        drill({
          bots: new Map([
            ["lobby", lobby()],
            ["realtime", frozen],
          ]),
        }),
      ),
    ).toEqual(["realtime: bot 1: control channel closed: 1006", "realtime bot 1 ended frozen on N (assertion 3)"]);
    const why = "the realtime bots did not start playing on staging's N (infrastructure): their run ended";
    expect(
      checkDrill(drill({ bots: new Map([["lobby", lobby()]]), notStarted: new Map([["realtime", why]]) })),
    ).toEqual([`the realtime bots did not play on N: ${why}`]);
  });
});
