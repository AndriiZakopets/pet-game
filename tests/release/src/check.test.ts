// The deploy-during-game assertions on a run that kept every game, and on each way one breaks.
import type { BotSummary } from "@pet-game/bots/run";
import { describe, expect, it } from "vitest";
import { type BotRun, type LogLine, type ReleaseRun, type StagingRun, checkRelease, checkStaging } from "./check.ts";

const SWITCH = Date.UTC(2026, 11, 10, 12);
const iso = (ms: number) => new Date(ms).toISOString();
const SAFE_POINT = { tick: 2_560, hash: 123_456 };

function bot(overrides: Partial<BotSummary> = {}): BotSummary {
  return {
    playerId: "p",
    firstView: null, // run() fills in the bot's own identity in its room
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
    maxResumeGapMs: 120,
    lastMove: null,
    gameMoves: [{ before: SAFE_POINT, firstTickAfter: 2_600 }],
    url: null,
    simVersion: 1,
    errors: [],
    ...overrides,
  };
}

const lobbyBot = (overrides: Partial<BotSummary> = {}) => bot({ migrates: 1, gameMoves: [], ...overrides });

function line(overrides: Partial<LogLine> & Pick<LogLine, "message">): LogLine {
  return { severity: "INFO", time: iso(SWITCH + 1_000), ...overrides };
}

/** `size` bots, seat i each, the first ones with the given overrides. */
function seated(size: number, make: (o?: Partial<BotSummary>) => BotSummary, ...first: Partial<BotSummary>[]) {
  return Array.from({ length: size }, (_, i) => make({ seat: i, firstSeat: i, ...first[i] }));
}

/** Every bot without a room view gets its own identity in the group's room. */
function viewed(group: BotRun): BotRun {
  const bots = group.bots.map((b, i) => {
    const playerId = `${group.room}-${i}`;
    const view = b.firstView ?? { you: playerId, code: group.room };
    return { ...b, playerId, firstView: view, lastView: b.lastView ?? view };
  });
  return { ...group, bots };
}

