// The deploy-during-game test, Form B (ADR-0011 → Deploy-during-game test; release.yml → staging):
// the real release is the test. Bots start on staging's current build N, the release command runs
// (scripts/release/release-lineage.sh: deploy dark, smoke, canary, promote), and once it passed,
// every bot must follow its room to the new build B within 5 minutes and keep playing.
//
//   node tests/release/src/form-b.ts --commit=<sha being released> -- <release command…>
//
// Parts, from the environment release.yml sets: the realtime room (7 bots in a probe-realtime game,
// handed off to the realtime pool) when REALTIME_IMAGE is set, the lobby (4 bots in a probe-event
// room on the standard pool) when STANDARD_IMAGE is set; each only when staging already runs N for
// its pools. The bots play over the WebSocket game channel, so they read every snapshot.
//
// A failed release exits with its own code: it dropped its candidates (rollback scenario A) and the
// bots are not judged. Otherwise each part is judged on its own and records a verdict on its own
// room-server build (form-b-parts.ts → formBSteps, verdictOf):
// - `failed`: an assertion failed (check.ts → checkStaging), after the promote: staging runs B;
// - `unjudged`: the part judged nothing of B. Its bots did not start on N (room creation failed, or
//   the realtime VM did not come up), or N kept the realtime room in its game (stayedOnN: N without
//   in-game moves), where rule 1 is still checked and a failure there is `failed`;
// - `passed`: the hold on that build lifts.
// Before anything else every build is held as `unjudged` (fail closed: a run that dies keeps them
// held). The job fails unless every part passed. `promotable` refuses production while a held build
// is one staging runs. A release Form B skips (no room server in it, or none on staging yet)
// records nothing. The JSON report goes to stdout. Shell: gcloud through scripts/release/deploy.sh
// (DEPLOY_SH: a stub). Decisions without staging: form-b-parts.ts.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_ARGS } from "@pet-game/bots/args";
import { type RunSummary, runBots } from "@pet-game/bots/run";
import { probeRealtimeGame } from "@pet-game/probe-definition";
import { probeEvent, probeRealtime } from "@pet-game/probe-manifest";
import { type ReleaseManifest, parseManifest } from "@pet-game/release-manifest";
import { type BotRun, SIZES, type StagingRun, checkStaging } from "./check.ts";
import {
  type Judgement,
  type Part,
  type Verdict,
  arrivedAt,
  expectsMove,
  formBSteps,
  partBuilds,
  partsOf,
  startParts,
  stayedOnN,
  verdictOf,
} from "./form-b-parts.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const LINEAGE = "staging";
const DEADLINE_MS = 300_000;
const PLAY_AFTER_MS = 10_000;
const MAX_RESUME_GAP_MS = 2_000;
/** The realtime room starts once the standard pool has started the VM, which may be stopped. */
const START_TIMEOUT_MS = 240_000;
/**
 * Between the parts' starts: staging keeps the standard pool's join limit (10 a minute per IP,
 * refilled evenly; packages/room-server/src/limits.ts), and the parts join 4 + 7 times from the runner.
 */
const PART_SPACING_MS = 20_000;

const log = (line: string) => process.stderr.write(`[form-b] ${line}\n`);

function deploy(...args: string[]): string {
  // DEPLOY_SH: a stub for a dry run on localhost, as in release-lineage.test.sh.
  return execFileSync("bash", [process.env["DEPLOY_SH"] ?? join(ROOT, "scripts/release/deploy.sh"), ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

/** Staging's manifest now; `null` before its first release. */
function manifestNow(dir: string, name: string): ReleaseManifest | null {
  const file = join(dir, name);
  return deploy("manifest-get", LINEAGE, file) === "0" ? null : parseManifest(readFileSync(file, "utf8"));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), done()), { once: true });
  });
}

function runRelease(command: readonly string[]): Promise<number> {
  const [file, ...args] = command;
  if (file === undefined) throw new Error("usage: node tests/release/src/form-b.ts -- <release command…>");
  // Its output goes to stderr: stdout carries only the report.
  const child = spawn(file, args, { cwd: ROOT, stdio: ["ignore", 2, 2] });
  return new Promise((done) => {
    child.once("exit", (code, signal) => done(code ?? (signal === null ? 1 : 128)));
    child.once("error", (error) => {
      log(`the release command did not start: ${String(error)}`);
      done(1);
    });
  });
}

