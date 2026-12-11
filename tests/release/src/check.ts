// The assertions of the deploy-during-game test (ADR-0011 → Deploy-during-game test, assertions
// 1–6), pure: `form-a.ts` runs the builds and the bots and hands what it saw to `checkRelease`,
// `form-b.ts` (staging) to `checkStaging`; each returns every problem it finds (none: the release
// kept every game).
import type { BotSummary } from "@pet-game/bots/run";

/** One JSON log line of a room server (`packages/room-server/src/log.ts`). */
export interface LogLine {
  readonly severity: string;
  readonly time: string;
  readonly message: string;
  readonly build?: string;
  readonly roomId?: string;
  readonly tick?: number;
  readonly hash?: number;
}

/** What one `runBots` run reported. */
export interface BotRun {
  readonly room: string;
  readonly problems: readonly string[];
  readonly bots: readonly BotSummary[];
}

export interface ReleaseRun {
  /** The probe-realtime room (7 bots, handed off to the realtime pool) and the probe-event lobby (4 bots). */
  readonly realtime: BotRun;
  readonly lobby: BotRun;
  /** The eighth player, who joined the realtime room once build A drained. */
  readonly joiner: BotRun;
  /** When the joiner started (ms since the epoch). */
  readonly joinerStartedAt: number;
  /**
   * A room created through build A's standard pool once it drained, as a tab still on the old release
   * would, with one player in its lobby; `build`: the build its record names at the end.
   */
  readonly latecomer: BotRun & { readonly build: string | null };
  /** Log lines of build A's processes and of build B's. */
  readonly logs: { readonly a: readonly LogLine[]; readonly b: readonly LogLine[] };
  /** When the manifest switched to build B (ms since the epoch). */
  readonly switchedAt: number;
  /** How long after the switch each room's record named build B; `null`: it never did. */
  readonly reachedB: { readonly realtime: number | null; readonly lobby: number | null };
  /** Whether build B names the realtime game's `simVersion` as build A's: only then may the room move in its game. */
  readonly sameSimVersion: boolean;
  /** Assertion 4's deadline (Form A: 60 s) and assertion 2's longest resume gap (Form A: 1 s). */
  readonly deadlineMs: number;
  readonly maxResumeGapMs: number;
}

export const SIZES = { realtime: 7, lobby: 4, joiner: 1, latecomer: 1 } as const;
export const BUILD_B = { standard: "b1", realtime: "rb1" } as const;
export const BUILD_A = { standard: "a1", realtime: "ra1" } as const;
const MOVED = "room moved to the manifest's build";
const DRAINING = "draining: the release manifest names another build";
const RESUMED = "game resumed at its safe point";

function at(line: LogLine): number {
  return Date.parse(line.time);
}

/** When both of build A's processes logged that they drain; `null`: one never did. */
export function drainedAt(logs: readonly LogLine[]): number | null {
  const times = [BUILD_A.standard, BUILD_A.realtime].map((build) =>
    logs.find((l) => l.message === DRAINING && l.build === build),
  );
  return times.every((l) => l !== undefined) ? Math.max(...times.map((l) => at(l))) : null;
}

/** Assertion 1's identity part: the group's size, and every room view naming the bot's own playerId and the room. */
function checkIdentity(name: keyof typeof SIZES, run: BotRun): string[] {
  const problems: string[] = [];
  if (run.bots.length !== SIZES[name])
    problems.push(`${name}: ${run.bots.length} bots, not ${SIZES[name]} (assertion 1)`);
  run.bots.forEach((bot, i) => {
    for (const view of [bot.firstView, bot.lastView])
      if (view?.you !== bot.playerId || view.code !== run.room)
        problems.push(
          `${name} bot ${i + 1} was ${JSON.stringify(view)}, not ${JSON.stringify({ you: bot.playerId, code: run.room })} (assertion 1)`,
        );
  });
  return problems;
}

