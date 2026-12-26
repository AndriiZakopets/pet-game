// Layer 2's checks on a run where N-1 and N worked together, and on each way one breaks.
import { type BotSummary, OUTDATED } from "@pet-game/bots/run";
import { describe, expect, it } from "vitest";
import type { LogLine } from "./check.ts";
import { type LiveRun, checkLive } from "./live.ts";

const AT = "2026-12-10T12:00:00.000Z";

function bot(overrides: Partial<BotSummary> = {}): BotSummary {
  return {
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
    maxResumeGapMs: 100,
    lastMove: null,
    gameMoves: [{ before: { tick: 5_120, hash: 77 }, firstTickAfter: 5_121 }],
    url: null,
    simVersion: 1,
    errors: [],
    ...overrides,
  };
}

const line = (overrides: Partial<LogLine> & Pick<LogLine, "message">): LogLine => ({
  severity: "INFO",
  time: AT,
  ...overrides,
});

function run(overrides: Partial<LiveRun> = {}): LiveRun {
  return {
    oldClient: { exitCode: 0, problems: [] },
    newClient: { room: "NEWCLI", problems: [], bots: [bot({ moves: 0, migrates: 1 })] },
    protocol: { a: 1, b: 1 },
    rollback: { room: "ROLLBK", problems: [], bots: [bot(), bot({ seat: 1, firstSeat: 1 })], reachedA: 28_000 },
    crossPool: [
      {
        name: "B standard → A realtime",
        realtime: "a",
        room: "BTOAAA",
        problems: [],
        bots: [bot()],
        build: "ra1",
        expected: "ra1",
      },
      {
        name: "A standard → B realtime",
        realtime: "b",
        room: "ATOBBB",
        problems: [],
        bots: [bot()],
        build: "rb1",
        expected: "rb1",
      },
    ],
    logs: {
      a: [line({ message: "game resumed at its safe point", roomId: "ROLLBK", build: "ra1", tick: 5_120, hash: 77 })],
      b: [
        line({ message: "room moved to the manifest's build", roomId: "ROLLBK", build: "rb1", tick: 5_120, hash: 77 }),
      ],
    },
    sameSimVersion: true,
    deadlineMs: 60_000,
    maxResumeGapMs: 1_000,
    ...overrides,
  };
}

/** Check 3's problems alone. */
const check3 = (r: LiveRun) => checkLive(r).filter((p) => p.includes("check 3"));

