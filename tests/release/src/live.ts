// Layer 2 of the protocol N-1 compatibility test (ADR-0011 → Protocol N-1 compatibility test), on
// the same two builds as Form A, after it: pure checks over what `form-a.ts` saw.
//   1. An A client on B's servers gets `welcome` and plays 30 s.
//   2. A B client on A's servers plays, or, when A and B share no protocol version (clients offer N
//      and N-1), ends at once with A's `reject` (no crash, no hang). The web client's localized
//      message for it is tested in `apps/web/src/room/state.test.ts` (`live-compatibility.md` rule 3).
//   In checks 1, 2 and 4, bots whose game runs on the other build's realtime pool, when the builds'
//   simVersions differ, end `outdated`: they refuse the snapshots and neither crash nor hang.
//   3. A restores a room snapshot written by B (the manifest rolls back to A while B runs a game).
//      B restoring one written by A is Form A itself. Across simVersions the game stays on B.
//   4. The start hand-off works across builds: B standard → A realtime and A standard → B realtime.
import { negotiateProtocol } from "@pet-game/room-protocol";
import { OUTDATED } from "@pet-game/bots/run";
import type { BotRun, LogLine } from "./check.ts";

const MOVED = "room moved to the manifest's build";
const RESUMED = "game resumed at its safe point";

export interface LiveRun {
  /** Check 1: build A's bots CLI against B's standard pool; its exit code and the problems it printed. */
  readonly oldClient: { readonly exitCode: number | null; readonly problems: readonly string[] };
  /** Check 2: B's bots against A's standard pool once A serves again, and both builds' protocol versions. */
  readonly newClient: BotRun;
  readonly protocol: { readonly a: number; readonly b: number };
  /** Check 3: a game on B when the manifest rolled back to A; when its record named A's realtime build (ms after the rollback). */
  readonly rollback: BotRun & { readonly reachedA: number | null };
  /** Check 4: a realtime room started through each standard pool, and the build its record named in the game. */
  readonly crossPool: readonly (BotRun & {
    readonly name: string;
    /** Whose realtime pool runs the game; the bots are always B's. */
    readonly realtime: "a" | "b";
    readonly build: string | null;
    readonly expected: string;
  })[];
  readonly logs: { readonly a: readonly LogLine[]; readonly b: readonly LogLine[] };
  /** Whether both builds name the probe's simVersion as the same: only then may a game move between them. */
  readonly sameSimVersion: boolean;
  readonly deadlineMs: number;
  readonly maxResumeGapMs: number;
}

/** Check 3 when both builds share the game's simVersion: A resumed the game where B froze it. */
function checkRollback(run: LiveRun, moved: LogLine | undefined): string[] {
  const problems: string[] = [];
  const { rollback } = run;
  if (rollback.reachedA === null || rollback.reachedA > run.deadlineMs)
    problems.push(
      `the rolled-back game ran on build A ${rollback.reachedA === null ? "never" : `after ${rollback.reachedA} ms`}, not within ${run.deadlineMs} ms (N-1 check 3)`,
    );
  const resumed = run.logs.a.find((l) => l.message === RESUMED && l.roomId === rollback.room);
  // B logs the state hash it froze; A logs it when it carries the hash itself (any base after #142 part 2).
  const sameHash = resumed?.hash === undefined || resumed.hash === moved?.hash;
  if (moved?.tick === undefined || resumed?.tick !== moved.tick || !sameHash)
    problems.push(
      `build A resumed ${rollback.room} at ${JSON.stringify({ tick: resumed?.tick, hash: resumed?.hash })}, not where build B froze it, ${JSON.stringify({ tick: moved?.tick, hash: moved?.hash })} (N-1 check 3)`,
    );
  rollback.bots.forEach((bot, i) => {
    const who = `rollback bot ${i + 1}`;
    if (bot.moves !== 1 || bot.migrates !== 2)
      problems.push(`${who} moved ${bot.moves} times with ${bot.migrates} migrates, not 1 and 2 (N-1 check 3)`);
    if (bot.maxResumeGapMs === null || bot.maxResumeGapMs > run.maxResumeGapMs)
      problems.push(
        `${who} resumed after ${String(bot.maxResumeGapMs)} ms, over ${run.maxResumeGapMs} ms (N-1 check 3)`,
      );
    const [move] = bot.gameMoves;
    if (move?.before?.tick !== moved?.tick || (moved?.hash !== undefined && move?.before?.hash !== moved.hash))
      problems.push(
        `${who} last saw ${JSON.stringify(move?.before ?? null)} on build B, not the safe point (N-1 check 3)`,
      );
  });
  return problems;
}