/** Assertions 1 and 2 for one group of bots that were in the room before the switch. */
function checkPlayers(
  name: "realtime" | "lobby",
  run: BotRun,
  moves: number,
  migrates: number,
  maxGapMs: number,
): string[] {
  const problems = [...run.problems.map((p) => `${name}: ${p}`), ...checkIdentity(name, run)];
  run.bots.forEach((bot, i) => {
    const who = `${name} bot ${i + 1}`;
    if (bot.seat === null || bot.firstSeat !== bot.seat)
      problems.push(`${who} changed seat: ${String(bot.firstSeat)} → ${String(bot.seat)} (assertion 1)`);
    if (bot.moves !== moves) problems.push(`${who} moved ${bot.moves} times, not ${moves} (assertion 2)`);
    if (bot.migrates !== migrates)
      problems.push(
        `${who} followed ${bot.migrates} migrates, not ${migrates}: a disconnect that was no move (assertion 2)`,
      );
    if (moves > 0 && (bot.maxResumeGapMs === null || bot.maxResumeGapMs > maxGapMs))
      problems.push(`${who} resumed after ${String(bot.maxResumeGapMs)} ms, over ${maxGapMs} ms (assertion 2)`);
  });
  return problems;
}

/**
 * Assertion 3: every bot's last tick before the move is the safe point both builds logged, with one
 * state hash. A base build from before the snapshot carried the hash (#142 part 2) logs only the
 * tick; then the bots' hashes at that tick must agree with each other.
 */
function checkContinuity(run: ReleaseRun): string[] {
  const roomId = run.realtime.room;
  const moved = run.logs.a.find((l) => l.message === MOVED && l.roomId === roomId);
  const resumed = run.logs.b.find((l) => l.message === RESUMED && l.roomId === roomId);
  if (moved?.tick === undefined) return [`build A logged no move of ${roomId} with its tick (assertion 3)`];
  if (resumed?.tick !== moved.tick || resumed.hash !== moved.hash)
    return [
      `build B resumed ${roomId} at ${JSON.stringify({ tick: resumed?.tick, hash: resumed?.hash })}, ` +
        `not where build A froze it, ${JSON.stringify({ tick: moved.tick, hash: moved.hash })} (assertion 3)`,
    ];
  const { tick } = moved;
  const hash = moved.hash ?? run.realtime.bots[0]?.gameMoves[0]?.before?.hash;
  const problems: string[] = [];
  run.realtime.bots.forEach((bot, i) => {
    const who = `realtime bot ${i + 1}`;
    const [move] = bot.gameMoves;
    if (move?.before?.tick !== tick || move.before.hash !== hash)
      problems.push(
        `${who} last saw ${JSON.stringify(move?.before ?? null)} on build A, not the safe point ` +
          `${JSON.stringify({ tick, hash })} (assertion 3)`,
      );
    const after = move?.firstTickAfter;
    if (after === null || after === undefined || after <= tick)
      problems.push(`${who}'s first tick on build B, ${String(after)}, is not after ${tick} (assertion 3)`);
  });
  return problems;
}

