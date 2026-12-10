// The deploy-during-game assertions on a run that kept every game, and on each way one breaks.
import type { BotSummary } from "@pet-game/bots/run";
import { describe, expect, it } from "vitest";
import { type LogLine, type ReleaseRun, checkRelease } from "./check.ts";

const SWITCH = Date.UTC(2026, 11, 10, 12);
const iso = (ms: number) => new Date(ms).toISOString();
const SAFE_POINT = { tick: 2_560, hash: 123_456 };

function bot(overrides: Partial<BotSummary> = {}): BotSummary {
  return {
    playerId: "p",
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
    maxResumeGapMs: 120,
    gameMoves: [{ before: SAFE_POINT, firstTickAfter: 2_600 }],
    errors: [],
    ...overrides,
  };
}

const lobbyBot = (overrides: Partial<BotSummary> = {}) => bot({ migrates: 1, gameMoves: [], ...overrides });

function line(overrides: Partial<LogLine> & Pick<LogLine, "message">): LogLine {
  return { severity: "INFO", time: iso(SWITCH + 1_000), ...overrides };
}

function run(overrides: Partial<ReleaseRun> = {}): ReleaseRun {
  return {
    realtime: { room: "RTRTRT", problems: [], bots: [bot({ seat: 0, firstSeat: 0 }), bot({ seat: 1, firstSeat: 1 })] },
    lobby: { room: "LBLBLB", problems: [], bots: [lobbyBot(), lobbyBot({ seat: 1, firstSeat: 1 })] },
    joiner: {
      room: "RTRTRT",
      problems: [],
      bots: [bot({ moves: 0, migrates: 2, gameMoves: [], seat: 7, firstSeat: 7 })],
    },
    logs: {
      a: [
        line({ message: "room created", roomId: "RTRTRT", time: iso(SWITCH - 30_000), build: "a1" }),
        line({ message: "room moved to the manifest's build", roomId: "RTRTRT", build: "ra1", ...SAFE_POINT }),
      ],
      b: [line({ message: "game resumed at its safe point", roomId: "RTRTRT", build: "rb1", ...SAFE_POINT })],
    },
    switchedAt: SWITCH,
    reachedB: { realtime: 31_000, lobby: 30_100 },
    sameSimVersion: true,
    deadlineMs: 60_000,
    maxResumeGapMs: 1_000,
    ...overrides,
  };
}