function botRun(result: PromiseSettledResult<RunSummary>): BotRun {
  return result.status === "fulfilled"
    ? { room: result.value.room, problems: result.value.problems, bots: result.value.bots }
    : { room: "", problems: [`the bots failed: ${String(result.reason)}`], bots: [] };
}

/** One part's bots, playing until `stop`: where each one is (`onMigrate`), and when they all play. */
function startPart(part: Part, url: string, stop: AbortSignal) {
  const where = new Map<number, { url: string; at: number }>();
  const playing = Promise.withResolvers<void>();
  const run = runBots(
    {
      ...DEFAULT_ARGS,
      url,
      game: part === "realtime" ? probeRealtime.id : probeEvent.id,
      players: SIZES[part],
      durationMs: 0,
      transport: "websocket",
      seed: part === "realtime" ? 7 : 4,
    },
    probeRealtimeGame,
    {
      log: (line) => log(`${part}: ${line}`),
      signal: stop,
      startTimeoutMs: START_TIMEOUT_MS,
      lobby: part === "lobby",
      onMigrate: (bot, to) => where.set(bot, { url: to, at: Date.now() }),
      onPlaying: () => playing.resolve(),
    },
  );
  return { where, run, playing: playing.promise };
}

/** Whether N's realtime build moves rooms in a game, from its `/health` (best effort, for the report). */
async function inGameMovesOf(url: string | undefined): Promise<string> {
  if (url === undefined) return "no N";
  try {
    const body: unknown = await (await fetch(`${url}/health`, { signal: AbortSignal.timeout(5_000) })).json();
    return typeof body === "object" && body !== null && "inGameMoves" in body
      ? String(body.inGameMoves)
      : "not reported";
  } catch (error) {
    return `unknown (${String(error)})`;
  }
}

/** Records `verdict` on the release's builds in staging's manifest (with the generation it read: no lost update). */
function recordVerdict(dir: string, verdict: Verdict, commit: string, builds: readonly string[]): void {
  const file = join(dir, `${verdict}.json`);
  const generation = deploy("manifest-get", LINEAGE, file);
  execFileSync(
    process.execPath,
    [join(ROOT, "scripts/release/manifest.ts"), "form-b", file, verdict, commit, ...builds],
    {
      cwd: ROOT,
      stdio: ["ignore", "inherit", "inherit"],
    },
  );
  deploy("manifest-put", LINEAGE, file, generation);
  log(`recorded on staging's manifest: ${verdict} (${builds.join(", ")})`);
}