describe("checkLive", () => {
  it("passes when N-1 and N work together both ways", () => {
    expect(checkLive(run())).toEqual([]);
  });

  it("finds an old client that failed on the new servers (check 1)", () => {
    expect(checkLive(run({ oldClient: { exitCode: 1, problems: ["bot 1 has no seat"] } }))).toEqual([
      "build A's bots on build B exited with 1: bot 1 has no seat (N-1 check 1)",
    ]);
    expect(checkLive(run({ oldClient: { exitCode: null, problems: [] } }))).toEqual([
      "build A's bots on build B exited with null: no summary (N-1 check 1)",
    ]);
  });

  it("needs a new client to play on the old servers while they accept its protocol, else to end with their reject (check 2)", () => {
    const failed = { room: "NEWCLI", problems: ["bot 1: error room-not-found"], bots: [] };
    expect(checkLive(run({ newClient: failed }))).toEqual([
      "build B's bots on build A: bot 1: error room-not-found (N-1 check 2)",
    ]);
    const rejected = { room: "NEWCLI", problems: ["bot 1: rejected protocol-unsupported"], bots: [] };
    // B bumped the protocol: its bots offer N-1 too, which A speaks, so they play on A.
    expect(checkLive(run({ protocol: { a: 1, b: 2 } }))).toEqual([]);
    expect(checkLive(run({ protocol: { a: 1, b: 2 }, newClient: rejected }))).toEqual([
      "build B's bots on build A: bot 1: rejected protocol-unsupported (N-1 check 2)",
    ]);
    // Two versions apart: no version in common, so A rejects them.
    expect(checkLive(run({ protocol: { a: 1, b: 3 }, newClient: rejected }))).toEqual([]);
    expect(checkLive(run({ protocol: { a: 1, b: 3 } }))).toEqual([
      "build B (protocol 3) on build A (protocol 1) did not end with a reject: it played (N-1 check 2)",
    ]);
    // A newer than B (a rollback): A still speaks B's version as its N-1.
    expect(checkLive(run({ protocol: { a: 2, b: 1 } }))).toEqual([]);
  });

  it("needs bots on the other build's game to end outdated, not crash or hang, across simVersions (checks 1, 2, 4)", () => {
    const outdated = [`bot 1 ${OUTDATED}`, `bot 2 ${OUTDATED}`];
    const [toA, toB] = run().crossPool;
    if (toA === undefined || toB === undefined) throw new Error("no cross-pool rooms");
    const stays = { ...run().rollback, reachedA: null, bots: [bot({ moves: 0, migrates: 1 })] };
    const across = (overrides: Partial<LiveRun>) =>
      run({ sameSimVersion: false, rollback: stays, logs: { a: [], b: [] }, ...overrides });
    const refused = {
      oldClient: { exitCode: 1, problems: outdated },
      newClient: { room: "NEWCLI", problems: outdated, bots: [bot({ status: "outdated", snapshots: 0 })] },
      crossPool: [{ ...toA, problems: outdated }, toB],
    };
    expect(checkLive(across(refused))).toEqual([]);
    expect(checkLive(across({ ...refused, oldClient: { exitCode: 0, problems: [] } }))).toEqual([
      "build A's bots on build B (another simVersion) exited with 0, not outdated: no summary (N-1 check 1)",
    ]);
    expect(checkLive(across({ ...refused, oldClient: { exitCode: null, problems: outdated } }))).toEqual([
      `build A's bots on build B (another simVersion) exited with null, not outdated: ${outdated.join("; ")} (N-1 check 1)`,
    ]);
    expect(
      checkLive(
        across({ ...refused, newClient: { ...refused.newClient, problems: [...outdated, "bot 3 has no seat"] } }),
      ),
    ).toEqual([
      `build B's bots on build A (another simVersion) did not end outdated: ${outdated.join("; ")}; bot 3 has no seat (N-1 check 2)`,
    ]);
    expect(checkLive(across({ ...refused, crossPool: [toA, toB] }))).toEqual([
      "B standard → A realtime (another simVersion): the bots did not end outdated: they played (N-1 check 4)",
    ]);
    // A's game on B's realtime pool is B's simVersion: B's bots play it.
    expect(
      checkLive(
        across({
          ...refused,
          crossPool: [
            { ...toA, problems: outdated },
            { ...toB, problems: outdated },
          ],
        }),
      ),
    ).toEqual([
      `A standard → B realtime: bot 1 ${OUTDATED} (N-1 check 4)`,
      `A standard → B realtime: bot 2 ${OUTDATED} (N-1 check 4)`,
    ]);
    // No protocol in common: the reject comes first, before any simVersion.
    const rejected = { room: "NEWCLI", problems: ["bot 1: rejected protocol-unsupported"], bots: [] };
    expect(checkLive(across({ ...refused, protocol: { a: 1, b: 3 }, newClient: rejected }))).toEqual([]);
  });

  it("needs build A to resume the game build B froze, in time (check 3)", () => {
    const logs = {
      a: [line({ message: "game resumed at its safe point", roomId: "ROLLBK", tick: 0 })],
      b: run().logs.b,
    };
    expect(
      checkLive(
        run({
          logs,
          rollback: {
            room: "ROLLBK",
            problems: [],
            bots: [bot({ moves: 0, migrates: 1, maxResumeGapMs: null, gameMoves: [] })],
            reachedA: null,
          },
        }),
      ),
    ).toEqual([
      "the rolled-back game ran on build A never, not within 60000 ms (N-1 check 3)",
      'build A resumed ROLLBK at {"tick":0}, not where build B froze it, {"tick":5120,"hash":77} (N-1 check 3)',
      "rollback bot 1 moved 0 times with 1 migrates, not 1 and 2 (N-1 check 3)",
      "rollback bot 1 resumed after null ms, over 1000 ms (N-1 check 3)",
      "rollback bot 1 last saw null on build B, not the safe point (N-1 check 3)",
    ]);
  });

  it("keeps the game on build B when build A has another simVersion (rule 1, check 3)", () => {
    const stays = {
      room: "ROLLBK",
      problems: [],
      bots: [bot({ moves: 0, migrates: 1, gameMoves: [] })],
      reachedA: null,
    };
    // Checks 1, 2 and 4 across simVersions are the test above.
    expect(check3(run({ sameSimVersion: false, rollback: stays, logs: { a: [], b: [] } }))).toEqual([]);
    expect(check3(run({ sameSimVersion: false }))).toEqual([
      "the rolled-back game moved to build A of another simVersion (live-compatibility.md rule 1; N-1 check 3)",
      "rollback bot 1 moved 1 times with 2 migrates, not 0 and 1 (N-1 check 3)",
      "rollback bot 2 moved 1 times with 2 migrates, not 0 and 1 (N-1 check 3)",
    ]);
  });

  it("needs each cross-build start hand-off to reach the other build's realtime pool (check 4)", () => {
    const [toA, toB] = run().crossPool;
    if (toA === undefined || toB === undefined) throw new Error("fixture");
    expect(
      checkLive(
        run({
          crossPool: [
            { ...toA, build: "rb1" },
            { ...toB, problems: ["bot 1 has no seat"] },
          ],
        }),
      ),
    ).toEqual([
      "B standard → A realtime: the game ran on rb1, not ra1 (N-1 check 4)",
      "A standard → B realtime: bot 1 has no seat (N-1 check 4)",
    ]);
  });

  it("finds an error-level line about these rooms", () => {
    const logs = {
      ...run().logs,
      b: [...run().logs.b, line({ severity: "ERROR", message: "boom", roomId: "ATOBBB", build: "b1" })],
    };
    expect(checkLive(run({ logs }))).toEqual(['build b1 logged ERROR "boom" for ATOBBB (N-1)']);
  });
});
