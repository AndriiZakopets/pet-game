// The deploy smoke (docs/runbooks/release-and-rollback.md → stage 2; ADR-0011 → Deploy dark + bot
// smoke): against one standard-pool build, reached by its own URL (a Cloud Run tag URL while it is
// dark), it checks `/health` names the expected build, creates a probe-event room and joins it with
// two players over the control channel; the room record goes through the lineage's store. release.yml
// runs it once as the smoke and repeatedly as the 5-minute staging canary.
//
// The realtime smoke (`runRealtimeSmoke`, staging and production) plays a probe-realtime game with
// the bots (run.ts) through the start hand-off, so a realtime pool that never answers fails the
// release (#197, #198). It starts a new room until the game plays or its time is up: a stopped VM
// boots in about 45 s. A zone without its `rt.` A record (OpenTofu creates it, #198) would also make
// it wait out the NXDOMAIN its resolvers cached (the zone's negative TTL is 300 s).
import { probeRealtimeGame } from "@pet-game/probe-definition";
import { probeRealtime } from "@pet-game/probe-manifest";
import { PROTOCOL_VERSION, type ServerMessage } from "@pet-game/room-protocol";
import { type BotArgs, DEFAULT_ARGS } from "./args.ts";
import { type RunSummary, runBots } from "./run.ts";

export interface SmokeOptions {
  /** The standard pool's build under test, e.g. `https://b-<build>---room-standard-<n>.<region>.run.app`. */
  readonly url: string;
  /** The build `/health` and `welcome` must name; `null` accepts any. */
  readonly build: string | null;
  readonly timeoutMs?: number;
}

export interface SmokeResult {
  readonly ok: boolean;
  readonly room: string | null;
  readonly problems: readonly string[];
}

const GAME = "probe-event";