async function main(commit: string, command: readonly string[]): Promise<number> {
  const dir = mkdtempSync(join(tmpdir(), "form-b-"));
  const before = manifestNow(dir, "n.json");
  const parts = partsOf(before, {
    standard: process.env["STANDARD_IMAGE"] ?? "",
    realtime: process.env["REALTIME_IMAGE"] ?? "",
  });
  if (parts.length === 0) {
    log("no room server in this release that staging already runs: no bots, nothing recorded");
    return runRelease(command);
  }
  partBuilds(parts, process.env); // every part has a build id before anything is recorded
  const stop = new AbortController();
  let bots: Awaited<ReturnType<typeof startParts<ReturnType<typeof startPart>>>> | undefined;
  let releasedAt = 0;

  return formBSteps({
    parts,
    record: async (verdict, judgedParts) => recordVerdict(dir, verdict, commit, partBuilds(judgedParts, process.env)),
    start: async () => {
      const mainUrl = deploy("main-url", LINEAGE);
      bots = await startParts(
        parts,
        (part) => startPart(part, mainUrl, stop.signal),
        (ms) => sleep(ms),
        PART_SPACING_MS,
      );
      log(`bots playing on N: ${bots.playing.join(", ") || "none"}; releasing`);
    },
    release: async () => {
      const status = await runRelease(command);
      releasedAt = Date.now();
      if (status !== 0) {
        stop.abort();
        await Promise.allSettled([...(bots?.running.values() ?? [])].map((r) => r.run));
        log(`the release failed (exit ${status}); the bots are not judged`);
      }
      return status;
    },
    judge: async () => {
      if (bots === undefined) throw new Error("the bots never started");
      const { running, playing, problems } = bots;
      // Where each part's rooms go now: B's entry in the promoted manifest.
      const after = manifestNow(dir, "b.json");
      const realtimeB = after?.deployables["room-server-realtime"];
      const targets = {
        realtime: parts.includes("realtime") ? (realtimeB?.url ?? null) : null,
        lobby: parts.includes("lobby") ? (after?.deployables["room-server-standard"]?.url ?? null) : null,
      };
      // The realtime room moves only to a B that names its game's simVersion (live-compatibility.md rule 1).
      const moves = expectsMove(before, after, probeRealtime.id, probeRealtimeGame.simVersion);
      const awaited = playing.filter((part) => part === "lobby" || moves);
      const reached = (part: Part) => {
        const target = targets[part];
        const at = target === null ? null : arrivedAt(running.get(part)?.where ?? new Map(), SIZES[part], target);
        return at === null ? null : Math.max(0, at - releasedAt);
      };
      while (Date.now() < releasedAt + DEADLINE_MS && !awaited.every((part) => reached(part) !== null))
        await sleep(1_000);
      const reachedB = { realtime: reached("realtime"), lobby: reached("lobby") };
      log(`on B after the release: ${JSON.stringify(reachedB)}; playing ${PLAY_AFTER_MS / 1_000} s more`);
      await sleep(PLAY_AFTER_MS);
      stop.abort();

      // Only the parts that played on N are judged; the others are in `problems` (not started).
      const results = new Map<Part, BotRun>();
      for (const [part, { run }] of running) {
        if (!playing.includes(part)) {
          await Promise.allSettled([run]);
          continue;
        }
        const [result] = await Promise.allSettled([run]);
        if (result !== undefined) results.set(part, botRun(result));
      }
      const realtime = results.get("realtime") ?? null;
      const played = realtime?.bots[0]?.simVersion ?? null;
      const report: StagingRun = {
        realtime,
        lobby: results.get("lobby") ?? null,
        targets,
        reachedB,
        sameSimVersion: played !== null && realtimeB?.simVersions?.[probeRealtime.id] === played,
        deadlineMs: DEADLINE_MS,
        maxResumeGapMs: MAX_RESUME_GAP_MS,
      };
      // Each part on its own: a verdict per room-server build.
      const judged = new Map<Part, Judgement>();
      for (const part of parts) {
        const run = results.get(part) ?? null;
        if (run === null) {
          const why = problems.find((p) => p.startsWith(`the ${part} bots`)) ?? `the ${part} bots did not play on N`;
          judged.set(part, { notStarted: why, failed: [], untested: null });
          continue;
        }
        const stayed = part === "realtime" && report.sameSimVersion && stayedOnN(run.bots, targets.realtime);
        const own: StagingRun = {
          ...report,
          realtime: part === "realtime" ? run : null,
          lobby: part === "lobby" ? run : null,
          // N kept its room: check rule 1 (it stays and plays on) instead of the move.
          sameSimVersion: stayed ? false : report.sameSimVersion,
        };
        const untested = stayed
          ? `N kept the realtime room in its game, so the move into B is untested (N's /health inGameMoves: ${await inGameMovesOf(before?.deployables["room-server-realtime"]?.url)})`
          : null;
        judged.set(part, { notStarted: null, failed: checkStaging(own), untested });
      }
      const verdicts = Object.fromEntries([...judged].map(([part, j]) => [part, { ...j, verdict: verdictOf(j) }]));
      console.log(JSON.stringify({ ...report, verdicts }, null, 2));
      for (const [part, j] of judged) {
        const notes = [
          ...(j.failed.length > 0 ? [`${j.failed.length} failed assertions`] : []),
          ...(j.notStarted === null ? [] : ["not started on N"]),
          ...(j.untested === null ? [] : ["move untested"]),
        ];
        log(`${part}: ${verdictOf(j)}${notes.length > 0 ? ` (${notes.join("; ")})` : ""}`);
      }
      return judged;
    },
  });
}

if (import.meta.main) {
  const separator = process.argv.indexOf("--");
  const own = separator === -1 ? process.argv.slice(2) : process.argv.slice(2, separator);
  const commit = own.map((arg) => /^--commit=([0-9a-f]{7,40})$/.exec(arg)?.[1]).find((c) => c !== undefined);
  const command = separator === -1 ? [] : process.argv.slice(separator + 1);
  try {
    if (commit === undefined)
      throw new Error("usage: node tests/release/src/form-b.ts --commit=<sha being released> -- <release command…>");
    process.exitCode = await main(commit, command);
  } catch (error) {
    log(error instanceof Error ? (error.stack ?? error.message) : String(error));
    process.exitCode = 1;
  }
  // The bots' sockets are closed; anything left (a timer) must not keep the job waiting.
  process.exit();
}
