// Bots that play a realtime game like browsers do (ADR-0011 → `pnpm bots`): create a room on the
// standard pool, join it over the control channel, start it, follow the hand-off to the realtime
// pool, and press random buttons through the `sync-realtime` client, over a WebRTC DataChannel
// (node-datachannel's polyfill) or the WebSocket. The summary says what each bot saw. With a
// room code the bots join a room a person made instead, so the person can play or watch them.
import {
  type CreateRoomResponse,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  type RoomView,
  type ServerMessage,
} from "@pet-game/room-protocol";
import { type RealtimeGame, decodeGameMessage } from "@pet-game/sync-realtime";
import { type PeerConnectionLike, RealtimeClient } from "@pet-game/sync-realtime/client";
import { RTCPeerConnection } from "node-datachannel/polyfill";
import { WebSocket } from "ws";
import { type HostCache, hostCache } from "./lookup.ts";
import type { BotArgs } from "./args.ts";

/** About 60 frames a second, like a browser. */
const FRAME_MS = 16;
/** A bot changes its buttons about this often. */
const BUTTONS_EVERY_MS = 250;
/** How long the bots wait for their own room to start and every bot to play. */
const START_TIMEOUT_MS = 15_000;
/** How often the playing time looks at `until` and the end. */
const PLAYING_POLL_MS = 20;

export interface RunOptions {
  /** Progress lines for a person (the room code, the invite link); `main.ts` writes them to stderr. */
  readonly log: (line: string) => void;
  /** Stops the run early; the bots leave and the summary covers what they saw. */
  readonly signal?: AbortSignal;
  /** How long bots in their own room wait to play; a room from `--room` waits for its person. */
  readonly startTimeoutMs?: number;
  /**
   * The bots stay in the lobby and never start the room: a room of a game that does not start yet
   * (probe-event), which the release harness keeps on the standard pool through a drain.
   */
  readonly lobby?: boolean;
  /** Told each time a bot (by index) follows a `migrate` to `url`: where the room went (Form B watches it). */
  readonly onMigrate?: (bot: number, url: string) => void;
  /** Told once when every bot plays (in the lobby: waits there), before the run's playing time. */
  readonly onPlaying?: () => void;
  /**
   * The host names the bots' WebSockets connect to (`lookup.ts`). Default: a cache of this run's
   * own. Form B passes one it resolved the lobby's B URL into before the release, so that move makes
   * no lookup; any host not resolved ahead is looked up at each connection (#257).
   */
  readonly hosts?: HostCache;
  /**
   * Ends the playing time as soon as it returns true, so a caller waits for what the bots saw (a
   * count of snapshots) instead of a window of wall-clock time. Asked about every 20 ms while the
   * bots play, with each bot's summary so far; `durationMs` stays the upper bound (`0`: only the
   * signal ends the run).
   */
  readonly until?: (bots: readonly BotSummary[]) => boolean;
}

/** One tick of the game as a bot saw it in a netcode snapshot. */
export interface SeenTick {
  readonly tick: number;
  /** The game's `hashState` of the state at that tick. */
  readonly hash: number;
}

/** Who the server said the bot is, and in which room: a `room` message's `you` and `room.code`. */
export interface SeenIdentity {
  readonly you: string;
  readonly code: string;
}