export function checkRelease(run: ReleaseRun): string[] {
  const rooms = [run.realtime.room, run.lobby.room, run.latecomer.room];
  const realtimeMoves = run.sameSimVersion ? 1 : 0;
  const problems = [
    // The realtime bots followed the start hand-off, then the move.
    ...checkPlayers("realtime", run.realtime, realtimeMoves, 1 + realtimeMoves, run.maxResumeGapMs),
    ...checkPlayers("lobby", run.lobby, 1, 1, run.maxResumeGapMs),
    ...run.joiner.problems.map((p) => `joiner: ${p}`),
    ...checkIdentity("joiner", run.joiner),
    ...run.latecomer.problems.map((p) => `latecomer: ${p}`),
    ...checkIdentity("latecomer", run.latecomer),
  ];
  if (run.sameSimVersion) problems.push(...checkContinuity(run));

  // Assertion 4: both rooms on build B by the deadline (a room in a game of another simVersion stays on A).
  const expected = run.sameSimVersion ? (["realtime", "lobby"] as const) : (["lobby"] as const);
  for (const room of expected) {
    const took = run.reachedB[room];
    if (took === null || took > run.deadlineMs)
      problems.push(
        `the ${room} room ran on build B ${took === null ? "never" : `after ${took} ms`}, not within ${run.deadlineMs} ms (assertion 4)`,
      );
  }
  if (!run.sameSimVersion && run.reachedB.realtime !== null)
    problems.push("the realtime room moved to a build of another simVersion (live-compatibility.md rule 1)");

  // Assertion 5: no room starts on A after the switch. A draining process still answers
  // `POST /api/rooms` (ADR-0007), so a room it creates must move to B on its first join; the joiner
  // arrived during the drain, reached the room's pool (a `migrate` from B's standard pool, which a
  // room in a game always sends, so it proves no drain) and plays in the room.
  const drained = drainedAt(run.logs.a);
  if (drained === null) problems.push("build A never logged that both its processes drain (assertion 5)");
  else if (run.joinerStartedAt < drained) problems.push("the joiner arrived before build A drained (assertion 5)");
  if (run.latecomer.build !== BUILD_B.standard)
    problems.push(
      `room ${run.latecomer.room}, created on build A after it drained, is on ${String(run.latecomer.build)}, not ${BUILD_B.standard} (assertion 5)`,
    );
  // Its player followed the drain's `migrate` from A to B (the latecomer's room is in its lobby: no hand-off).
  for (const bot of run.latecomer.bots)
    if (bot.migrates < 1) problems.push("the latecomer got no migrate from draining build A (assertion 5)");
  for (const line of run.logs.a)
    if (line.message === "room created" && at(line) >= run.switchedAt && line.roomId !== run.latecomer.room)
      problems.push(`build A created room ${String(line.roomId)} after the switch (assertion 5)`);
  if (run.joiner.room !== run.realtime.room)
    problems.push(`the joiner joined ${run.joiner.room}, not ${run.realtime.room} (assertion 5)`);
  for (const bot of run.joiner.bots) {
    if (bot.migrates < 1) problems.push("the joiner never reached the room's pool (assertion 5)");
    if (bot.seat === null || bot.status !== "playing")
      problems.push(`the joiner is ${bot.status} with seat ${String(bot.seat)} (assertion 5)`);
  }

  // Assertion 6: no error-level line about these rooms from either build.
  for (const line of [...run.logs.a, ...run.logs.b])
    if (
      (line.severity === "ERROR" || line.severity === "CRITICAL") &&
      line.roomId !== undefined &&
      rooms.includes(line.roomId)
    )
      problems.push(
        `build ${String(line.build)} logged ${line.severity} "${line.message}" for ${line.roomId} (assertion 6)`,
      );
  return problems;
}

/**
 * What Form B saw on staging (ADR-0011 → Deploy-during-game test, Form B; `form-b.ts`): bots that
 * played on staging's N while `release.yml` released N+1 (B). A part is `null` when the release
 * did not contain its room server, or staging had no N for it yet.
 */
export interface StagingRun {
  /** The probe-realtime room (7 bots, handed off to the realtime pool): the release contains the realtime server. */
  readonly realtime: BotRun | null;
  /** The probe-event lobby (4 bots) on the standard pool: the release contains the standard server. */
  readonly lobby: BotRun | null;
  /** B's URL for each part's pool after the promote (the manifest entry's `url`). */
  readonly targets: { readonly realtime: string | null; readonly lobby: string | null };
  /** How long after the release ended every bot of a part had followed a migrate to its target; `null`: never. */
  readonly reachedB: { readonly realtime: number | null; readonly lobby: number | null };
  /** B names the simVersion the realtime bots played on N: only then may their room move in its game. */
  readonly sameSimVersion: boolean;
  /** Assertion 4's deadline (Form B: 5 minutes) and assertion 2's longest resume gap (Form B: 2 s). */
  readonly deadlineMs: number;
  readonly maxResumeGapMs: number;
}