/** Whether a run's only problems are bots refusing a room on another simVersion (and it has some). */
const outdatedOnly = (problems: readonly string[]) =>
  problems.length > 0 && problems.every((p) => /^bot \d+ /.test(p) && p.endsWith(OUTDATED));

/** Every problem layer 2 found; none: N-1 and N work together both ways. */
export function checkLive(run: LiveRun): string[] {
  const problems: string[] = [];

  // 1. An old client on the new servers.
  if (!run.sameSimVersion) {
    if (run.oldClient.exitCode === null || !outdatedOnly(run.oldClient.problems))
      problems.push(
        `build A's bots on build B (another simVersion) exited with ${String(run.oldClient.exitCode)}, not outdated: ${run.oldClient.problems.join("; ") || "no summary"} (N-1 check 1)`,
      );
  } else if (run.oldClient.exitCode !== 0)
    problems.push(
      `build A's bots on build B exited with ${String(run.oldClient.exitCode)}: ${run.oldClient.problems.join("; ") || "no summary"} (N-1 check 1)`,
    );

  // 2. A new client on the old servers: plays while A and B share a version (each speaks its N and
  // N-1, clients offer both), else ends with A's reject.
  const { a, b } = run.protocol;
  const shared = negotiateProtocol({ min: Math.max(1, b - 1), max: b }, { min: Math.max(1, a - 1), max: a }) !== null;
  if (shared && !run.sameSimVersion) {
    if (!outdatedOnly(run.newClient.problems))
      problems.push(
        `build B's bots on build A (another simVersion) did not end outdated: ${run.newClient.problems.join("; ") || "they played"} (N-1 check 2)`,
      );
  } else if (shared)
    problems.push(...run.newClient.problems.map((p) => `build B's bots on build A: ${p} (N-1 check 2)`));
  else if (!run.newClient.problems.some((p) => p.includes("rejected protocol-unsupported")))
    problems.push(
      `build B (protocol ${b}) on build A (protocol ${a}) did not end with a reject: ${run.newClient.problems.join("; ") || "it played"} (N-1 check 2)`,
    );

  // 3. A restores B's snapshot: the bots moved once, at the tick B froze and A resumed. When the
  // builds' simVersions differ, A cannot read it: the game stays on B until it ends (rule 1).
  const rollback = run.rollback;
  problems.push(...rollback.problems.map((p) => `rollback: ${p} (N-1 check 3)`));
  const moved = run.logs.b.find((l) => l.message === MOVED && l.roomId === rollback.room);
  if (run.sameSimVersion) problems.push(...checkRollback(run, moved));
  else {
    if (rollback.reachedA !== null || moved !== undefined)
      problems.push(
        `the rolled-back game moved to build A of another simVersion (live-compatibility.md rule 1; N-1 check 3)`,
      );
    rollback.bots.forEach((bot, i) => {
      if (bot.moves !== 0 || bot.migrates !== 1)
        problems.push(
          `rollback bot ${i + 1} moved ${bot.moves} times with ${bot.migrates} migrates, not 0 and 1 (N-1 check 3)`,
        );
    });
  }

  // 4. The start hand-off across builds.
  for (const room of run.crossPool) {
    if (room.realtime === "a" && !run.sameSimVersion) {
      if (!outdatedOnly(room.problems))
        problems.push(
          `${room.name} (another simVersion): the bots did not end outdated: ${room.problems.join("; ") || "they played"} (N-1 check 4)`,
        );
    } else problems.push(...room.problems.map((p) => `${room.name}: ${p} (N-1 check 4)`));
    if (room.build !== room.expected)
      problems.push(`${room.name}: the game ran on ${String(room.build)}, not ${room.expected} (N-1 check 4)`);
  }

  // No error-level line about these rooms from either build.
  const rooms = [run.newClient.room, rollback.room, ...run.crossPool.map((r) => r.room)];
  for (const line of [...run.logs.a, ...run.logs.b])
    if (
      (line.severity === "ERROR" || line.severity === "CRITICAL") &&
      line.roomId !== undefined &&
      rooms.includes(line.roomId)
    )
      problems.push(`build ${String(line.build)} logged ${line.severity} "${line.message}" for ${line.roomId} (N-1)`);
  return problems;
}
