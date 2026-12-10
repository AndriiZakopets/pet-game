// Bots that play a realtime game like browsers do (ADR-0011 → `pnpm bots`): create a room on the
// standard pool, join it over the control channel, start it, follow the hand-off to the realtime
// pool, and press random buttons through the `sync-realtime` client, over a WebRTC DataChannel
// (node-datachannel's polyfill) or the WebSocket. The summary says what each bot saw. With a
// room code the bots join a room a person made instead, so the person can play or watch them.
import { type CreateRoomResponse, PROTOCOL_VERSION, type RoomView, type ServerMessage } from "@pet-game/room-protocol";
import type { RealtimeGame } from "@pet-game/sync-realtime";
import { type PeerConnectionLike, RealtimeClient } from "@pet-game/sync-realtime/client";
import { RTCPeerConnection } from "node-datachannel/polyfill";
import type { BotArgs } from "./args.ts";

/** About 60 frames a second, like a browser. */
const FRAME_MS = 16;
/** A bot changes its buttons about this often. */
const BUTTONS_EVERY_MS = 250;
/** How long the bots wait for their own room to start and every bot to play. */
const START_TIMEOUT_MS = 15_000;

export interface RunOptions {
  /** Progress lines for a person (the room code, the invite link); `main.ts` writes them to stderr. */
  readonly log: (line: string) => void;
  /** Stops the run early; the bots leave and the summary covers what they saw. */
  readonly signal?: AbortSignal;
  /** How long bots in their own room wait to play; a room from `--room` waits for its person. */
  readonly startTimeoutMs?: number;
}

export interface BotSummary {
  readonly seat: number | null;
  readonly transport: "websocket" | "webrtc" | null;
  readonly status: string;
  readonly snapshots: number;
  readonly frames: number;
  readonly frozenFrames: number;
  /** Frames whose tick was below the previous frame's: the drawn world went back in time. */
  readonly ticksBack: number;
  readonly rttMs: number | null;
  /** Moves of the room during its game: a release moved it to another build at a safe point. */
  readonly moves: number;
  /** The longest time from a move's `migrate` to the first snapshot from the next build. */
  readonly maxResumeGapMs: number | null;
  readonly errors: readonly string[];
}

export interface RunSummary {
  readonly room: string;
  readonly ok: boolean;
  readonly problems: readonly string[];
  readonly bots: readonly BotSummary[];
}

/** mulberry32: a small seeded generator, so a run's buttons repeat. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function wsUrl(httpUrl: string): string {
  return `${httpUrl.replace(/^http/, "ws")}/ws`;
}

function isServerMessage(value: unknown): value is ServerMessage {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

async function createRoom(url: string, gameId: string): Promise<string> {
  const response = await fetch(`${url}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ gameId }),
  });
  const body: unknown = await response.json();
  if (response.status !== 201 || typeof body !== "object" || body === null || !("code" in body))
    throw new Error(`room create failed: ${response.status} ${JSON.stringify(body)}`);
  if (typeof body.code !== "string") throw new Error("room create answered without a code");
  const created: CreateRoomResponse = { code: body.code };
  return created.code;
}

class Bot<S> {
  readonly errors: string[] = [];
  seat: number | null = null;
  room: RoomView | null = null;
  client: RealtimeClient<S> | null = null;
  frames = 0;
  frozenFrames = 0;
  ticksBack = 0;
  moves = 0;
  maxResumeGapMs: number | null = null;
  /** Snapshots of the clients before the last move. */
  private earlierSnapshots = 0;
  /** When the last move's `migrate` came, until the next build's first snapshot. */
  private movedAt: number | null = null;
  private lastTick = -1;
  private socket: WebSocket | null = null;
  private startSent = false;
  private buttons = 0;
  private lastButtonsAt = 0;
  private readonly playerId = crypto.randomUUID();
  private readonly identityToken = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");

  private readonly index: number;
  private readonly code: string;
  private readonly args: BotArgs;
  private readonly game: RealtimeGame<S>;
  private readonly rng: () => number;

  constructor(index: number, code: string, args: BotArgs, game: RealtimeGame<S>, rng: () => number) {
    this.index = index;
    this.code = code;
    this.args = args;
    this.game = game;
    this.rng = rng;
  }

  connect(url: string): void {
    const socket = new WebSocket(wsUrl(url));
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.addEventListener("open", () =>
      this.send({ type: "hello", protocol: { min: PROTOCOL_VERSION, max: PROTOCOL_VERSION }, build: "bots" }),
    );
    socket.addEventListener("message", (event: MessageEvent) => {
      if (event.data instanceof ArrayBuffer) this.client?.receive(new Uint8Array(event.data));
      else if (typeof event.data === "string") this.onControl(JSON.parse(event.data));
    });
    socket.addEventListener("close", (event: CloseEvent) => {
      if (this.socket === socket && event.code !== 1000) this.errors.push(`control channel closed: ${event.code}`);
    });
  }

  private send(message: unknown): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private onControl(message: unknown): void {
    if (!isServerMessage(message)) return;
    if (message.type === "welcome") {
      this.send({
        type: "join",
        code: this.code,
        playerId: this.playerId,
        identityToken: this.identityToken,
        nickname: `bot ${this.index + 1}`,
      });
    } else if (message.type === "room") {
      this.room = message.room;
      this.seat = message.room.members.find((m) => m.playerId === message.you)?.seat ?? null;
      const everyone = message.room.members.filter((m) => m.connected).length >= this.args.players;
      if (message.room.hostId === message.you && message.room.status === "lobby" && everyone && !this.startSent) {
        this.startSent = true;
        this.send({ type: "start" });
      }
    } else if (message.type === "migrate") {
      // The server closes this connection itself; the bot follows the room to its new pool. During
      // the game that is a release's move at a safe point: the game goes on there from that tick.
      this.socket = null;
      if (this.client !== null) {
        this.moves += 1;
        this.movedAt = performance.now();
        this.earlierSnapshots += this.client.snapshotsReceived;
        this.client.stop();
      }
      this.client = null;
      this.connect(message.url);
    } else if (message.type === "realtime") {
      // A new client draws on the next build's clock: its ticks are not compared with the last ones.
      this.lastTick = -1;
      this.client = new RealtimeClient({
        game: this.game,
        config: message.config,
        seat: this.seat,
        sendReliable: (bytes) => {
          if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(bytes);
        },
        sendSignal: (signal) => this.send({ type: "rtc", signal }),
        ...(this.args.transport === "webrtc" ? { createPeerConnection: peerConnection } : {}),
        now: () => performance.now(),
      });
    } else if (message.type === "rtc") {
      this.client?.receiveSignal(message.signal);
    } else if (message.type === "error") {
      this.errors.push(`error ${message.reason}`);
    } else if (message.type === "removed") {
      this.errors.push(`removed ${message.reason}`);
    }
  }

  /** One display frame with the bot's held buttons. */
  frame(now: number): void {
    const client = this.client;
    if (client === null) return;
    if (this.movedAt !== null && client.snapshotsReceived > 0) {
      this.maxResumeGapMs = Math.max(this.maxResumeGapMs ?? 0, now - this.movedAt);
      this.movedAt = null;
    }
    if (now - this.lastButtonsAt >= BUTTONS_EVERY_MS) {
      this.lastButtonsAt = now;
      this.buttons = Math.floor(this.rng() * (this.game.inputMask + 1)) & this.game.inputMask;
    }
    const drawn = client.frame(this.buttons);
    if (drawn === null) return;
    this.frames += 1;
    if (client.status === "frozen") this.frozenFrames += 1;
    if (drawn.tick < this.lastTick) this.ticksBack += 1;
    this.lastTick = drawn.tick;
  }

  playing(): boolean {
    return this.client?.status === "playing";
  }

  stop(): void {
    this.client?.stop();
    this.socket?.close(1000);
    this.socket = null;
  }

  summary(): BotSummary {
    return {
      seat: this.seat,
      transport: this.client?.transport ?? null,
      status: this.client?.status ?? "not started",
      snapshots: this.earlierSnapshots + (this.client?.snapshotsReceived ?? 0),
      frames: this.frames,
      frozenFrames: this.frozenFrames,
      ticksBack: this.ticksBack,
      rttMs: this.client?.rttMs ?? null,
      moves: this.moves,
      maxResumeGapMs: this.maxResumeGapMs,
      errors: this.errors,
    };
  }
}

