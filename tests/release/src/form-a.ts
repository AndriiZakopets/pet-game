// The deploy-during-game test, Form A (ADR-0011 → Deploy-during-game test; `pnpm test:release`, CI
// `compat`): build A (the base: `--base=<commit>`, default the merge base with origin/main) runs from
// its own git worktree and build B from this checkout, both pools of each on localhost, sharing one
// file room store and one release manifest file. Bots play a probe-realtime room (7, handed off to
// A's realtime pool) and wait in a probe-event lobby (4) on A; B starts dark as the manifest's
// candidate; the manifest switches to B; an eighth player joins the realtime room during the drain;
// both rooms must reach B within 60 s, and the bots play 10 s more. `checkRelease` (check.ts) holds
// the assertions. The report goes to stdout as JSON; the exit code is 1 when anything failed.
//
// Shell only: processes, files, git and timers. No Docker, Java or cloud credentials; WebSocket game
// channel (`--no-webrtc`), so the bots read every snapshot. Logs and the report stay in the run
// directory it prints (`--keep` keeps it after a pass too).
import { type ChildProcess, execFileSync, execSync, spawn } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { DEFAULT_ARGS } from "@pet-game/bots/args";
import { type RunSummary, runBots } from "@pet-game/bots/run";
import { probeRealtimeGame } from "@pet-game/probe-definition";
import { probeEvent, probeRealtime } from "@pet-game/probe-manifest";
import type { Release, ReleaseManifest } from "@pet-game/release-manifest";
import { fileRoomStore } from "@pet-game/room-server";
import { type BotRun, type LogLine, checkRelease } from "./check.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const DEADLINE_MS = 60_000;
const PLAY_AFTER_MS = 10_000;
const MAX_RESUME_GAP_MS = 1_000;
const HEALTH_TIMEOUT_MS = 30_000;

const args = new Map(
  process.argv.slice(2).flatMap((arg) => {
    const match = /^--([a-z]+)(?:=(.*))?$/.exec(arg);
    return match?.[1] === undefined ? [] : [[match[1], match[2] ?? "true"] as const];
  }),
);

function git(...gitArgs: string[]): string {
  return execFileSync("git", gitArgs, { cwd: ROOT, encoding: "utf8" }).trim();
}

const log = (line: string) => process.stderr.write(`[form-a] ${line}\n`);

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, "127.0.0.1", done));
  const address = probe.address();
  await new Promise<void>((done) => probe.close(() => done()));
  if (address === null || typeof address === "string") throw new Error("no free port");
  return address.port;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

interface Server {
  readonly url: string;
  readonly process: ChildProcess;
}

/** A room server's JSON log line; `null` for anything else (a crash's stack trace stays in the file only). */
function logLine(text: string): LogLine | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const fields = new Map<string, unknown>(Object.entries(parsed));
  const [severity, time, message, build, roomId, tick, hash] = [
    "severity",
    "time",
    "message",
    "build",
    "roomId",
    "tick",
    "hash",
  ].map((key) => fields.get(key));
  if (typeof severity !== "string" || typeof time !== "string" || typeof message !== "string") return null;
  return {
    severity,
    time,
    message,
    ...(typeof build === "string" ? { build } : {}),
    ...(typeof roomId === "string" ? { roomId } : {}),
    ...(typeof tick === "number" ? { tick } : {}),
    ...(typeof hash === "number" ? { hash } : {}),
  };
}

/** Starts one room server of a build from its checkout; its JSON log lines go to `logs`. */
async function startServer(
  checkout: string,
  app: "room-server-standard" | "room-server-realtime",
  port: number,
  env: Record<string, string>,
  logs: LogLine[],
  logFile: string,
): Promise<Server> {
  const url = `http://127.0.0.1:${port}`;
  const flags = app === "room-server-realtime" ? ["--relaxed-limits", "--no-webrtc"] : ["--relaxed-limits"];
  const child = spawn(process.execPath, [join("apps", app, "src", "main.ts"), ...flags], {
    cwd: checkout,
    env: { ...process.env, PORT: String(port), PUBLIC_URL: url, LINEAGE: "ci", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on("line", (text) => {
      appendFileSync(logFile, `${text}\n`);
      const line = logLine(text);
      if (line !== null) logs.push(line);
    });
  }
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`${app} in ${checkout} exited with ${child.exitCode}; see ${logFile}`);
    try {
      if ((await fetch(`${url}/health`)).ok) return { url, process: child };
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error(`${app} in ${checkout} did not answer /health; see ${logFile}`);
    await sleep(200);
  }
}

/** The probe's `simVersion` in a checkout (its core is the source of truth). */
function simVersionOf(checkout: string): number {
  const out = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'import { SIM_VERSION } from "./games/probe/core/src/squares.ts"; console.log(SIM_VERSION);',
    ],
    { cwd: checkout, encoding: "utf8" },
  );
  return Number(out.trim());
}