describe("checkRelease", () => {
  it("passes a run where both rooms moved at a safe point and every bot kept playing", () => {
    expect(checkRelease(run())).toEqual([]);
  });

  it("reports what the bots reported, a changed seat, a missing or extra move and a long resume (assertions 1, 2)", () => {
    const problems = checkRelease(
      run({
        realtime: {
          room: "RTRTRT",
          problems: ["bot 1: control channel closed: 1006"],
          bots: [
            bot({ seat: 3 }),
            bot({ moves: 2, migrates: 3 }),
            bot({ maxResumeGapMs: 1_500 }),
            bot({ maxResumeGapMs: null }),
          ],
        },
      }),
    );
    expect(problems).toEqual([
      "realtime: bot 1: control channel closed: 1006",
      "realtime bot 1 changed seat: 0 → 3 (assertion 1)",
      "realtime bot 2 moved 2 times, not 1 (assertion 2)",
      "realtime bot 2 followed 3 migrates, not 2: a disconnect that was no move (assertion 2)",
      "realtime bot 3 resumed after 1500 ms, over 1000 ms (assertion 2)",
      "realtime bot 4 resumed after null ms, over 1000 ms (assertion 2)",
    ]);
  });

  it("finds lost state: the builds or a bot disagree on the safe point (assertion 3)", () => {
    expect(checkRelease(run({ logs: { a: [], b: [] } }))).toContain(
      "build A logged no move of RTRTRT with its tick (assertion 3)",
    );
    const elsewhere = run({
      logs: {
        a: run().logs.a,
        b: [line({ message: "game resumed at its safe point", roomId: "RTRTRT", tick: 2_560, hash: 9 })],
      },
    });
    expect(checkRelease(elsewhere)).toEqual([
      'build B resumed RTRTRT at {"tick":2560,"hash":9}, not where build A froze it, {"tick":2560,"hash":123456} (assertion 3)',
    ]);
    const behind = run({
      realtime: {
        room: "RTRTRT",
        problems: [],
        bots: [
          bot({ gameMoves: [{ before: { tick: 2_500, hash: 1 }, firstTickAfter: 2_400 }] }),
          bot({ gameMoves: [] }),
        ],
      },
    });
    expect(checkRelease(behind)).toEqual([
      'realtime bot 1 last saw {"tick":2500,"hash":1} on build A, not the safe point {"tick":2560,"hash":123456} (assertion 3)',
      "realtime bot 1's first tick on build B, 2400, is not after 2560 (assertion 3)",
      'realtime bot 2 last saw null on build A, not the safe point {"tick":2560,"hash":123456} (assertion 3)',
      "realtime bot 2's first tick on build B, undefined, is not after 2560 (assertion 3)",
    ]);
  });

  it("compares the bots' hashes with each other when build A logs no hash (a base before the snapshot hash)", () => {
    const tickOnly = { tick: SAFE_POINT.tick };
    const logs = {
      a: [run().logs.a[0]!, line({ message: "room moved to the manifest's build", roomId: "RTRTRT", ...tickOnly })],
      b: [line({ message: "game resumed at its safe point", roomId: "RTRTRT", ...tickOnly })],
    };
    expect(checkRelease(run({ logs }))).toEqual([]);
    const apart = run({
      logs,
      realtime: {
        room: "RTRTRT",
        problems: [],
        bots: [bot(), bot({ gameMoves: [{ before: { tick: 2_560, hash: 7 }, firstTickAfter: 2_600 }] })],
      },
    });
    expect(checkRelease(apart)).toEqual([
      'realtime bot 2 last saw {"tick":2560,"hash":7} on build A, not the safe point {"tick":2560,"hash":123456} (assertion 3)',
    ]);
  });

  it("needs both rooms on build B by the deadline (assertion 4)", () => {
    expect(checkRelease(run({ reachedB: { realtime: null, lobby: 61_000 } }))).toEqual([
      "the realtime room ran on build B never, not within 60000 ms (assertion 4)",
      "the lobby room ran on build B after 61000 ms, not within 60000 ms (assertion 4)",
    ]);
  });

  it("keeps a room in a game on build A when build B has another simVersion (rule 1)", () => {
    const stays = run({
      sameSimVersion: false,
      realtime: { room: "RTRTRT", problems: [], bots: [bot({ moves: 0, migrates: 1, gameMoves: [] })] },
      logs: { a: [], b: [] },
      reachedB: { realtime: null, lobby: 30_000 },
    });
    expect(checkRelease(stays)).toEqual([]);
    expect(checkRelease({ ...stays, reachedB: { realtime: 30_000, lobby: 30_000 } })).toEqual([
      "the realtime room moved to a build of another simVersion (live-compatibility.md rule 1)",
    ]);
  });

  it("finds a room started on build A after the switch, and a joiner who did not get in (assertion 5)", () => {
    const problems = checkRelease(
      run({
        logs: { ...run().logs, a: [...run().logs.a, line({ message: "room created", roomId: "NEWNEW", build: "a1" })] },
        joiner: {
          room: "OTHERS",
          problems: ["bot 1: error room-full"],
          bots: [bot({ migrates: 0, seat: null, status: "not started" })],
        },
      }),
    );
    expect(problems).toEqual([
      "joiner: bot 1: error room-full",
      "build A created room NEWNEW after the switch (assertion 5)",
      "the joiner joined OTHERS, not RTRTRT (assertion 5)",
      "the joiner got no migrate to the room's build (assertion 5)",
      "the joiner is not started with seat null (assertion 5)",
    ]);
  });

  it("finds an error-level line about either room from either build (assertion 6)", () => {
    const logs = {
      a: [
        ...run().logs.a,
        line({ severity: "ERROR", message: "room record write failed", roomId: "LBLBLB", build: "a1" }),
      ],
      b: [
        ...run().logs.b,
        line({ severity: "ERROR", message: "unrelated", roomId: "ZZZZZZ", build: "b1" }),
        line({ severity: "ERROR", message: "no room" }),
      ],
    };
    expect(checkRelease(run({ logs }))).toEqual([
      'build a1 logged ERROR "room record write failed" for LBLBLB (assertion 6)',
    ]);
  });
});