function problemsOf(args: BotArgs, bots: readonly BotSummary[]): string[] {
  const problems: string[] = [];
  bots.forEach((bot, i) => {
    const name = `bot ${i + 1}`;
    if (bot.seat === null) problems.push(`${name} has no seat`);
    if (bot.snapshots === 0) problems.push(`${name} received no snapshot`);
    if (bot.ticksBack > 0) problems.push(`${name} drew ${bot.ticksBack} frames back in time`);
    if (args.transport === "webrtc" && bot.transport !== "webrtc") problems.push(`${name} has no DataChannel`);
    for (const error of bot.errors) problems.push(`${name}: ${error}`);
  });
  return problems;
}

const peerConnection: () => PeerConnectionLike = () => new RTCPeerConnection();

/** Waits `ms` (forever when `Infinity`), or less when the signal aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted === true) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = Number.isFinite(ms) ? setTimeout(done, ms) : undefined;
    signal?.addEventListener("abort", done, { once: true });
  });
}

export async function runBots<S>(
  args: BotArgs,
  game: RealtimeGame<S>,
  { log, signal, startTimeoutMs = START_TIMEOUT_MS }: RunOptions = { log: () => {} },
): Promise<RunSummary> {
  const room = args.room ?? (await createRoom(args.url, args.game));
  log(`room ${room}: ${args.web}/join/${room}`);
  const stopped = () => signal?.aborted === true;
  const seeds = random(args.seed);
  const bots = Array.from(
    { length: args.players },
    (_, i) => new Bot(i, room, args, game, random(Math.floor(seeds() * 2 ** 32))),
  );
  // The host first, so it is the host; the others once it is in.
  bots[0]?.connect(args.url);
  while (bots[0]?.room === null && bots[0].errors.length === 0 && !stopped()) await sleep(10);
  for (const bot of bots.slice(1)) bot.connect(args.url);

  const loop = setInterval(() => {
    const now = performance.now();
    for (const bot of bots) bot.frame(now);
  }, FRAME_MS);
  try {
    // A person's room waits for the person to start it, however long that takes.
    const deadline = args.room === null ? performance.now() + startTimeoutMs : Infinity;
    const ready = () =>
      bots.every((b) => b.playing() && (args.transport === "websocket" || b.client?.transport === "webrtc"));
    if (args.room !== null) log("waiting for the host to start the room");
    while (!ready() && performance.now() < deadline && bots.every((b) => b.errors.length === 0) && !stopped())
      await sleep(20);
    if (ready()) {
      log(args.durationMs === 0 ? "playing until Ctrl+C" : `playing for ${args.durationMs / 1_000} s`);
      await sleep(args.durationMs === 0 ? Infinity : args.durationMs, signal);
    }
  } finally {
    clearInterval(loop);
    for (const bot of bots) bot.stop();
  }
  const summaries = bots.map((b) => b.summary());
  const problems = problemsOf(args, summaries);
  return { room, ok: problems.length === 0, problems, bots: summaries };
}
