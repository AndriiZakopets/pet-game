// The deploy-during-game test, Form A (ADR-0011 → Deploy-during-game test; `pnpm test:release`, CI
// `compat`): build A (the base: `--base=<commit>`, default the merge base with origin/main) runs from
// its own git worktree and build B from this checkout, both pools of each on localhost, sharing one
// file room store and one release manifest file. Bots play a probe-realtime room (7, handed off to
// A's realtime pool) and wait in a probe-event lobby (4) on A; B starts dark as the manifest's
// candidate; the manifest switches to B; once both of A's processes drain, an eighth player joins
// the realtime room and a ninth creates a room through A's standard pool, as a tab still on the old
// release would; every room must reach B within 60 s, and the bots play 10 s more. `checkRelease` (check.ts) holds
// the assertions.
//
// Then live N-1 on the same builds (ADR-0011 → Protocol N-1 compatibility test, layer 2; checks in
// live.ts): build A's own bots CLI plays 30 s on B (during Form A's last 10 s); the manifest rolls
// back to A while B's bots play a game on B, which A must resume from B's room snapshot, and B's
// bots play on A; then each standard pool hands a starting game off to the other build's realtime
// pool. The report goes to stdout as JSON; the exit code is 1 when anything failed (≈ 3 min).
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
import { z } from "zod";
import { BUILD_A, BUILD_B, type BotRun, type LogLine, SIZES, checkRelease, drainedAt } from "./check.ts";
import { checkLive } from "./live.ts";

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
  return execFileSync("git", gitArgs, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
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

type App = "room-server-standard" | "room-server-realtime";

/** Thrown when a server could not listen on its port: another process took it after `freePort`. */
class PortTaken extends Error {}

/** Starts one room server of a build from its checkout; its JSON log lines go to `logs`. */
async function startServer(
  checkout: string,
  app: App,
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
  let portTaken = false;
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on("line", (text) => {
      appendFileSync(logFile, `${text}\n`);
      if (text.includes("EADDRINUSE")) portTaken = true;
      const line = logLine(text);
      if (line !== null) logs.push(line);
    });
  }
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  for (;;) {
    if (child.exitCode !== null) {
      await sleep(100); // the last lines of its output
      const why = `${app} in ${checkout} exited with ${child.exitCode}; see ${logFile}`;
      throw portTaken ? new PortTaken(why) : new Error(why);
    }
    try {
      if ((await fetch(`${url}/health`)).ok) return { url, process: child };
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) {
      child.kill();
      throw new Error(`${app} in ${checkout} did not answer /health; see ${logFile}`);
    }
    await sleep(200);
  }
}

/** Starts a server on a free port, once more on another if a process took the first one meanwhile. */
async function startOnFreePort(start: (port: number) => Promise<Server>): Promise<Server> {
  try {
    return await start(await freePort());
  } catch (error) {
    if (!(error instanceof PortTaken)) throw error;
    log(`${error.message}: port taken, trying another`);
    return start(await freePort());
  }
}

/** A version constant exported by a module of a checkout (each build's own source is the truth). */
function versionIn(checkout: string, module: string, name: string): number {
  const out = execFileSync(
    process.execPath,
    ["--input-type=module", "-e", `import { ${name} } from "./${module}"; console.log(${name});`],
    { cwd: checkout, encoding: "utf8" },
  );
  return Number(out.trim());
}

/** The probe's `simVersion` in a checkout. */
const simVersionOf = (checkout: string) => versionIn(checkout, "games/probe/core/src/squares.ts", "SIM_VERSION");
/** The control channel's protocol version in a checkout. */
const protocolOf = (checkout: string) =>
  versionIn(checkout, "packages/room-protocol/src/messages.ts", "PROTOCOL_VERSION");

const healthSchema = z.looseObject({ draining: z.boolean() });

/** Whether a room server drains now (its `/health`). */
async function draining(url: string): Promise<boolean> {
  return healthSchema.parse(await (await fetch(`${url}/health`)).json()).draining;
}

const summarySchema = z.looseObject({ room: z.string(), problems: z.array(z.string()) });

/**
 * Build A's own bots CLI (its `apps/bots`, from its worktree) playing a realtime room through `url`
 * for `seconds`: an old client against the new servers (N-1 check 1). The child joins `processes`,
 * so the run's `finally` stops it.
 */