export interface BotSummary {
  readonly playerId: string;
  /** The identity and room of the first and the last room view the bot got (any build). */
  readonly firstView: SeenIdentity | null;
  readonly lastView: SeenIdentity | null;
  /** The seat the bot got first; `seat` is its seat at the end. */
  readonly firstSeat: number | null;
  readonly seat: number | null;
  /** Every `migrate` the bot followed: the start hand-off, moves, and any redirect to the room. */
  readonly migrates: number;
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
  /**
   * The longest time from a move's `migrate` to the room again at the next build: its first snapshot
   * during a game, its first room view in the lobby.
   */
  readonly maxResumeGapMs: number | null;
  /**
   * Where the last move's time went, in ms from its `migrate`: the next build's socket open, its
   * `welcome`, and the room again (as in `maxResumeGapMs`). `null`: no move, or not reached yet.
   */
  readonly lastMove: {
    readonly openMs: number | null;
    readonly welcomeMs: number | null;
    readonly resumedMs: number | null;
  } | null;
  /**
   * Moves during a game (WebSocket transport only, where the bot reads the snapshots): the last tick
   * it saw before the move, and the first tick after it.
   */
  readonly gameMoves: readonly { readonly before: SeenTick | null; readonly firstTickAfter: number | null }[];
  /** The room server the bot was last connected to: the first URL, or the last `migrate`'s. */
  readonly url: string | null;
  /** The game's `simVersion` on the first realtime build the bot played on; `null`: no game. */
  readonly simVersion: number | null;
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
  migrates = 0;
  firstSeat: number | null = null;
  firstView: SeenIdentity | null = null;
  lastView: SeenIdentity | null = null;
  maxResumeGapMs: number | null = null;
  lastMove: { openMs: number | null; welcomeMs: number | null; resumedMs: number | null } | null = null;
  url: string | null = null;
  simVersion: number | null = null;
  /** The protocol version the current socket negotiated: also the game channel version. */
  protocol = MIN_PROTOCOL_VERSION;
  readonly gameMoves: { before: SeenTick | null; firstTickAfter: number | null }[] = [];
  /** The last snapshot's tick and state hash, read from the WebSocket's binary frames. */
  private lastSeen: SeenTick | null = null;
  /** Set from a move during a game until the next build's first snapshot. */
  private awaitingTick = false;
  /** Snapshots of the clients before the last move. */
  private earlierSnapshots = 0;
  /** When the last move's `migrate` came, until the next build's first snapshot. */
  private movedAt: number | null = null;
  private lastTick = -1;
  private socket: WebSocket | null = null;
  private startSent = false;
  private buttons = 0;
  private lastButtonsAt = 0;
  readonly playerId = crypto.randomUUID();
  private readonly identityToken = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");

  private readonly index: number;
  private readonly code: string;
  private readonly args: BotArgs;
  private readonly game: RealtimeGame<S>;
  private readonly rng: () => number;
  private readonly lobby: boolean;
  private readonly onMigrate: (url: string) => void;
  private readonly hosts: HostCache;

  constructor(
    index: number,
    code: string,
    args: BotArgs,
    game: RealtimeGame<S>,
    rng: () => number,
    lobby: boolean,
    onMigrate: (url: string) => void,
    hosts: HostCache,
  ) {
    this.onMigrate = onMigrate;
    this.hosts = hosts;
    this.index = index;
    this.code = code;
    this.args = args;
    this.game = game;
    this.rng = rng;
    this.lobby = lobby;
  }

  connect(url: string): void {
    this.url = url;
    // `ws` rather than the global WebSocket: it takes the run's `lookup` (#223).
    const socket = new WebSocket(wsUrl(url), { lookup: this.hosts.lookup });
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.addEventListener("open", () => {
      this.stepOfMove("openMs");
      this.send({ type: "hello", protocol: { min: MIN_PROTOCOL_VERSION, max: PROTOCOL_VERSION }, build: "bots" });
    });
    socket.addEventListener("message", (event) => {
      if (event.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(event.data);
        this.client?.receive(bytes);
        this.see(bytes);
      } else if (typeof event.data === "string") this.onControl(JSON.parse(event.data));
    });
    // The close that follows an error says that it happened; unheard, `ws` would throw it. Its
    // message says why (a refused upgrade's status, a connect timeout): kept for the close (#315).
    let failure: string | null = null;
    socket.addEventListener("error", (event) => {
      failure ??= event.message;
    });
    socket.addEventListener("close", (event) => {
      if (this.socket === socket && event.code !== 1000)
        this.errors.push(`control channel closed: ${event.code}${failure === null ? "" : ` (${failure})`}`);
    });
  }

