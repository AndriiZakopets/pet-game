// The assertions of the deploy-during-game test (ADR-0011 → Deploy-during-game test, assertions
// 1–6), pure: `form-a.ts` runs the builds and the bots and hands what it saw to `checkRelease`,
// which returns every problem it finds (none: the release kept every game).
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
  /** The eighth player, who joined the realtime room after the switch. */
  readonly joiner: BotRun;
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

const MOVED = "room moved to the manifest's build";
const RESUMED = "game resumed at its safe point";

function at(line: LogLine): number {
  return Date.parse(line.time);
}

/** Assertions 1 and 2 for one group of bots that were in the room before the switch. */
function checkPlayers(name: string, run: BotRun, moves: number, migrates: number, maxGapMs: number): string[] {
  const problems = run.problems.map((p) => `${name}: ${p}`);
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
  const rooms = [run.realtime.room, run.lobby.room];
  const realtimeMoves = run.sameSimVersion ? 1 : 0;
  const problems = [
    // The realtime bots followed the start hand-off, then the move.
    ...checkPlayers("realtime", run.realtime, realtimeMoves, 1 + realtimeMoves, run.maxResumeGapMs),
    ...checkPlayers("lobby", run.lobby, 1, 1, run.maxResumeGapMs),
    ...run.joiner.problems.map((p) => `joiner: ${p}`),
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

  // Assertion 5: no room starts on A after the switch; the joiner got `migrate` and plays in the room.
  for (const line of run.logs.a)
    if (line.message === "room created" && at(line) >= run.switchedAt)
      problems.push(`build A created room ${String(line.roomId)} after the switch (assertion 5)`);
  if (run.joiner.room !== run.realtime.room)
    problems.push(`the joiner joined ${run.joiner.room}, not ${run.realtime.room} (assertion 5)`);
  for (const bot of run.joiner.bots) {
    if (bot.migrates < 1) problems.push("the joiner got no migrate to the room's build (assertion 5)");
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