function run(overrides: Partial<ReleaseRun> = {}): ReleaseRun {
  const base: ReleaseRun = {
    realtime: { room: "RTRTRT", problems: [], bots: seated(7, bot) },
    lobby: { room: "LBLBLB", problems: [], bots: seated(4, lobbyBot) },
    joiner: {
      room: "RTRTRT",
      problems: [],
      bots: [bot({ moves: 0, migrates: 2, gameMoves: [], seat: 7, firstSeat: 7 })],
    },
    joinerStartedAt: SWITCH + 31_000,
    latecomer: { room: "LATELA", problems: [], bots: [lobbyBot({ migrates: 1 })], build: "b1" },
    logs: {
      a: [
        line({ message: "room created", roomId: "RTRTRT", time: iso(SWITCH - 30_000), build: "a1" }),
        line({
          message: "draining: the release manifest names another build",
          time: iso(SWITCH + 29_000),
          build: "a1",
        }),
        line({
          message: "draining: the release manifest names another build",
          time: iso(SWITCH + 30_000),
          build: "ra1",
        }),
        line({ message: "room created", roomId: "LATELA", time: iso(SWITCH + 32_000), build: "a1" }),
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
  return {
    ...base,
    realtime: viewed(base.realtime),
    lobby: viewed(base.lobby),
    joiner: viewed(base.joiner),
    latecomer: { ...viewed(base.latecomer), build: base.latecomer.build },
  };
}

/** Build A's log lines that say its processes drain. */
const drains = () => run().logs.a.filter((l) => l.message.startsWith("draining"));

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
            ...seated(
              7,
              bot,
              { seat: 3 },
              { moves: 2, migrates: 3 },
              { maxResumeGapMs: 1_500 },
              { maxResumeGapMs: null },
              { lastView: { you: "someone-else", code: "RTRTRT" } },
            ),
          ],
        },
      }),
    );
    expect(problems).toEqual([
      "realtime: bot 1: control channel closed: 1006",
      'realtime bot 5 was {"you":"someone-else","code":"RTRTRT"}, not {"you":"RTRTRT-4","code":"RTRTRT"} (assertion 1)',
      "realtime bot 1 changed seat: 0 → 3 (assertion 1)",
      "realtime bot 2 moved 2 times, not 1 (assertion 2)",
      "realtime bot 2 followed 3 migrates, not 2: a disconnect that was no move (assertion 2)",
      "realtime bot 3 resumed after 1500 ms, over 1000 ms (assertion 2)",
      "realtime bot 4 resumed after null ms, over 1000 ms (assertion 2)",
    ]);
    expect(checkRelease(run({ lobby: { room: "LBLBLB", problems: [], bots: seated(3, lobbyBot) } }))).toEqual([
      "lobby: 3 bots, not 4 (assertion 1)",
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
        bots: seated(
          7,
          bot,
          { gameMoves: [{ before: { tick: 2_500, hash: 1 }, firstTickAfter: 2_400 }] },
          { gameMoves: [] },
        ),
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
      a: [...drains(), line({ message: "room moved to the manifest's build", roomId: "RTRTRT", ...tickOnly })],
      b: [line({ message: "game resumed at its safe point", roomId: "RTRTRT", ...tickOnly })],
    };
    expect(checkRelease(run({ logs }))).toEqual([]);
    const apart = run({
      logs,
      realtime: {
        room: "RTRTRT",
        problems: [],
        bots: seated(7, bot, {}, { gameMoves: [{ before: { tick: 2_560, hash: 7 }, firstTickAfter: 2_600 }] }),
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
      realtime: {
        room: "RTRTRT",
        problems: [],
        bots: seated(7, (o) => bot({ moves: 0, migrates: 1, gameMoves: [], ...o })),
      },
      logs: { a: drains(), b: [] },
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
      "the joiner never reached the room's pool (assertion 5)",
      "the joiner is not started with seat null (assertion 5)",
    ]);
  });

  it("needs the joiner during the drain and a room created on draining build A to move to B (assertion 5)", () => {
    expect(checkRelease(run({ joinerStartedAt: SWITCH + 1_000 }))).toEqual([
      "the joiner arrived before build A drained (assertion 5)",
    ]);
    const neverDrained = run().logs.a.filter((l) => l.build !== "ra1" || !l.message.startsWith("draining"));
    expect(checkRelease(run({ logs: { ...run().logs, a: neverDrained } }))).toEqual([
      "build A never logged that both its processes drain (assertion 5)",
    ]);
    const stayed = run({ latecomer: { room: "LATELA", problems: [], bots: [lobbyBot({ migrates: 1 })], build: "a1" } });
    expect(checkRelease(stayed)).toEqual([
      "room LATELA, created on build A after it drained, is on a1, not b1 (assertion 5)",
    ]);
    const unmoved = run({
      latecomer: { room: "LATELA", problems: [], bots: [lobbyBot({ migrates: 0 })], build: "b1" },
    });
    expect(checkRelease(unmoved)).toEqual(["the latecomer got no migrate from draining build A (assertion 5)"]);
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

const RT_B = "https://rt.nonprod.example/staging/b/b2";
const STD_B = "https://b-b2---room-standard.example";

function staging(overrides: Partial<StagingRun> = {}): StagingRun {
  const base: StagingRun = {
    realtime: { room: "RTRTRT", problems: [], bots: seated(7, (o) => bot({ url: RT_B, ...o })) },
    lobby: { room: "LBLBLB", problems: [], bots: seated(4, (o) => lobbyBot({ url: STD_B, ...o })) },
    targets: { realtime: RT_B, lobby: STD_B },
    reachedB: { realtime: 45_000, lobby: 30_000 },
    sameSimVersion: true,
    deadlineMs: 300_000,
    maxResumeGapMs: 2_000,
    ...overrides,
  };
  return {
    ...base,
    realtime: base.realtime === null ? null : viewed(base.realtime),
    lobby: base.lobby === null ? null : viewed(base.lobby),
  };
}

/** A realtime bot still on N: its room did not move in its game. */
const onN = (o?: Partial<BotSummary>) =>
  bot({ url: "https://rt/staging/b/b1", moves: 0, migrates: 1, gameMoves: [], ...o });

describe("checkStaging (Form B)", () => {
  it("passes a release where both rooms moved to B at a safe point and every bot kept playing", () => {
    expect(checkStaging(staging())).toEqual([]);
  });

  it("checks only the parts the release contained", () => {
    expect(checkStaging(staging({ realtime: null, lobby: null }))).toEqual([]);
    expect(checkStaging(staging({ realtime: null, reachedB: { realtime: null, lobby: 30_000 } }))).toEqual([]);
  });

  it("reports a long resume, a room late or never on B, and a bot left on N (assertions 2, 4)", () => {
    const problems = checkStaging(
      staging({
        realtime: {
          room: "RTRTRT",
          problems: [],
          bots: seated(
            7,
            (o) => bot({ url: RT_B, ...o }),
            { maxResumeGapMs: 2_500 },
            { url: "https://rt/staging/b/b1" },
          ),
        },
        reachedB: { realtime: 301_000, lobby: null },
      }),
    );
    expect(problems).toEqual([
      "realtime bot 1 resumed after 2500 ms, over 2000 ms (assertion 2)",
      "the realtime room ran on B after 301000 ms, not within 300000 ms (assertion 4)",
      `realtime bot 2 ended on https://rt/staging/b/b1, not B's ${RT_B} (assertion 4)`,
      "the lobby room ran on B never, not within 300000 ms (assertion 4)",
    ]);
  });

  it("reports bots that disagree on the safe point or went back in ticks (assertion 3)", () => {
    const problems = checkStaging(
      staging({
        realtime: {
          room: "RTRTRT",
          problems: [],
          bots: seated(
            7,
            (o) => bot({ url: RT_B, ...o }),
            {},
            { gameMoves: [{ before: { ...SAFE_POINT, hash: 1 }, firstTickAfter: 2_600 }] },
            { gameMoves: [{ before: SAFE_POINT, firstTickAfter: 2_000 }] },
          ),
        },
      }),
    );
    expect(problems).toEqual([
      `realtime bot 2 last saw {"tick":2560,"hash":1} on N, not {"tick":2560,"hash":123456} as bot 1 did (assertion 3)`,
      "realtime bot 3's first tick on B, 2000, is not after 2560 (assertion 3)",
    ]);
  });

  it("keeps the game on N when B has another simVersion (live-compatibility.md rule 1)", () => {
    const stays = { room: "RTRTRT", problems: [], bots: seated(7, onN) };
    expect(
      checkStaging(staging({ sameSimVersion: false, realtime: stays, reachedB: { realtime: null, lobby: 30_000 } })),
    ).toEqual([]);
    const moved = { room: "RTRTRT", problems: [], bots: seated(7, onN, { url: RT_B }) };
    expect(checkStaging(staging({ sameSimVersion: false, realtime: moved }))).toEqual([
      "the realtime room moved to a build of another simVersion (live-compatibility.md rule 1)",
    ]);
    const frozen = { room: "RTRTRT", problems: [], bots: seated(7, onN, { status: "frozen" }) };
    expect(checkStaging(staging({ sameSimVersion: false, realtime: frozen }))).toEqual([
      "realtime bot 1 ended frozen on N: the room did not play on (rule 1)",
    ]);
  });
});