function isServerMessage(value: unknown): value is ServerMessage {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

/** One player: connects, says hello, joins `code`, and keeps every message it receives. */
class Player {
  readonly messages: ServerMessage[] = [];
  readonly errors: string[] = [];
  private readonly socket: WebSocket;

  constructor(url: string, code: string, index: number) {
    const socket = new WebSocket(`${url.replace(/^http/, "ws")}/ws`);
    this.socket = socket;
    const send = (message: unknown) => socket.send(JSON.stringify(message));
    socket.addEventListener("open", () =>
      send({ type: "hello", protocol: { min: PROTOCOL_VERSION, max: PROTOCOL_VERSION }, build: "smoke" }),
    );
    socket.addEventListener("message", (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      const message: unknown = JSON.parse(event.data);
      if (!isServerMessage(message)) return;
      this.messages.push(message);
      if (message.type === "welcome")
        send({
          type: "join",
          code,
          playerId: crypto.randomUUID(),
          identityToken: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url"),
          nickname: `smoke ${index + 1}`,
        });
      else if (message.type === "error") this.errors.push(`error ${message.reason}`);
      else if (message.type === "removed") this.errors.push(`removed ${message.reason}`);
      else if (message.type === "migrate") this.errors.push(`told to migrate to ${message.url}`);
    });
    socket.addEventListener("error", () => this.errors.push("control channel error"));
  }

  /** The last room view this player received, with its own id. */
  lastRoom() {
    return this.messages.findLast((m) => m.type === "room");
  }

  welcomeBuild(): string | null {
    const welcome = this.messages.find((m) => m.type === "welcome");
    return welcome?.type === "welcome" ? welcome.build : null;
  }

  close(): void {
    this.socket.close(1000);
  }
}

async function until(done: () => boolean, failed: () => boolean, deadline: number): Promise<boolean> {
  while (!done()) {
    if (failed() || Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return true;
}

export async function runSmoke({ url, build, timeoutMs = 15_000 }: SmokeOptions): Promise<SmokeResult> {
  const problems: string[] = [];
  const deadline = Date.now() + timeoutMs;
  const health: unknown = await (await fetch(`${url}/health`, { signal: AbortSignal.timeout(timeoutMs) })).json();
  if (typeof health !== "object" || health === null || !("status" in health) || health.status !== "ok")
    return { ok: false, room: null, problems: [`/health answered ${JSON.stringify(health)}`] };
  if (build !== null && (!("build" in health) || health.build !== build))
    return { ok: false, room: null, problems: [`/health names build ${JSON.stringify(health)}, not ${build}`] };

  const created = await fetch(`${url}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ gameId: GAME }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body: unknown = await created.json();
  if (
    created.status !== 201 ||
    typeof body !== "object" ||
    body === null ||
    !("code" in body) ||
    typeof body.code !== "string"
  )
    return { ok: false, room: null, problems: [`room create answered ${created.status} ${JSON.stringify(body)}`] };
  const code = body.code;

  const host = new Player(url, code, 0);
  const players = [host];
  const failed = () => players.some((p) => p.errors.length > 0);
  try {
    const joined = (p: Player) => p.lastRoom() !== undefined;
    if (!(await until(() => joined(host), failed, deadline))) problems.push("the host did not join");
    else {
      players.push(new Player(url, code, 1));
      const bothIn = () => {
        const view = host.lastRoom();
        return view?.type === "room" && view.room.members.filter((m) => m.connected).length === 2;
      };
      if (!(await until(bothIn, failed, deadline))) problems.push("the second player did not join");
    }
    for (const [i, p] of players.entries()) {
      for (const error of p.errors) problems.push(`player ${i + 1}: ${error}`);
      const seen = p.welcomeBuild();
      if (build !== null && seen !== null && seen !== build)
        problems.push(`player ${i + 1} was welcomed by build ${seen}, not ${build}`);
    }
  } finally {
    for (const p of players) p.close();
  }
  return { ok: problems.length === 0, room: code, problems };
}

export interface RealtimeSmokeOptions {
  /** The standard pool's build under test, which hands the room off to the realtime pool. */
  readonly url: string;
  /** All attempts together: covers a cold boot plus a cached NXDOMAIN (300 s). */
  readonly timeoutMs?: number;
  /** How long one attempt waits for the game: longer than the standard pool's 90 s hand-off wait. */
  readonly attemptMs?: number;
  /** The pause before the next attempt. */
  readonly retryMs?: number;
  /** How long past its start wait an attempt may run (the game, leaving) before it is abandoned. */
  readonly graceMs?: number;
  /** Progress lines (each attempt's room); `smoke-main.ts` writes them to stderr. */
  readonly log?: (line: string) => void;
  /** The bots' run; tests pass a stub. */
  readonly run?: (args: BotArgs, startTimeoutMs: number) => Promise<RunSummary>;
}

export interface RealtimeSmokeResult extends SmokeResult {
  readonly attempts: number;
}

export const REALTIME_SMOKE_TIMEOUT_MS = 480_000;
const REALTIME_ATTEMPT_MS = 120_000;

/** `work`, or a rejection once `ms` pass: a hung attempt (a room create that never answers) ends. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`the attempt did not finish within ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Two bots play probe-realtime for 3 s through the hand-off, over the WebSocket game channel. */
export async function runRealtimeSmoke({
  url,
  timeoutMs = REALTIME_SMOKE_TIMEOUT_MS,
  attemptMs = REALTIME_ATTEMPT_MS,
  retryMs = 5_000,
  graceMs = 30_000,
  log = () => {},
  // The signal stops the bots once their room exists; the race below also bounds the room create.
  run = (args, startTimeoutMs) =>
    runBots(args, probeRealtimeGame, { log, startTimeoutMs, signal: AbortSignal.timeout(startTimeoutMs + graceMs) }),
}: RealtimeSmokeOptions): Promise<RealtimeSmokeResult> {
  const deadline = Date.now() + timeoutMs;
  const args: BotArgs = {
    ...DEFAULT_ARGS,
    url,
    game: probeRealtime.id,
    players: 2,
    durationMs: 3_000,
    transport: "websocket",
  };
  const problems: string[] = [];
  let attempts = 0;
  let room: string | null = null;
  for (;;) {
    attempts += 1;
    try {
      const startTimeoutMs = Math.max(1, Math.min(attemptMs, deadline - Date.now()));
      const summary = await within(run(args, startTimeoutMs), startTimeoutMs + graceMs);
      room = summary.room;
      if (summary.ok) return { ok: true, room, problems: [], attempts };
      for (const problem of summary.problems) problems.push(`attempt ${attempts} (room ${summary.room}): ${problem}`);
    } catch (error) {
      problems.push(`attempt ${attempts}: ${String(error)}`);
    }
    if (Date.now() + retryMs >= deadline) break;
    log(`realtime smoke attempt ${attempts} failed; starting another room`);
    await new Promise((resolve) => setTimeout(resolve, retryMs));
  }
  return { ok: false, room, problems, attempts };
}