async function oldBots(checkout: string, url: string, seconds: number, logFile: string, processes: ChildProcess[]) {
  const child = spawn(
    process.execPath,
    [
      join("apps", "bots", "src", "main.ts"),
      `--url=${url}`,
      "--players=2",
      `--duration=${seconds}`,
      "--transport=websocket",
      "--seed=11",
    ],
    { cwd: checkout, stdio: ["ignore", "pipe", "pipe"] },
  );
  processes.push(child);
  let stdout = "";
  child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
  child.stderr.on("data", (chunk: Buffer) => appendFileSync(logFile, chunk));
  // `error`: the child could not start (or be stopped); it never sends `exit` then.
  const exitCode = await new Promise<number | null>((done) => {
    child.once("exit", (code) => done(code));
    child.once("error", (error) => {
      appendFileSync(logFile, `${String(error)}\n`);
      done(null);
    });
  });
  appendFileSync(logFile, stdout);
  try {
    const summary = summarySchema.parse(JSON.parse(stdout));
    return { exitCode, room: summary.room, problems: summary.problems };
  } catch {
    return { exitCode, room: "", problems: [`no summary on stdout (see ${logFile})`] };
  }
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

/** What a bot run that failed before it reported (an error, not a summary) leaves for the checks. */
function failedRun(result: PromiseSettledResult<RunSummary>, room: string): RunSummary {
  if (result.status === "fulfilled") return result.value;
  const reason = result.reason instanceof Error ? result.reason.message : String(result.reason);
  return { room, ok: false, problems: [`the run failed: ${reason}`], bots: [] };
}

/** Waits until `done` holds or the deadline passes; `true` if it held. */
async function until(deadline: number, done: () => boolean | Promise<boolean>): Promise<boolean> {
  while (Date.now() < deadline) {
    if (await done()) return true;
    await sleep(100);
  }
  return done();
}

async function main(): Promise<number> {
  const head = git("rev-parse", "HEAD");
  const base = git("rev-parse", args.get("base") ?? git("merge-base", "origin/main", "HEAD"));
  const dir = mkdtempSync(join(tmpdir(), "form-a-"));
  log(`build A: ${base}; build B: ${head} (this checkout); run directory ${dir}`);

  const checkoutA = join(dir, "build-a");
  git("worktree", "add", "--detach", checkoutA, base);
  const processes: ChildProcess[] = [];
  // Every bot run, so that any exit stops them (a run that is never stopped plays forever).
  const stop = new AbortController();
  const stopLive = new AbortController();
  const stopCross = new AbortController();
  const runs: Promise<RunSummary>[] = [];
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
    const server = (checkout: string, app: App, build: string, side: "a" | "b", env: Record<string, string> = {}) =>
      startOnFreePort(async (port) => {
        const spawned = await startServer(
          checkout,
          app,
          port,
          { ...common, BUILD: build, ...env },
          logs[side],
          join(dir, `${side}-${app}.log`),
        );
        processes.push(spawned.process);
        return spawned;
      });

    // Build A, the release N, serves both pools.
    const rtA = await server(checkoutA, "room-server-realtime", BUILD_A.realtime, "a");
    const stdA = await server(checkoutA, "room-server-standard", BUILD_A.standard, "a", { REALTIME_URL: rtA.url });
    const current = {
      "room-server-standard": release(base, BUILD_A.standard, stdA.url),
      "room-server-realtime": release(base, BUILD_A.realtime, rtA.url, simVersion.a),
    };
    write({ version: 1, lineage: "ci", commit: base, deployables: current });

    // The bots: a game on A's realtime pool and a lobby on A's standard pool, until stopped.
    const playing = {
      realtime: Promise.withResolvers<void>(),
      lobby: Promise.withResolvers<void>(),
      latecomer: Promise.withResolvers<void>(),
    };
    const codes = { realtime: "", lobby: "", latecomer: "" };
    const room = (which: keyof typeof codes) => (line: string) => {
      const code = /^room ([A-Z0-9-]+):/.exec(line)?.[1];
      if (code !== undefined) {
        codes[which] = code;
        log(`${which} room ${code}`);
      }
      if (line.startsWith("playing")) playing[which].resolve();
    };
    const bots = { ...DEFAULT_ARGS, url: stdA.url, durationMs: 0, transport: "websocket" as const };
    const started = (run: Promise<RunSummary>) => {
      runs.push(run);
      return run;
    };
    const realtimeRun = started(
      runBots({ ...bots, game: probeRealtime.id, players: SIZES.realtime, seed: 7 }, probeRealtimeGame, {
        log: room("realtime"),
        signal: stop.signal,
      }),
    );
    const lobbyRun = started(
      runBots({ ...bots, game: probeEvent.id, players: SIZES.lobby, seed: 4 }, probeRealtimeGame, {
        log: room("lobby"),
        signal: stop.signal,
        lobby: true,
      }),
    );
    const begun = await Promise.race([
      Promise.all([playing.realtime.promise, playing.lobby.promise]).then(() => true),
      Promise.allSettled([realtimeRun, lobbyRun]).then(() => false), // a run ended before it played
      sleep(30_000).then(() => false),
    ]);
    if (!begun) throw new Error("the bots did not start playing on build A");
    await sleep(2_000);

    // Build B, the release N+1: deployed dark as the candidate, then the switch. B reads the manifest
    // when it starts: it must find itself there as the candidate, or it drains at once.
    const next: Record<"room-server-standard" | "room-server-realtime", Release | null> = {
      "room-server-standard": null,
      "room-server-realtime": null,
    };
    const writeCandidates = () =>
      write({
        version: 1,
        lineage: "ci",
        commit: base,
        deployables: {
          "room-server-standard": {
            ...current["room-server-standard"],
            candidate: next["room-server-standard"] ?? undefined,
          },
          "room-server-realtime": {
            ...current["room-server-realtime"],
            candidate: next["room-server-realtime"] ?? undefined,
          },
        },
      });
    const candidate = (app: App, build: string, env: Record<string, string> = {}) =>
      startOnFreePort(async (port) => {
        const url = `http://127.0.0.1:${port}`;
        next[app] = release(head, build, url, app === "room-server-realtime" ? simVersion.b : undefined);
        writeCandidates();
        const spawned = await startServer(
          ROOT,
          app,
          port,
          { ...common, BUILD: build, ...env },
          logs.b,
          join(dir, `b-${app}.log`),
        );
        processes.push(spawned.process);
        return spawned;
      });
    const rtB = await candidate("room-server-realtime", BUILD_B.realtime);
    const stdB = await candidate("room-server-standard", BUILD_B.standard, { REALTIME_URL: rtB.url });
    await sleep(1_000);
    const switchedAt = Date.now();
    const deadline = switchedAt + DEADLINE_MS;
    write({
      version: 1,
      lineage: "ci",
      commit: head,
      deployables: {
        "room-server-standard": release(head, BUILD_B.standard, stdB.url),
        "room-server-realtime": release(head, BUILD_B.realtime, rtB.url, simVersion.b),
      },
    });
    log("switched the manifest to build B");

    // Build A notices at its next manifest poll (every 30 s). Then the eighth player arrives, through
    // B's standard pool as a browser on the new release would, and a ninth creates a room through A's
    // standard pool, as a tab still on the old release would.
    if (!(await until(deadline, () => drainedAt(logs.a) !== null)))
      throw new Error("build A did not drain within the deadline");
    log("build A drains");
    const joinerStartedAt = Date.now();
    const joinerRun = started(
      runBots(
        { ...bots, url: stdB.url, room: codes.realtime, game: probeRealtime.id, players: SIZES.joiner, seed: 8 },
        probeRealtimeGame,
        { log: () => {}, signal: stop.signal },
      ),
    );
    const latecomerRun = started(
      runBots({ ...bots, game: probeEvent.id, players: SIZES.latecomer, seed: 9 }, probeRealtimeGame, {
        log: room("latecomer"),
        signal: stop.signal,
        lobby: true,
      }),
    );

    const targets = [
      ["realtime", BUILD_B.realtime],
      ["lobby", BUILD_B.standard],
      ["latecomer", BUILD_B.standard],
    ] as const;
    const reachedB: Record<(typeof targets)[number][0], number | null> = {
      realtime: null,
      lobby: null,
      latecomer: null,
    };
    await until(deadline, async () => {
      for (const [which, build] of targets)
        if (
          reachedB[which] === null &&
          codes[which] !== "" &&
          (await store.get(codes[which]))?.location.build === build
        ) {
          reachedB[which] = Date.now() - switchedAt;
          log(`${which} room on build B after ${reachedB[which]} ms`);
        }
      return targets.every(([which]) => reachedB[which] !== null);
    });
    // N-1 check 1 runs while Form A's bots play on: build A's bots on B's servers, 30 s.
    const oldClient = oldBots(checkoutA, stdB.url, 30, join(dir, "a-bots.log"), processes);
    await sleep(PLAY_AFTER_MS);
    stop.abort();
    const [realtime, lobby, joiner, latecomer] = (
      await Promise.allSettled([realtimeRun, lobbyRun, joinerRun, latecomerRun])
    ).map((result, i) => failedRun(result, [codes.realtime, codes.lobby, codes.realtime, codes.latecomer][i] ?? ""));
    if (realtime === undefined || lobby === undefined || joiner === undefined || latecomer === undefined)
      throw new Error("a bot run is missing");
    await sleep(500); // the servers log the bots leaving
    const formA = checkRelease({
      realtime: botRun(realtime),
      lobby: botRun(lobby),
      joiner: botRun(joiner),
      joinerStartedAt,
      latecomer: { ...botRun(latecomer), build: (await store.get(codes.latecomer))?.location.build ?? null },
      logs,
      switchedAt,
      reachedB: { realtime: reachedB.realtime, lobby: reachedB.lobby },
      sameSimVersion: simVersion.a === simVersion.b,
      deadlineMs: DEADLINE_MS,
      maxResumeGapMs: MAX_RESUME_GAP_MS,
    });
    log(`Form A: ${formA.length === 0 ? "passed" : `${formA.length} problems`}; N-1 checks next`);

    // N-1 check 3: a game on B when the manifest rolls back to A; A must resume B's room snapshot.
    const manifestOf = (standard: Release, realtimeRelease: Release, commit: string) =>
      write({
        version: 1,
        lineage: "ci",
        commit,
        deployables: { "room-server-standard": standard, "room-server-realtime": realtimeRelease },
      });
    const releases = {
      a: { standard: current["room-server-standard"], realtime: current["room-server-realtime"] },
      b: {
        standard: release(head, BUILD_B.standard, stdB.url),
        realtime: release(head, BUILD_B.realtime, rtB.url, simVersion.b),
      },
    };
    const live = { ...bots, url: stdB.url, game: probeRealtime.id, players: 2 };
    const rollbackPlaying = Promise.withResolvers<void>();
    const rollbackCode = Promise.withResolvers<string>();
    const rollbackRun = started(
      runBots({ ...live, seed: 12 }, probeRealtimeGame, {
        log: (line) => {
          const code = /^room ([A-Z0-9-]+):/.exec(line)?.[1];
          if (code !== undefined) rollbackCode.resolve(code);
          if (line.startsWith("playing")) rollbackPlaying.resolve();
        },
        signal: stopLive.signal,
      }),
    );
    const rollbackRoom = await Promise.race([
      Promise.all([rollbackPlaying.promise, rollbackCode.promise]).then(([, code]) => code),
      rollbackRun.then(
        () => null,
        () => null,
      ), // the run ended before it played
      sleep(30_000).then(() => null),
    ]);
    if (rollbackRoom === null) throw new Error("build B's bots did not start the game to roll back");
    // Check 1 ends first: its old client must play on B, not be caught in the rollback.
    const oldClientRun = await oldClient;
    await sleep(2_000);
    const rolledBackAt = Date.now();
    manifestOf(releases.a.standard, releases.a.realtime, base);
    log(`rolled the manifest back to build A (room ${rollbackRoom} plays on B)`);
    // N-1 check 2 once A serves again: B's bots on A's servers, 10 s.
    const rollbackDeadline = rolledBackAt + DEADLINE_MS;
    if (!(await until(rollbackDeadline, async () => !(await draining(stdA.url)))))
      throw new Error("build A's standard pool still drains after the rollback");
    const newClient = runBots({ ...live, url: stdA.url, durationMs: PLAY_AFTER_MS, seed: 14 }, probeRealtimeGame, {
      log: () => {},
      signal: stopLive.signal,
    }).catch((error: unknown) => failedRun({ status: "rejected", reason: error }, ""));
    let reachedA: number | null = null;
    const toA = async () => {
      if ((await store.get(rollbackRoom))?.location.build === BUILD_A.realtime) reachedA = Date.now() - rolledBackAt;
      return reachedA !== null;
    };
    if (simVersion.a === simVersion.b) await until(rollbackDeadline, toA);
    else {
      // A cannot read B's snapshot: the game must stay on B. Give B its poll and a safe point to (wrongly) move.
      await until(rollbackDeadline, () => draining(rtB.url));
      await until(Date.now() + 10_000, toA);
    }
    log(`rolled-back game on build A after ${String(reachedA)} ms`);
    await sleep(PLAY_AFTER_MS);
    stopLive.abort();
    const [rollback, newClientRun] = await Promise.all([
      rollbackRun.catch((error: unknown) => failedRun({ status: "rejected", reason: error }, rollbackRoom)),
      newClient,
    ]);

    // N-1 check 4: the start hand-off from each build's standard pool to the other's realtime pool.
    const crossPool: (BotRun & { name: string; realtime: "a" | "b"; build: string | null; expected: string })[] = [];
    for (const [name, from, to, ready] of [
      [
        "B standard → A realtime",
        stdB.url,
        releases.a.realtime,
        async () => !(await draining(stdB.url)) && (await draining(stdA.url)),
      ],
      [
        "A standard → B realtime",
        stdA.url,
        releases.b.realtime,
        async () =>
          !(await draining(stdA.url)) &&
          (await draining(stdB.url)) &&
          !(await draining(rtB.url)) &&
          (await draining(rtA.url)),
      ],
    ] as const) {
      const standard = from === stdB.url ? releases.b.standard : releases.a.standard;
      manifestOf(standard, to, head);
      if (!(await until(Date.now() + DEADLINE_MS, ready)))
        throw new Error(`${name}: the builds did not take the manifest`);
      const crossRun = await runBots(
        { ...live, url: from, durationMs: PLAY_AFTER_MS, seed: 15 + crossPool.length },
        probeRealtimeGame,
        { log: () => {}, signal: stopCross.signal },
      ).catch((error: unknown) => failedRun({ status: "rejected", reason: error }, ""));
      const build = crossRun.room === "" ? null : ((await store.get(crossRun.room))?.location.build ?? null);
      log(`${name}: room ${crossRun.room} ran on ${String(build)}`);
      crossPool.push({
        name,
        ...botRun(crossRun),
        realtime: to === releases.a.realtime ? "a" : "b",
        build,
        expected: to.build,
      });
    }
    await sleep(500);

    const n1 = checkLive({
      oldClient: { exitCode: oldClientRun.exitCode, problems: oldClientRun.problems },
      newClient: botRun(newClientRun),
      protocol: { a: protocolOf(checkoutA), b: protocolOf(ROOT) },
      rollback: { ...botRun(rollback), reachedA },
      crossPool,
      logs,
      sameSimVersion: simVersion.a === simVersion.b,
      deadlineMs: DEADLINE_MS,
      maxResumeGapMs: MAX_RESUME_GAP_MS,
    });
    const problems = [...formA, ...n1];
    const summary = { base, head, simVersion, reachedB, reachedA, ok: problems.length === 0, problems };
    const report = {
      ...summary,
      realtime,
      lobby,
      joiner,
      latecomer,
      oldClient: oldClientRun,
      newClient: newClientRun,
      rollback,
      crossPool,
    };
    writeFileSync(join(dir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    log(problems.length === 0 ? "passed" : `failed: ${problems.length} problems; logs and report in ${dir}`);
    passed = problems.length === 0;
    return passed ? 0 : 1;
  } finally {
    // Any way out stops the bots first, then the servers, so nothing keeps the process alive.
    stop.abort();
    stopLive.abort();
    stopCross.abort();
    await Promise.allSettled(runs);
    await Promise.all(
      processes.map(async (child) => {
        // No pid: it never started, so no `exit` comes.
        if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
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

const code = await main().catch((error: unknown) => {
  log(String(error instanceof Error ? (error.stack ?? error.message) : error));
  return 1;
});
// Exit now: a socket or timer left by a failed step must not hold the run until the CI timeout.
process.exit(code);