/** Assertion 3 without server logs: every bot last saw one safe point on N, and B went on after it. */
function checkBotContinuity(run: BotRun): string[] {
  const first = run.bots[0]?.gameMoves[0]?.before ?? null;
  if (first === null) return ["realtime bot 1 saw no tick before the move (assertion 3)"];
  const problems: string[] = [];
  run.bots.forEach((bot, i) => {
    const [move] = bot.gameMoves;
    if (move?.before?.tick !== first.tick || move.before.hash !== first.hash)
      problems.push(
        `realtime bot ${i + 1} last saw ${JSON.stringify(move?.before ?? null)} on N, not ${JSON.stringify(first)} as bot 1 did (assertion 3)`,
      );
    const after = move?.firstTickAfter;
    if (after === null || after === undefined || after <= first.tick)
      problems.push(
        `realtime bot ${i + 1}'s first tick on B, ${String(after)}, is not after ${first.tick} (assertion 3)`,
      );
  });
  return problems;
}

/** Assertion 4 for one part: every bot on B's URL within the deadline. */
function checkOnB(name: "realtime" | "lobby", run: StagingRun, group: BotRun): string[] {
  const problems: string[] = [];
  const took = run.reachedB[name];
  if (took === null || took > run.deadlineMs)
    problems.push(
      `the ${name} room ran on B ${took === null ? "never" : `after ${took} ms`}, not within ${run.deadlineMs} ms (assertion 4)`,
    );
  group.bots.forEach((bot, i) => {
    if (bot.url !== run.targets[name])
      problems.push(
        `${name} bot ${i + 1} ended on ${String(bot.url)}, not B's ${String(run.targets[name])} (assertion 4)`,
      );
  });
  return problems;
}

/** Rule 1 (`live-compatibility.md`): a realtime room B cannot take stays on N and plays on there. */
function checkStayed(run: StagingRun, group: BotRun): string[] {
  if (group.bots.some((b) => b.url === run.targets.realtime))
    return ["the realtime room moved to a build of another simVersion (live-compatibility.md rule 1)"];
  return group.bots.flatMap((bot, i) =>
    bot.status === "playing"
      ? []
      : [`realtime bot ${i + 1} ended ${bot.status} on N: the room did not play on (rule 1)`],
  );
}

/**
 * The rollback drill (ADR-0011 → Rollback drill): a release that failed left the room on N, so the
 * bots kept assertions 1–3 there. No move (assertion 2: the only `migrate` is the realtime room's
 * start hand-off), every bot still on N's URL and, in the realtime room, still playing with its
 * ticks going on (the bots report frames back in time as problems: assertion 3).
 */
export function checkKeptOnN(name: "realtime" | "lobby", group: BotRun, nUrl: string, maxGapMs: number): string[] {
  const problems = checkPlayers(name, group, 0, name === "realtime" ? 1 : 0, maxGapMs);
  group.bots.forEach((bot, i) => {
    if (bot.url !== nUrl) problems.push(`${name} bot ${i + 1} ended on ${String(bot.url)}, not N's ${nUrl}`);
    if (name === "realtime" && bot.status !== "playing")
      problems.push(`${name} bot ${i + 1} ended ${bot.status} on N (assertion 3)`);
  });
  return problems;
}

/** Form B's assertions 1–4 (assertions 5 and 6 need the servers' logs: Form A only). */
export function checkStaging(run: StagingRun): string[] {
  const problems: string[] = [];
  if (run.realtime !== null) {
    const moves = run.sameSimVersion ? 1 : 0;
    // The start hand-off, then the move.
    problems.push(...checkPlayers("realtime", run.realtime, moves, 1 + moves, run.maxResumeGapMs));
    if (run.sameSimVersion)
      problems.push(...checkBotContinuity(run.realtime), ...checkOnB("realtime", run, run.realtime));
    else problems.push(...checkStayed(run, run.realtime));
  }
  if (run.lobby !== null)
    problems.push(...checkPlayers("lobby", run.lobby, 1, 1, run.maxResumeGapMs), ...checkOnB("lobby", run, run.lobby));
  return problems;
}