/** One build of a pool in the manifest; `simVersions`: the probe-realtime one, realtime pool only. */
function release(commit: string, build: string, url: string, simVersions?: number): Release {
  return {
    commit,
    build,
    url,
    ...(simVersions === undefined ? {} : { simVersions: { [probeRealtime.id]: simVersions } }),
  };
}

function botRun(summary: RunSummary): BotRun {
  return { room: summary.room, problems: summary.problems, bots: summary.bots };
}

async function main(): Promise<number> {
  const head = git("rev-parse", "HEAD");
  const base = git("rev-parse", args.get("base") ?? git("merge-base", "origin/main", "HEAD"));
  const dir = mkdtempSync(join(tmpdir(), "form-a-"));
  log(`build A: ${base}; build B: ${head} (this checkout); run directory ${dir}`);

  const checkoutA = join(dir, "build-a");
  git("worktree", "add", "--detach", checkoutA, base);
  const processes: ChildProcess[] = [];
  let passed = false;
  try {
    log("installing build A's dependencies");
    execSync("pnpm install --frozen-lockfile --prefer-offline", {
      cwd: checkoutA,
      stdio: ["ignore", "ignore", "inherit"],
    });

    const storeDir = join(dir, "rooms");
    const manifestFile = join(dir, "manifest.json");
    const store = fileRoomStore(storeDir);
    const simVersion = { a: simVersionOf(checkoutA), b: simVersionOf(ROOT) };
    const write = (manifest: ReleaseManifest) => writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
    const common = { ROOM_STORE: "file", ROOM_STORE_DIR: storeDir, MANIFEST_URL: manifestFile, IN_GAME_MOVES: "1" };
    const logs = { a: [] as LogLine[], b: [] as LogLine[] };

    // Build A, the release N, serves both pools.
    const rtA = await startServer(
      checkoutA,
      "room-server-realtime",
      await freePort(),
      { ...common, BUILD: "ra1" },
      logs.a,
      join(dir, "a-realtime.log"),
    );
    processes.push(rtA.process);
    const stdA = await startServer(
      checkoutA,
      "room-server-standard",
      await freePort(),
      { ...common, BUILD: "a1", REALTIME_URL: rtA.url },
      logs.a,
      join(dir, "a-standard.log"),
    );
    processes.push(stdA.process);
    const current = {
      "room-server-standard": release(base, "a1", stdA.url),
      "room-server-realtime": release(base, "ra1", rtA.url, simVersion.a),
    };
    write({ version: 1, lineage: "ci", commit: base, deployables: current });

    // The bots: a game on A's realtime pool and a lobby on A's standard pool, until stopped.
    const stop = new AbortController();
    const playing = { realtime: Promise.withResolvers<void>(), lobby: Promise.withResolvers<void>() };
    const codes = { realtime: "", lobby: "" };
    const room = (which: "realtime" | "lobby") => (line: string) => {
      const code = /^room ([A-Z0-9-]+):/.exec(line)?.[1];
      if (code !== undefined) {
        codes[which] = code;
        log(`${which} room ${code}`);
      }
      if (line.startsWith("playing")) playing[which].resolve();
    };
    const bots = { ...DEFAULT_ARGS, url: stdA.url, durationMs: 0, transport: "websocket" as const };
    const realtimeRun = runBots({ ...bots, game: probeRealtime.id, players: 7, seed: 7 }, probeRealtimeGame, {
      log: room("realtime"),
      signal: stop.signal,
    });
    const lobbyRun = runBots({ ...bots, game: probeEvent.id, players: 4, seed: 4 }, probeRealtimeGame, {
      log: room("lobby"),
      signal: stop.signal,
      lobby: true,
    });
    const started = await Promise.race([
      Promise.all([playing.realtime.promise, playing.lobby.promise]).then(() => true),
      Promise.all([realtimeRun, lobbyRun]).then(() => false), // a run ended before it played
      sleep(30_000).then(() => false),
    ]);
    if (!started) throw new Error("the bots did not start playing on build A");
    await sleep(2_000);

    // Build B, the release N+1: deployed dark as the candidate, then the switch.
    const candidate = (deployable: "room-server-standard" | "room-server-realtime", next: Release) => ({
      ...current[deployable],
      candidate: next,
    });
    const port = { standard: await freePort(), realtime: await freePort() };
    const next = {
      "room-server-standard": release(head, "b1", `http://127.0.0.1:${port.standard}`),
      "room-server-realtime": release(head, "rb1", `http://127.0.0.1:${port.realtime}`, simVersion.b),
    };
    // B reads the manifest when it starts: it must find itself there as the candidate, or it drains at once.
    write({
      version: 1,
      lineage: "ci",
      commit: base,
      deployables: {
        "room-server-standard": candidate("room-server-standard", next["room-server-standard"]),
        "room-server-realtime": candidate("room-server-realtime", next["room-server-realtime"]),
      },
    });
    const rtB = await startServer(
      ROOT,
      "room-server-realtime",
      port.realtime,
      { ...common, BUILD: "rb1" },
      logs.b,
      join(dir, "b-realtime.log"),
    );
    processes.push(rtB.process);
    const stdB = await startServer(
      ROOT,
      "room-server-standard",
      port.standard,
      { ...common, BUILD: "b1", REALTIME_URL: rtB.url },
      logs.b,
      join(dir, "b-standard.log"),
    );
    processes.push(stdB.process);
    await sleep(1_000);
    const switchedAt = Date.now();
    write({ version: 1, lineage: "ci", commit: head, deployables: next });
    log("switched the manifest to build B");

    const { realtime: realtimeCode, lobby: lobbyCode } = codes;
    // The eighth player arrives during the drain, through B's standard pool, as a browser would.
    const joinerRun = runBots(
      { ...bots, url: stdB.url, room: realtimeCode, game: probeRealtime.id, players: 1, seed: 8 },
      probeRealtimeGame,
      { log: () => {}, signal: stop.signal },
    );

    const reachedB: { realtime: number | null; lobby: number | null } = { realtime: null, lobby: null };
    const deadline = switchedAt + DEADLINE_MS;
    while (Date.now() < deadline && (reachedB.realtime === null || reachedB.lobby === null)) {
      for (const [which, code, build] of [
        ["realtime", realtimeCode, "rb1"],
        ["lobby", lobbyCode, "b1"],
      ] as const) {
        if (reachedB[which] === null && (await store.get(code))?.location.build === build) {
          reachedB[which] = Date.now() - switchedAt;
          log(`${which} room on build B after ${reachedB[which]} ms`);
        }
      }
      await sleep(100);
    }
    await sleep(PLAY_AFTER_MS);
    stop.abort();
    const [realtime, lobby, joiner] = await Promise.all([realtimeRun, lobbyRun, joinerRun]);
    await sleep(500); // the servers log the bots leaving

    const problems = checkRelease({
      realtime: botRun(realtime),
      lobby: botRun(lobby),
      joiner: botRun(joiner),
      logs,
      switchedAt,
      reachedB,
      sameSimVersion: simVersion.a === simVersion.b,
      deadlineMs: DEADLINE_MS,
      maxResumeGapMs: MAX_RESUME_GAP_MS,
    });
    const report = { base, head, simVersion, reachedB, ok: problems.length === 0, problems, realtime, lobby, joiner };
    writeFileSync(join(dir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(
      `${JSON.stringify({ ...report, realtime: undefined, lobby: undefined, joiner: undefined }, null, 2)}\n`,
    );
    log(problems.length === 0 ? "passed" : `failed: ${problems.length} problems; logs and report in ${dir}`);
    passed = problems.length === 0;
    return passed ? 0 : 1;
  } finally {
    await Promise.all(
      processes.map(async (child) => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const exited = new Promise((done) => child.once("exit", done));
        child.kill();
        await exited;
      }),
    );
    try {
      git("worktree", "remove", "--force", checkoutA);
    } catch {
      // Windows: a file the servers held a moment ago; the directory goes below, then the prune drops the entry
    }
    if (passed && args.get("keep") === undefined) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    else rmSync(checkoutA, { recursive: true, force: true, maxRetries: 5 }); // keep the logs and the report only
    git("worktree", "prune");
  }
}

process.exitCode = await main().catch((error: unknown) => {
  log(String(error instanceof Error ? (error.stack ?? error.message) : error));
  return 1;
});
