// The deploy-during-game test, Form B (ADR-0011 → Deploy-during-game test; release.yml → staging):
// the real release is the test. Bots start on staging's current build N, the release command runs
// (scripts/release/release-lineage.sh: deploy dark, smoke, canary, promote), and once it passed,
// every bot must follow its room to the new build B within 5 minutes and keep playing.
//
//   node tests/release/src/form-b.ts -- <release command…>
//
// Parts, from the environment release.yml sets: the realtime room (7 bots in a probe-realtime game,
// handed off to the realtime pool) when REALTIME_IMAGE is set, the lobby (4 bots in a probe-event
// room on the standard pool) when STANDARD_IMAGE is set; each only when staging already runs N for
// its pools. The bots play over the WebSocket game channel, so they read every snapshot.
//
// A failed release exits with its own code: it dropped its candidates (rollback scenario A) and the
// bots are not judged. A passed release with a failed assertion (check.ts → checkStaging) exits 1,
// after the promote: staging runs B, and production is not promoted from this run. Bots that do not
// start on N (the realtime VM did not come up) fail the run as an infrastructure error, after the
// release. The JSON report goes to stdout. Shell: gcloud through scripts/release/deploy.sh.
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

type Part = "realtime" | "lobby";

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

/** One part's bots: where each one is (`onMigrate`), and whether they all started playing. */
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
      log: (line) => {
        log(`${part}: ${line}`);
        if (line.startsWith("playing")) playing.resolve();
      },
      signal: stop,
      startTimeoutMs: START_TIMEOUT_MS,
      lobby: part === "lobby",
      onMigrate: (bot, to) => where.set(bot, { url: to, at: Date.now() }),
    },
  );
  const started = Promise.race([playing.promise.then(() => true), run.then(() => false)]);
  return { where, run, started };
}

/** When every bot of a part had followed a migrate to `target` (ms since the epoch); `null`: not yet. */
function arrivedAt(where: ReadonlyMap<number, { url: string; at: number }>, size: number, target: string) {
  const all = [...where.values()];
  return all.length === size && all.every((w) => w.url === target) ? Math.max(...all.map((w) => w.at)) : null;
}

async function main(command: readonly string[]): Promise<number> {
  const dir = mkdtempSync(join(tmpdir(), "form-b-"));
  const before = manifestNow(dir, "n.json");
  const has = (d: "room-server-standard" | "room-server-realtime") => before?.deployables[d] !== undefined;
  const parts: Part[] = [];
  if ((process.env["STANDARD_IMAGE"] ?? "") !== "" && has("room-server-standard")) parts.push("lobby");
  if ((process.env["REALTIME_IMAGE"] ?? "") !== "" && has("room-server-standard") && has("room-server-realtime"))
    parts.push("realtime");
  if (parts.length === 0) {
    log("no room server in this release that staging already runs: no bots");
    return runRelease(command);
  }

  const mainUrl = deploy("main-url", LINEAGE);
  const stop = new AbortController();
  const running = new Map<Part, ReturnType<typeof startPart>>();
  const problems: string[] = [];
  const playing: Part[] = [];
  for (const part of parts) {
    if (running.size > 0) await sleep(PART_SPACING_MS);
    const started = startPart(part, mainUrl, stop.signal);
    running.set(part, started);
    if (await started.started) playing.push(part);
    else problems.push(`the ${part} bots did not start playing on staging's N (infrastructure)`);
  }
  log(`bots playing on N: ${parts.join(", ")}; releasing`);

  const status = await runRelease(command);
  const releasedAt = Date.now();
  if (status !== 0) {
    stop.abort();
    await Promise.allSettled([...running.values()].map((r) => r.run));
    log(`the release failed (exit ${status}); the bots are not judged`);
    return status;
  }

  // Where each part's rooms go now: B's entry in the promoted manifest.
  const after = manifestNow(dir, "b.json");
  const realtimeB = after?.deployables["room-server-realtime"];
  const targets = {
    realtime: parts.includes("realtime") ? (realtimeB?.url ?? null) : null,
    lobby: parts.includes("lobby") ? (after?.deployables["room-server-standard"]?.url ?? null) : null,
  };
  // The realtime room moves only to a B that names its game's simVersion (live-compatibility.md
  // rule 1). The bots learn N's when they play; B's code is this checkout, so B names this one.
  const expectsMove = realtimeB?.simVersions?.[probeRealtime.id] === probeRealtimeGame.simVersion;
  const awaited = playing.filter((part) => part === "lobby" || expectsMove);
  const reached = (part: Part) => {
    const target = targets[part];
    const at = target === null ? null : arrivedAt(running.get(part)?.where ?? new Map(), SIZES[part], target);
    return at === null ? null : Math.max(0, at - releasedAt);
  };
  while (Date.now() < releasedAt + DEADLINE_MS && !awaited.every((part) => reached(part) !== null)) await sleep(1_000);
  const reachedB = { realtime: reached("realtime"), lobby: reached("lobby") };
  log(`on B after the release: ${JSON.stringify(reachedB)}; playing ${PLAY_AFTER_MS / 1_000} s more`);
  await sleep(PLAY_AFTER_MS);
  stop.abort();

  const results = new Map<Part, BotRun>();
  for (const [part, { run }] of running) {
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
  problems.push(...checkStaging(report));
  console.log(JSON.stringify({ ...report, ok: problems.length === 0, problems }, null, 2));
  log(problems.length === 0 ? "passed" : `failed: ${problems.length} problems`);
  return problems.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  const separator = process.argv.indexOf("--");
  const command = separator === -1 ? [] : process.argv.slice(separator + 1);
  try {
    process.exitCode = await main(command);
  } catch (error) {
    log(error instanceof Error ? (error.stack ?? error.message) : String(error));
    process.exitCode = 1;
  }
  // The bots' sockets are closed; anything left (a timer) must not keep the job waiting.
  process.exit();
}