  private send(message: unknown): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private onControl(message: unknown): void {
    if (!isServerMessage(message)) return;
    if (message.type === "welcome") {
      this.protocol = message.protocol;
      this.stepOfMove("welcomeMs");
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
      this.firstSeat ??= this.seat;
      this.lastView = { you: message.you, code: message.room.code };
      this.firstView ??= this.lastView;
      if (this.movedAt !== null && message.room.status === "lobby") this.resumed();
      const everyone = message.room.members.filter((m) => m.connected).length >= this.args.players;
      const host = message.room.hostId === message.you;
      if (!this.lobby && host && message.room.status === "lobby" && everyone && !this.startSent) {
        this.startSent = true;
        this.send({ type: "start" });
      }
    } else if (message.type === "migrate") {
      // The server closes this connection itself; the bot follows the room to its new pool. During
      // the game that is a release's move at a safe point: the game goes on there from that tick.
      // In the lobby it is a drain's move too. Before the bot has a room, or while the room starts
      // (the start hand-off), it is not a move.
      this.socket = null;
      this.migrates += 1;
      const status = this.room?.status;
      if (status === "lobby" || (status === "inGame" && this.client !== null)) {
        this.moves += 1;
        this.movedAt = performance.now();
        this.lastMove = { openMs: null, welcomeMs: null, resumedMs: null };
      }
      if (this.client !== null) {
        if (status === "inGame") {
          this.gameMoves.push({ before: this.lastSeen, firstTickAfter: null });
          this.awaitingTick = true;
        }
        this.earlierSnapshots += this.client.snapshotsReceived;
        this.client.stop();
      }
      this.client = null;
      this.connect(message.url);
      this.onMigrate(message.url);
    } else if (message.type === "realtime") {
      // A new client draws on the next build's clock: its ticks are not compared with the last ones.
      this.lastTick = -1;
      this.simVersion ??= message.simVersion;
      this.client = new RealtimeClient({
        game: this.game,
        config: message.config,
        channelVersion: this.protocol,
        simVersion: message.simVersion,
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
    } else if (message.type === "reject") {
      // The server speaks no protocol version this build does (ADR-0017 → Versions): the run ends
      // with that as its problem instead of waiting for a welcome that never comes.
      this.errors.push(`rejected ${message.reason}`);
      this.socket?.close(1000);
    } else if (message.type === "error") {
      this.errors.push(`error ${message.reason}`);
    } else if (message.type === "removed") {
      this.errors.push(`removed ${message.reason}`);
    }
  }

  /**
   * Reads a netcode snapshot's tick and state hash off a binary frame (the WebSocket transport),
   * after the client took it: a delta's state is the one the client applied.
   */
  private see(bytes: Uint8Array): void {
    const message = decodeGameMessage(bytes, this.protocol);
    if (message?.type !== "snapshot") return;
    const applied = this.client?.latest;
    const keyframe = message.base === undefined ? this.game.decodeState(message.state) : null;
    const state = applied?.tick === message.tick ? applied.state : keyframe;
    if (state === null) return;
    this.lastSeen = { tick: message.tick, hash: this.game.hashState(state) };
    const move = this.gameMoves.at(-1);
    if (this.awaitingTick && move !== undefined) {
      move.firstTickAfter = message.tick;
      this.awaitingTick = false;
    }
  }

  /** The room answered again at the next build after a move. */
  private resumed(): void {
    if (this.movedAt === null) return;
    const gap = performance.now() - this.movedAt;
    this.maxResumeGapMs = Math.max(this.maxResumeGapMs ?? 0, gap);
    if (this.lastMove !== null) this.lastMove.resumedMs = gap;
    this.movedAt = null;
  }

  /** A step of the move in flight, in ms from its `migrate` (the first time it happens). */
  private stepOfMove(step: "openMs" | "welcomeMs"): void {
    if (this.movedAt !== null && this.lastMove !== null) this.lastMove[step] ??= performance.now() - this.movedAt;
  }

  /** One display frame with the bot's held buttons. */
  frame(now: number): void {
    const client = this.client;
    if (client === null) return;
    if (this.movedAt !== null && client.snapshotsReceived > 0) this.resumed();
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
    if (this.lobby) return this.room?.status === "lobby" && this.socket?.readyState === WebSocket.OPEN;
    return this.client?.status === "playing";
  }

  stop(): void {
    this.client?.stop();
    this.socket?.close(1000);
    this.socket = null;
  }

  summary(): BotSummary {
    return {
      playerId: this.playerId,
      firstView: this.firstView,
      lastView: this.lastView,
      firstSeat: this.firstSeat,
      seat: this.seat,
      migrates: this.migrates,
      transport: this.client?.transport ?? null,
      status: this.client?.status ?? "not started",
      snapshots: this.earlierSnapshots + (this.client?.snapshotsReceived ?? 0),
      frames: this.frames,
      frozenFrames: this.frozenFrames,
      ticksBack: this.ticksBack,
      rttMs: this.client?.rttMs ?? null,
      moves: this.moves,
      maxResumeGapMs: this.maxResumeGapMs,
      lastMove: this.lastMove,
      gameMoves: this.gameMoves,
      url: this.url,
      simVersion: this.simVersion,
      errors: this.errors,
    };
  }
}

/** The problem a bot reports when the room runs another simVersion than its game. */
export const OUTDATED = "is outdated: the room runs another simVersion";

function problemsOf(args: BotArgs, bots: readonly BotSummary[], lobby: boolean): string[] {
  const problems: string[] = [];
  bots.forEach((bot, i) => {
    const name = `bot ${i + 1}`;
    if (bot.seat === null) problems.push(`${name} has no seat`);
    // A room on another simVersion: the client refuses its snapshots, by design (live-compatibility.md rule 3).
    if (!lobby && (bot.status === "outdated" || bot.status === "roomOutdated")) problems.push(`${name} ${OUTDATED}`);
    else if (!lobby && bot.snapshots === 0) problems.push(`${name} received no snapshot`);
    if (bot.ticksBack > 0) problems.push(`${name} drew ${bot.ticksBack} frames back in time`);
    if (!lobby && args.transport === "webrtc" && bot.transport !== "webrtc")
      problems.push(`${name} has no DataChannel`);
    for (const error of bot.errors) problems.push(`${name}: ${error}`);
  });
  return problems;
}

const peerConnection: () => PeerConnectionLike = () => new RTCPeerConnection();

/** Waits `ms` (forever when `Infinity`), or less when the signal aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted === true) {
      resolve();
      return;
    }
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
  {
    log,
    signal,
    startTimeoutMs = START_TIMEOUT_MS,
    lobby = false,
    onMigrate,
    onPlaying,
    hosts = hostCache(),
    until,
  }: RunOptions = {
    log: () => {},
  },
): Promise<RunSummary> {
  const room = args.room ?? (await createRoom(args.url, args.game));
  log(`room ${room}: ${args.web}/join/${room}`);
  const stopped = () => signal?.aborted === true;
  const seeds = random(args.seed);
  const bots = Array.from(
    { length: args.players },
    (_, i) =>
      new Bot(i, room, args, game, random(Math.floor(seeds() * 2 ** 32)), lobby, (url) => onMigrate?.(i, url), hosts),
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
      bots.every((b) => b.playing() && (lobby || args.transport === "websocket" || b.client?.transport === "webrtc"));
    if (args.room !== null) log("waiting for the host to start the room");
    while (!ready() && performance.now() < deadline && bots.every((b) => b.errors.length === 0) && !stopped())
      await sleep(20);
    if (ready()) {
      onPlaying?.();
      log(args.durationMs === 0 ? "playing until Ctrl+C" : `playing for ${args.durationMs / 1_000} s`);
      const end = args.durationMs === 0 ? Infinity : performance.now() + args.durationMs;
      while (!stopped() && performance.now() < end && until?.(bots.map((b) => b.summary())) !== true)
        await sleep(Math.min(PLAYING_POLL_MS, end - performance.now()), signal);
    }
  } finally {
    clearInterval(loop);
    for (const bot of bots) bot.stop();
  }
  const summaries = bots.map((b) => b.summary());
  const problems = problemsOf(args, summaries, lobby);
  return { room, ok: problems.length === 0, problems, bots: summaries };
}
