// The room server shell (ADR-0017, ADR-0007 → `packages/room-server`): HTTP API, the control
// channel over WebSocket, the live rooms of this process and the room record store. Rules live in
// room-core; this file performs I/O, validates at the boundary and limits abuse. On the standard
// pool it hands a starting realtime room off through the room record; on the realtime pool it
// claims that room, runs its game behind the `GameRuntime` port and carries the game channel
// (binary WebSocket frames, or a DataChannel behind the `DatagramTransport` port). It follows its
// lineage's release manifest (ADR-0007 → Drain by pull): when the manifest names another build for
// its pool, it drains, and its rooms move to that build through the room record: a lobby room at
// once, a room in a game at the game's next safe point, with the game's snapshot.
import { randomBytes as nodeRandomBytes } from "node:crypto";
import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { GameManifest, HostPool } from "@pet-game/game-contract";
import {
  type Bucket,
  DEFAULT_SEAT_HOLD_MS,
  type Rate,
  type Room,
  type RoomCode,
  type RoomEffect,
  type RoomEvent,
  type RoomRejection,
  type WindowCount,
  bucketsRefilled,
  countInWindow,
  createRoom,
  currentWindow,
  drawRoomCode,
  normalizeNickname,
  parseRoomCode,
  reduceRoom,
  takeToken,
} from "@pet-game/room-core";
import {
  type ApiError,
  type ClientMessage,
  type CreateRoomResponse,
  type ErrorReason,
  MIN_PROTOCOL_VERSION,
  type RemovedReason,
  type RtcSignal,
  type ServerMessage,
  negotiateProtocol,
  toRoomView,
} from "@pet-game/room-protocol";
import { type Release, type ReleaseManifest, handOffTarget, poolState } from "@pet-game/release-manifest";
import { type Connection, attachWebSocketServer } from "@pet-game/transport-ws";
import { CLIENT_ERROR_MAX_BYTES, clientErrorEvent, clientErrorKey, parseClientError } from "./client-errors.ts";
import { type FaultInjection, faultFails } from "./fault.ts";
import { clientIp, createIpHasher, hashToken } from "./identity.ts";
import { LIMITS, type Limits } from "./limits.ts";
import { type Logger, throttle } from "./log.ts";
import { type GameMinute, METRICS_INTERVAL_MS, METRICS_MESSAGE, addSamples, metricsLines } from "./metrics.ts";
import { createRoomRequestSchema, parseClientMessage } from "./protocol-schema.ts";
import type { DatagramPeer, DatagramTransport, GameOutput, GameRuntime, RealtimePool, RunningGame } from "./ports.ts";
import { httpRealtimePool } from "./realtime-pool.ts";
import {
  type RoomSnapshot,
  type RoomLocation,
  type RoomRecord,
  type RoomStore,
  recordFromRoom,
  roomFromRecord,
} from "./store/types.ts";

/** The part of a game's manifest a room server needs: seats, seat hold and pool. */
export type RoomGame = Pick<GameManifest, "id" | "players" | "hosting">;

/** ADR-0007: every process reads its lineage's manifest at start and every 30 seconds. */
export const MANIFEST_POLL_MS = 30_000;

export interface RoomServerOptions {
  /** This deployable's build; rooms are pinned to it. */
  readonly build: string;
  readonly pool: HostPool;
  /** The URL clients reach this process at; written into room records as `location.hostUrl`. */
  readonly publicUrl: string;
  /** Games rooms can be created for: their manifests, of which the server reads `RoomGame`. */
  readonly games: readonly RoomGame[];
  readonly store: RoomStore;
  /** Browser origins allowed to call the API and open the control channel. */
  readonly allowedOrigins: readonly string[];
  /** Read the client IP from `X-Forwarded-For` (only behind Google's front end). */
  readonly trustProxy: boolean;
  readonly logger: Logger;
  readonly now?: () => number;
  readonly randomBytes?: (size: number) => Uint8Array;
  /** Overrides of the abuse limits, for tests. */
  readonly limits?: Partial<Limits>;
  /** How often room timers are checked (host away, seat hold, empty close). */
  readonly tickMs?: number;
  /** Between WebSocket heartbeat pings (transport-ws `HEARTBEAT_MS` by default), for tests. */
  readonly heartbeatMs?: number;
  /** `false`: `POST /api/rooms` is not served (the realtime pool: rooms are born on the standard pool). */
  readonly createsRooms?: boolean;
  /** Standard pool: where realtime-pool games are handed off when the host starts them. */
  readonly handOff?: {
    /** The realtime pool's public URL; its `/health` must answer with `pool: "realtime"`. */
    readonly realtimeUrl: string;
    /**
     * How long a start waits for the realtime pool before the room goes back to Lobby (ADR-0007:
     * 90 s on the VM; default `DEFAULT_START_TIMEOUT_MS`). room-core's tick enforces it.
     */
    readonly timeoutMs?: number;
    /**
     * The realtime pool (default: `httpRealtimePool()`, which starts nothing). Its VM is asked to
     * start when a room for a realtime game is created, and again while a start waits for the pool,
     * at most once per `WAKE_INTERVAL_MS` (ADR-0007 → Starting the VM).
     */
    readonly pool?: RealtimePool;
    /** The pause between two health checks while a start waits (default `HEALTH_POLL_MS`). */
    readonly pollMs?: number;
  };
  /** Realtime pool: runs the games of rooms that begin here. */
  readonly runtime?: GameRuntime;
  /**
   * A drain moves rooms in a game at their next safe point (ADR-0017 → Safe points and migration),
   * when the target build names the game's `simVersion` as its own (the manifest's `simVersions`).
   * Off: they stay until their game ends. Off by default until every build a rollback can reach
   * resumes room snapshots (#142).
   */
  readonly inGameMoves?: boolean;
  /** Realtime pool: the UDP game channel. Absent: the game channel is the WebSocket only. */
  readonly datagrams?: DatagramTransport;
  /**
   * The lineage's release manifest (ADR-0007): read at start and every `pollMs`. It decides whether
   * this process drains and, on the standard pool, the realtime build a start is handed off to
   * (`handOff.realtimeUrl` when the manifest names none). Absent: the process never drains.
   */
  readonly manifest?: { readonly read: () => Promise<ReleaseManifest | null>; readonly pollMs?: number };
  /** The rollback drill's injected fault (`fault.ts`): room creation for one game fails after a count. */
  readonly fault?: FaultInjection | null;
}

export interface RoomServer {
  listen(port: number, host?: string): Promise<AddressInfo>;
  /** Reads the release manifest now and drains if it names another build (also run on a timer). */
  pollManifest(): Promise<void>;
  /** Logs the minute's metrics lines now and starts a new minute (also run every minute). */
  reportMetrics(): void;
  close(): Promise<void>;
}

/** One client's WebSocket and what the server knows about it. */
interface ClientConnection {
  /** Unique in this process, for the running game's per-connection state (`GameClient`). */
  readonly id: number;
  readonly connection: Connection;
  readonly ipHash: string;
  protocol: number | null;
  /** Set once the connection joined a room. */
  member: { readonly code: RoomCode; readonly playerId: string } | null;
  messages: readonly (Bucket | undefined)[];
  gameMessages: readonly (Bucket | undefined)[];
  /** The client's DataChannel, once it offered one. */
  datagram: DatagramPeer | null;
  /** Set when the connection closed; a join that was waiting on the store then stops. */
  closed: boolean;
  /** Messages are handled one at a time, in order. */
  queue: Promise<void>;
}

interface LiveRoom {
  room: Room;
  seq: number;
  /** The current connection of each connected member. */
  readonly connections: Map<string, ClientConnection>;
  /** Record writes in order. */
  writes: Promise<void>;
  /** Grows with every hand-off (ADR-0007 → `RoomHandoff`). */
  epoch: number;
  /** The game, while it runs in this process. */
  game: RunningGame | null;
  /**
   * Set while a hand-off (the start hand-off, or a drain's move to another build) writes the record
   * that names the next location: no other write may follow it, or the last write would put the
   * room back here.
   */
  handingOff: boolean;
  /** Set while a drain's move waits for the game's next safe point. */
  moving: boolean;
  /**
   * Set while a readiness wait runs for this room: one at a time, so a host who cancels and starts
   * again repeatedly never stacks health checks (the running wait serves the new start).
   */
  awaitingHost: boolean;
  /** Where host ready found the realtime pool: the start hand-off's target. */
  handOffTo: { readonly url: string; readonly build: string } | null;
  /**
   * The drain target this room's game gave no snapshot for (too large): it is not frozen again for
   * that build. Cleared when the drain ends, so a later release tries. (A game never ends and starts
   * again in one `LiveRoom`: each game start builds a new one, with this `null`.)
   */
  unmovableFor: string | null;
  /** Members whose connection dropped here: their next join is a reconnect (the metrics line). */
  readonly dropped: Set<string>;
}

/** What one game's rooms did this minute, for the metrics line. */
interface Activity {
  messages: number;
  reconnects: number;
  readonly tickMs: number[];
}

/** Where a code resolves: a room in this process, a room elsewhere, or nothing. */
type Found = LiveRoom | { readonly migrate: string } | null;

const REJECTION_ERRORS: Readonly<Record<RoomRejection, ErrorReason>> = {
  "room-closed": "room-not-found",
  "identity-mismatch": "identity-mismatch",
  "not-a-member": "not-a-member",
  "not-host": "not-host",
  "invalid-target": "invalid-target",
  "invalid-state": "invalid-state",
  "not-enough-players": "not-enough-players",
};

/** Whether `playerId` is a member of `live` with this token hash. */
function isMember(live: LiveRoom | undefined, playerId: string, tokenHash: string): boolean {
  return live?.room.members.some((m) => m.playerId === playerId && m.tokenHash === tokenHash) ?? false;
}

function send(client: ClientConnection, message: ServerMessage): void {
  client.connection.send(JSON.stringify(message));
}

/** Sends a game message on the client's DataChannel when it is open, else as a WebSocket binary frame. */
function sendGame(client: ClientConnection, bytes: Uint8Array): void {
  if (client.datagram?.isOpen() === true && client.datagram.send(bytes)) return;
  client.connection.sendBinary(bytes);
}

/** Ends a connection's membership or presence: tells it why and closes the connection. */
function detach(client: ClientConnection, reason: RemovedReason): void {
  client.member = null;
  client.datagram?.close();
  send(client, { type: "removed", reason });
  client.connection.close(1000, reason);
}

function seatsOf(room: Room): number[] {
  return room.members.flatMap((m) => (m.seat === null ? [] : [m.seat]));
}

/** How often the standard pool may ask for the realtime VM to start (a no-op while it runs). */
export const WAKE_INTERVAL_MS = 30_000;
/** How long a start waits for the realtime pool when the options name no timeout (a local stack). */
export const DEFAULT_START_TIMEOUT_MS = 5_000;
/** One health check while a start waits for the realtime pool. */
const HEALTH_ATTEMPT_MS = 5_000;
/** The pause between two health checks while a start waits. */
const HEALTH_POLL_MS = 1_000;

export function createRoomServer(options: RoomServerOptions): RoomServer {
  const { logger, store } = options;
  const limits: Limits = { ...LIMITS, ...options.limits };
  const now = options.now ?? Date.now;
  const randomBytes = options.randomBytes ?? ((size: number) => new Uint8Array(nodeRandomBytes(size)));
  const games = new Map(options.games.map((g) => [g.id, g]));
  const allowedOrigins = new Set(options.allowedOrigins);
  const location: RoomLocation = { pool: options.pool, hostUrl: options.publicUrl, build: options.build };
  const hashIp = createIpHasher(now);
  const realtimePool = options.handOff?.pool ?? httpRealtimePool();
  const logOnce = throttle(10_000, now);

  const rooms = new Map<RoomCode, LiveRoom>();
  /** Rooms being read back from the store, so two joins never restore one room twice. */
  const restoring = new Map<RoomCode, Promise<Found>>();
  /** Rate-limit buckets by key, with their rates so idle ones can be pruned. */
  const buckets = new Map<string, { readonly rates: readonly Rate[]; readonly buckets: readonly Bucket[] }>();
  /** Rooms this process created per game, for the injected fault. */
  const createdOf = new Map<string, number>();
  const connectionsPerIp = new Map<string, number>();
  let failedLookups: WindowCount | undefined;
  /** The last `ClientConnection.id` given out. */
  let nextConnectionId = 0;
  /** From the release manifest: whether this process drains, where its rooms go, the hand-off target. */
  let draining = false;
  let drainTarget: Release | null = null;
  let manifestHandOff: Release | null = null;
  /** This minute's activity by game id (`metrics.ts`). */
  let activity = new Map<string, Activity>();
  /** When each client error (by `clientErrorKey`) was last logged; repeats within `clientErrorSampleMs` are not. */
  const clientErrorsLogged = new Map<string, number>();

  // --- limits -------------------------------------------------------------------------------

  /** Takes a token for `key` under `rates`; logs a refusal at most every 10 s per action. */
  function allow(key: string, rates: readonly Rate[], action: string): boolean {
    const taken = takeToken(buckets.get(key)?.buckets ?? [], rates, now());
    buckets.set(key, { rates, buckets: taken.buckets });
    if (!taken.allowed && logOnce(`refused:${action}`)) logger.log("WARNING", "rate limit refused", { action });
    return taken.allowed;
  }

  /** Drops buckets that are full again: keeping them changes nothing, and IP hashes rotate daily. */
  function pruneBuckets(): void {
    const t = now();
    for (const [key, entry] of buckets) if (bucketsRefilled(entry.buckets, entry.rates, t)) buckets.delete(key);
  }

  function lookupsPaused(): boolean {
    failedLookups = currentWindow(failedLookups, limits.failedLookupWindowMs, now());
    return failedLookups.count >= limits.failedLookupsPerHour;
  }

  function countFailedLookup(): void {
    failedLookups = countInWindow(failedLookups, limits.failedLookupWindowMs, now());
    if (failedLookups.count === limits.failedLookupsPerHour) {
      logger.log("ERROR", "failed code lookups reached the hourly cap; lookups refused until the hour ends", {
        cap: limits.failedLookupsPerHour,
      });
    }
  }

  // --- metrics ------------------------------------------------------------------------------

  function activityOf(gameId: string): Activity {
    let entry = activity.get(gameId);
    if (entry === undefined) {
      entry = { messages: 0, reconnects: 0, tickMs: [] };
      activity.set(gameId, entry);
    }
    return entry;
  }

  /** Counts a message from a member of a room here. */
  function countMessage(client: ClientConnection): void {
    const live = client.member === null ? undefined : rooms.get(client.member.code);
    if (live !== undefined) activityOf(live.room.gameId).messages += 1;
  }

  /** The game's tick durations so far go to this minute's activity: a room that ends mid-minute still counts. */
  function takeTicks(live: LiveRoom): void {
    const ticks = live.game?.drainTickDurations?.() ?? [];
    if (ticks.length > 0) addSamples(activityOf(live.room.gameId).tickMs, ticks);
  }

  /** Stops the room's game here (it ended, moved or this copy is stale), keeping its tick durations. */
  function stopGame(live: LiveRoom): void {
    takeTicks(live);
    live.game?.stop();
    live.game = null;
  }

  function reportMetrics(): void {
    const minutes = new Map<string, GameMinute>();
    const minuteOf = (gameId: string): GameMinute =>
      minutes.get(gameId) ?? { game: gameId, rooms: 0, players: 0, messages: 0, reconnects: 0, tickMs: [] };
    for (const live of rooms.values()) {
      const gameId = live.room.gameId;
      takeTicks(live);
      const m = minuteOf(gameId);
      minutes.set(gameId, { ...m, rooms: m.rooms + 1, players: m.players + live.connections.size });
    }
    for (const [gameId, a] of activity)
      minutes.set(gameId, { ...minuteOf(gameId), messages: a.messages, reconnects: a.reconnects, tickMs: a.tickMs });
    activity = new Map();
    for (const fields of metricsLines([...minutes.values()])) logger.log("INFO", METRICS_MESSAGE, fields);
  }

  // --- rooms ----------------------------------------------------------------------------------

  function persist(live: LiveRoom): void {
    if (live.handingOff) return;
    const closedAt = live.room.status === "closed" ? now() : null;
    const record = recordFromRoom(live.room, location, closedAt, live.epoch);
    live.writes = live.writes
      .then(async () => ((await store.put(record, { epoch: live.epoch, location })) ? undefined : evict(live)))
      .catch((error: unknown) => {
        logger.log("ERROR", "room record write failed", { roomId: live.room.code, error: String(error) });
      });
  }

  /**
   * The record moved on without this process (another process claimed the room, ADR-0007 →
   * `RoomHandoff`): this copy is stale. It stops, and its members follow the record.
   */
  async function evict(live: LiveRoom): Promise<void> {
    const code = live.room.code;
    if (rooms.get(code) === live) rooms.delete(code);
    live.handingOff = true; // nothing of this copy is written again
    stopGame(live);
    const record = await store.get(code).catch(() => null);
    const url = record !== null && record.status !== "closed" ? record.location.hostUrl : null;
    for (const client of live.connections.values()) {
      if (url === null) detach(client, "closed");
      else {
        client.member = null;
        send(client, { type: "migrate", url });
        client.connection.close(1000, "migrate");
      }
    }
    live.connections.clear();
    logger.log("WARNING", "room record moved on by another process; this copy stopped", { roomId: code });
  }

  function broadcast(live: LiveRoom): void {
    live.seq += 1;
    const room = toRoomView(live.room);
    for (const [playerId, client] of live.connections)
      send(client, { type: "room", seq: live.seq, you: playerId, room });
    live.game?.setSeats(seatsOf(live.room));
  }

  function runEffects(live: LiveRoom, effects: readonly RoomEffect[]): void {
    const code = live.room.code;
    // Removals first, so a removed member does not get the broadcast that follows.
    for (const effect of effects) {
      if (effect.type !== "removed") continue;
      logger.log("INFO", effect.reason === "kicked" ? "member kicked" : "member left", {
        roomId: code,
        playerId: effect.playerId,
      });
      const client = live.connections.get(effect.playerId);
      live.connections.delete(effect.playerId);
      live.dropped.delete(effect.playerId); // no longer a member: a later join is a new one
      if (client !== undefined) {
        live.game?.disconnect?.(client.id);
        detach(client, effect.reason);
      }
    }
    for (const effect of effects) {
      if (effect.type === "persist") persist(live);
      else if (effect.type === "broadcast") broadcast(live);
      else if (effect.type === "awaitHost") void awaitHost(live);
      else if (effect.type === "handOff") void handOff(live);
      else if (effect.type === "startFailed") startFailed(live, effect.reason);
      else if (effect.type === "closed") {
        logger.log("INFO", "room closed", { roomId: code, reason: effect.reason });
        for (const client of live.connections.values()) detach(client, "closed");
        live.connections.clear();
        stopGame(live);
        rooms.delete(code);
      }
    }
  }

  function apply(live: LiveRoom, event: RoomEvent): RoomRejection | null {
    const outcome = reduceRoom(live.room, event);
    if (!outcome.ok) return outcome.reason;
    live.room = outcome.room;
    runEffects(live, outcome.effects);
    return null;
  }

  /**
   * The live room for a code: in this process, or read back from its open record. A room whose
   * record places it in the other pool resolves to a `migrate`. A room handed off to this pool is
   * claimed here: it begins its game (ADR-0007 → `RoomHandoff`: one claim path).
   */
  async function findRoom(code: RoomCode): Promise<Found> {
    const live = rooms.get(code);
    if (live !== undefined) return live;
    let pending = restoring.get(code);
    if (pending === undefined) {
      pending = (async (): Promise<Found> => {
        const record = await store.get(code);
        const again = rooms.get(code);
        if (again !== undefined) return again;
        if (record === null || record.status === "closed") return null;
        if (record.location.pool !== options.pool || record.location.build !== options.build)
          return { migrate: record.location.hostUrl };
        return claim(record);
      })().finally(() => restoring.delete(code));
      restoring.set(code, pending);
    }
    return pending;
  }

  /**
   * Takes a room over from its record (ADR-0007 → `RoomHandoff`: one claim path for the start
   * hand-off, a drain's move, a restart): writes this process's location with the next epoch, on
   * the condition that the record is still the one read, so any other holder's next write fails.
   * Another claim got there first: the join follows the record.
   */
  async function claim(record: RoomRecord): Promise<Found> {
    const epoch = record.epoch + 1;
    if (await store.put({ ...record, location, epoch }, record)) return restore(record, epoch);
    const again = await store.get(record.code);
    if (again === null || again.status === "closed") return null;
    return { migrate: again.location.hostUrl };
  }

  function restore(record: RoomRecord, epoch: number): LiveRoom {
    const restored: LiveRoom = {
      room: roomFromRecord(record, now()),
      seq: 0,
      connections: new Map(),
      writes: Promise.resolve(),
      epoch,
      game: null,
      handingOff: false,
      moving: false,
      unmovableFor: null,
      awaitingHost: false,
      handOffTo: null,
      dropped: new Set(),
    };
    rooms.set(restored.room.code, restored);
    const roomId = restored.room.code;
    if (restored.room.status === "starting" && options.runtime !== undefined) {
      // The claim: the game must start here, or the room goes back to Lobby on this pool. This pool
      // has no hand-off target, so a Start there answers start-failed: the players make a new room
      // (moving a room back to the standard pool is #28's release migration).
      startGame(restored);
      if (restored.game === null) apply(restored, { type: "startFailed", reason: "handOff", now: now() });
      else {
        apply(restored, { type: "begin", now: now() });
        logger.log("INFO", "room hand-off claimed", { roomId, epoch: restored.epoch });
      }
    } else if (restored.room.status === "starting") {
      // A start that never reached the other pool (this process stopped mid hand-off): back to Lobby.
      apply(restored, { type: "startFailed", reason: "handOff", now: now() });
      logger.log("WARNING", "unfinished start hand-off undone", { roomId });
    } else {
      logger.log("INFO", "room restored from its record", { roomId });
      // A room a release moved in its game runs on from the safe point the record carries.
      if (restored.room.status === "inGame") startGame(restored, record.snapshot ?? undefined);
    }
    return restored;
  }

  function startGame(live: LiveRoom, from?: RoomSnapshot): void {
    if (live.game !== null || options.runtime === undefined) return;
    const output: GameOutput = {
      sendEach: (encode) => {
        for (const client of live.connections.values()) {
          const bytes = encode({ id: client.id, protocol: client.protocol ?? MIN_PROTOCOL_VERSION });
          if (bytes !== null) sendGame(client, bytes);
        }
      },
    };
    live.game = options.runtime.start(live.room.gameId, output, from);
    const roomId = live.room.code;
    if (live.game === null) {
      logger.log("ERROR", "no runtime for the room's game", { roomId, game: live.room.gameId });
      return;
    }
    live.game.setSeats(seatsOf(live.room));
    if (from === undefined) logger.log("INFO", "game started", { roomId, game: live.room.gameId });
    else if (live.game.resumed === true)
      logger.log("INFO", "game resumed at its safe point", {
        roomId,
        tick: from.tick,
        ...(from.hash === undefined ? {} : { hash: from.hash }),
      });
    else
      // A move happens only to a build that names the snapshot's simVersion, so this is a fault.
      logger.log("ERROR", "room snapshot not readable here; the game began again", {
        roomId,
        simVersion: from.simVersion,
      });
  }

  /**
   * Starting waits for the realtime pool (ADR-0017 → Starting; ADR-0007 → Starting the VM): asks
   * its health at once, so a start to a VM that is up already waits for nothing, then again every
   * `pollMs`, asking the VM to start meanwhile, until the pool answers (host ready) or the start
   * ends: room-core's tick times it out at its deadline, the host cancels it, or this process
   * closes. One wait per room: a start while one runs is served by it.
   */
  async function awaitHost(live: LiveRoom): Promise<void> {
    const target = options.handOff;
    const waiting = (): boolean => {
      const attempt = live.room.startAttempt;
      if (closed || rooms.get(live.room.code) !== live || attempt === null || attempt.hostReady) return false;
      // Past the deadline the next tick ends the start; checked here too, so no tick means no wait.
      return now() < attempt.deadline;
    };
    if (target === undefined) {
      // Unreachable: a start without a hand-off target is refused before room-core sees it.
      if (waiting()) apply(live, { type: "startFailed", reason: "handOff", now: now() });
      return;
    }
    if (live.awaitingHost) return;
    live.awaitingHost = true;
    try {
      while (waiting()) {
        const url = manifestHandOff?.url ?? target.realtimeUrl;
        const build = await realtimePool.build(url, HEALTH_ATTEMPT_MS);
        if (!waiting()) return;
        if (build !== null) {
          live.handOffTo = { url, build };
          apply(live, { type: "hostReady", now: now() });
          return;
        }
        wakeRealtime();
        // Unref'd: a wait never keeps the process alive on its own.
        await new Promise((resolve) => setTimeout(resolve, target.pollMs ?? HEALTH_POLL_MS).unref());
      }
    } finally {
      live.awaitingHost = false;
    }
  }

  /** The start went back to Lobby (room-core): the host hears it and can try again. */
  function startFailed(live: LiveRoom, reason: "timeout" | "handOff"): void {
    logger.log("WARNING", "start hand-off failed", { roomId: live.room.code, reason });
    // The realtime pool did not answer in time (stopped by a cost guard, or not up): the start is
    // refused for capacity, the dashboard's busy count (ADR-0013 → Signals; #51 adds its reasons).
    if (reason === "timeout")
      logger.log("WARNING", "lobby busy", { game: live.room.gameId, reason: "realtime-unavailable" });
    const host = live.room.hostId === null ? undefined : live.connections.get(live.room.hostId);
    if (host !== undefined) send(host, { type: "error", reason: "start-failed" });
  }

  /**
   * The start hand-off (ADR-0017 → Room runtime; ADR-0007 → `RoomHandoff` through the record),
   * once the realtime pool is ready: the record names the realtime pool as the room's location with
   * the next epoch, every member is told to `migrate`, and the room leaves this process. The
   * realtime pool claims it on the first join. A member who misses the `migrate` (a closed tab, a
   * slow network) is sent on by the record when they come back. If the write fails, the room goes
   * back to Lobby and the host hears why.
   *
   * The realtime record is the last write this process makes for the room: it runs in the room's
   * write chain and `persist` stops once it is queued. It carries the expected-epoch precondition,
   * like every write: when another process claimed the room meanwhile, this copy stops (`evict`).
   */
  async function handOff(live: LiveRoom): Promise<void> {
    const code = live.room.code;
    const target = live.handOffTo;
    if (target === null || rooms.get(code) !== live || live.room.status !== "starting") return;
    const to: RoomLocation = { pool: "realtime", hostUrl: target.url, build: target.build };
    live.handingOff = true;
    const write = live.writes.then(() =>
      store.put(recordFromRoom(live.room, to, null, live.epoch + 1), { epoch: live.epoch, location }),
    );
    live.writes = write.then(
      () => undefined,
      () => undefined,
    );
    try {
      if (!(await write)) {
        await evict(live);
        return;
      }
    } catch (error) {
      logger.log("ERROR", "room record write failed", { roomId: code, error: String(error) });
      live.handingOff = false;
      // Everyone left during the write and the room closed: save that close, skipped meanwhile.
      if (rooms.get(code) !== live) {
        persist(live);
        return;
      }
      apply(live, { type: "startFailed", reason: "handOff", now: now() });
      return;
    }
    if (rooms.get(code) !== live) {
      // Everyone left while the record was written, and the room closed: record that instead.
      live.handingOff = false;
      persist(live);
      return;
    }
    rooms.delete(code);
    for (const client of live.connections.values()) {
      client.member = null;
      send(client, { type: "migrate", url: target.url });
      client.connection.close(1000, "migrate");
    }
    live.connections.clear();
    logger.log("INFO", "room handed off", { roomId: code, pool: "realtime", epoch: live.epoch + 1 });
  }

  /**
   * A drain's move (ADR-0007 → Drain by pull; ADR-0017 → Safe points and migration): a room goes to
   * the build the manifest names at a safe point. A lobby is one; a room in a game waits for the
   * game's next safe point, where the game freezes and its snapshot goes into the record. The record
   * names that build's URL with the next epoch, the members are told to `migrate`, and the target
   * claims the room on the first join and runs the game on from the snapshot. A room in a game stays
   * here until its game ends when in-game moves are off, when the target does not name the game's
   * `simVersion` as its own (rule 1 of `live-compatibility.md`: it could not read the snapshot), or
   * when the game cannot freeze or gives no snapshot. `true` when the room left.
   */
  async function moveRoom(live: LiveRoom, to: Release): Promise<boolean> {
    const code = live.room.code;
    if (to.url === undefined || live.handingOff || live.moving || rooms.get(code) !== live) return false;
    let snapshot: RoomSnapshot | null = null;
    const running = live.game;
    if (live.room.status === "inGame") {
      if (options.inGameMoves !== true || live.unmovableFor === to.build || running?.freezeAtSafePoint === undefined)
        return false;
      const simVersion = running.welcome.type === "realtime" ? running.welcome.simVersion : undefined;
      if (simVersion === undefined || to.simVersions?.[live.room.gameId] !== simVersion) return false;
      live.moving = true;
      snapshot = await running.freezeAtSafePoint();
      live.moving = false;
      if (snapshot === null) {
        if (rooms.get(code) === live && live.game === running) {
          live.unmovableFor = to.build;
          logger.log("WARNING", "room snapshot too large; the room stays until its game ends", { roomId: code });
        }
        return false;
      }
      // The room ended or another process took it while the game ran to its safe point, or the
      // manifest no longer names this target (a rollback): the game runs on here.
      const target = drainTarget;
      if (
        rooms.get(code) !== live ||
        live.handingOff ||
        live.room.status !== "inGame" ||
        live.game !== running ||
        !draining ||
        target?.build !== to.build ||
        target.url !== to.url
      ) {
        running.thaw?.();
        return false;
      }
    } else if (live.room.status !== "lobby") return false;
    const status = live.room.status;
    const next: RoomLocation = { pool: options.pool, hostUrl: to.url, build: to.build };
    live.handingOff = true;
    const write = live.writes.then(() =>
      store.put(recordFromRoom(live.room, next, null, live.epoch + 1, snapshot), { epoch: live.epoch, location }),
    );
    live.writes = write.then(
      () => undefined,
      () => undefined,
    );
    let moved: boolean;
    try {
      moved = await write;
    } catch (error) {
      logger.log("ERROR", "room record write failed", { roomId: code, error: String(error) });
      live.handingOff = false;
      running?.thaw?.();
      return false;
    }
    if (!moved) {
      await evict(live);
      return true;
    }
    rooms.delete(code);
    stopGame(live);
    for (const client of live.connections.values()) {
      client.member = null;
      send(client, { type: "migrate", url: to.url });
      client.connection.close(1000, "migrate");
    }
    live.connections.clear();
    if (live.room.status !== status) logger.log("WARNING", "room changed while it moved", { roomId: code });
    logger.log("INFO", "room moved to the manifest's build", {
      roomId: code,
      toBuild: to.build,
      epoch: live.epoch + 1,
      ...(snapshot === null ? {} : { tick: snapshot.tick }),
      ...(snapshot?.hash === undefined ? {} : { hash: snapshot.hash }),
    });
    return true;
  }

  function drainRooms(): void {
    const to = drainTarget;
    if (!draining || to === null) return;
    for (const live of rooms.values()) void moveRoom(live, to);
  }

  let manifestFailures = 0;
  async function pollManifest(): Promise<void> {
    const source = options.manifest;
    if (source === undefined) return;
    let manifest: ReleaseManifest | null;
    try {
      manifest = await source.read();
      manifestFailures = 0;
    } catch (error) {
      manifestFailures += 1;
      // Keep the last state; say so once, then every 10th failure (every 5 minutes at 30 s).
      if (manifestFailures % 10 === 1) logger.log("WARNING", "release manifest read failed", { error: String(error) });
      return;
    }
    const state =
      manifest === null ? { draining: false, target: null } : poolState(manifest, options.pool, options.build);
    manifestHandOff = manifest === null ? null : handOffTarget(manifest, options.build);
    if (state.draining !== draining)
      logger.log("INFO", state.draining ? "draining: the release manifest names another build" : "no longer draining", {
        target: state.target?.build ?? null,
      });
    if (!state.draining) for (const live of rooms.values()) live.unmovableFor = null;
    draining = state.draining;
    drainTarget = state.target;
    drainRooms();
  }

  let lastWake = Number.NEGATIVE_INFINITY;
  /** Set by `close`: readiness waits stop. */
  let closed = false;
  /** Asks for the realtime VM to start; throttled, never awaited, and never fails the caller. */
  function wakeRealtime(): void {
    if (options.handOff === undefined || now() - lastWake < WAKE_INTERVAL_MS) return;
    lastWake = now();
    realtimePool
      .wake()
      .catch((error: unknown) => logger.log("WARNING", "realtime VM start failed", { error: String(error) }));
  }

  async function issueRoom(game: RoomGame): Promise<RoomCode | null> {
    for (let attempt = 0; attempt < limits.codeDrawAttempts; attempt++) {
      const code = drawRoomCode(randomBytes(12));
      if (code === null || rooms.has(code)) continue;
      const roomLimits = { maxPlayers: game.players.max, seatHoldMs: game.players.seatHoldMs ?? DEFAULT_SEAT_HOLD_MS };
      const room = createRoom({ code, gameId: game.id, limits: roomLimits, now: now() });
      if (!(await store.create(recordFromRoom(room, location, null, 0)))) continue;
      rooms.set(code, {
        room,
        seq: 0,
        connections: new Map(),
        writes: Promise.resolve(),
        epoch: 0,
        game: null,
        handingOff: false,
        moving: false,
        unmovableFor: null,
        awaitingHost: false,
        handOffTo: null,
        dropped: new Set(),
      });
      logger.log("INFO", "room created", { roomId: code, game: game.id });
      // Players gather in the lobby while the VM boots (43–46 s, ADR-0007).
      if (game.hosting.pool === "realtime") wakeRealtime();
      return code;
    }
    return null;
  }

  // --- control channel ------------------------------------------------------------------------

  async function handleJoin(
    client: ClientConnection,
    message: Extract<ClientMessage, { type: "join" }>,
  ): Promise<void> {
    if (client.member !== null) {
      send(client, { type: "error", reason: "invalid-message" });
      return;
    }
    const code = parseRoomCode(message.code);
    const tokenHash = hashToken(message.identityToken);
    // A member coming back to a room this process holds resolves no unknown code: no join charge.
    const returning = code !== null && isMember(rooms.get(code), message.playerId, tokenHash);
    if (!returning) {
      if (!allow(`join:${client.ipHash}`, limits.joinPerIp, "join") || lookupsPaused()) {
        send(client, { type: "error", reason: "rate-limited" });
        return;
      }
      if (!allow("lookups", limits.lookupsPerProcess, "lookup")) {
        send(client, { type: "error", reason: "rate-limited" });
        return;
      }
    }
    const nickname = normalizeNickname(message.nickname);
    if (nickname === null) {
      send(client, { type: "error", reason: "invalid-nickname" });
      return;
    }

    const live = code === null ? null : await findRoom(code);
    // The connection may have closed while the store was read; its onClose saw no member.
    if (client.closed) return;
    if (live === null) {
      countFailedLookup();
      send(client, { type: "error", reason: "room-not-found" });
      return;
    }
    if ("migrate" in live) {
      send(client, { type: "migrate", url: live.migrate });
      return;
    }
    // A room leaving this process (a hand-off or a drain's move in flight) takes no joiner: once its
    // record is written, the joiner follows the record. A draining process takes no new joiners
    // either: its lobby room moves first, and the joiner follows it.
    if (live.handingOff) await live.writes;
    const to = drainTarget;
    const leaving =
      live.handingOff ||
      rooms.get(live.room.code) !== live ||
      (draining && to?.url !== undefined && live.room.status === "lobby" && (await moveRoom(live, to)));
    if (client.closed) return;
    if (leaving) {
      const record = await store.get(live.room.code);
      if (record === null || record.status === "closed") {
        send(client, { type: "error", reason: "room-not-found" });
        return;
      }
      send(client, { type: "migrate", url: record.location.hostUrl });
      return;
    }
    const { playerId } = message;
    const outcome = reduceRoom(live.room, {
      type: "join",
      playerId,
      nickname,
      tokenHash,
      now: now(),
    });
    if (!outcome.ok) {
      if (outcome.reason === "room-closed") countFailedLookup();
      send(client, { type: "error", reason: REJECTION_ERRORS[outcome.reason] });
      return;
    }
    // A second tab of the same browser identity takes the member over (ADR-0017).
    const previous = live.connections.get(playerId);
    if (previous !== undefined) {
      live.game?.disconnect?.(previous.id);
      detach(previous, "replaced");
    }
    live.room = outcome.room;
    client.member = { code: live.room.code, playerId };
    live.connections.set(playerId, client);
    if (live.dropped.delete(playerId)) activityOf(live.room.gameId).reconnects += 1;
    logger.log("INFO", "member joined", { roomId: live.room.code, playerId });
    runEffects(live, outcome.effects);
    if (live.game !== null) send(client, live.game.welcome);
  }

  function handleMemberAction(
    client: ClientConnection,
    message: Exclude<ClientMessage, { type: "hello" | "join" }>,
  ): void {
    const member = client.member;
    const live = member === null ? undefined : rooms.get(member.code);
    if (member === null || live === undefined) {
      send(client, { type: "error", reason: "not-a-member" });
      return;
    }
    if (message.type === "rtc") {
      handleSignal(client, live, message.signal);
      return;
    }
    const t = now();
    if (message.type === "restart") {
      restartGame(client, live, member.playerId, t);
      return;
    }
    let event: RoomEvent;
    if (message.type === "start") {
      // Only a realtime-pool game starts for now: event-driven games wait for `sync-event`.
      const game = games.get(live.room.gameId);
      if (game?.hosting.pool !== "realtime" || options.handOff === undefined) {
        send(client, { type: "error", reason: "start-failed" });
        return;
      }
      const timeoutMs = options.handOff.timeoutMs ?? DEFAULT_START_TIMEOUT_MS;
      event = { type: "start", by: member.playerId, minPlayers: game.players.min, timeoutMs, now: t };
    } else if (message.type === "cancelStart") event = { type: "cancelStart", by: member.playerId, now: t };
    else if (message.type === "leave") event = { type: "leave", playerId: member.playerId, now: t };
    else if (message.type === "kick") event = { type: "kick", by: member.playerId, target: message.playerId, now: t };
    else event = { type: "transferHost", by: member.playerId, target: message.playerId, now: t };
    const rejection = apply(live, event);
    if (rejection !== null) send(client, { type: "error", reason: REJECTION_ERRORS[rejection] });
  }

  /**
   * The host's restart (#301): room-core checks who asks and the room's state; the running game
   * takes it between two ticks. A room leaving this process, a game frozen for a drain's move (its
   * snapshot is already taken: a restart now would be lost with the move) or a game without a
   * restart answers `invalid-state`, and the game runs on unchanged.
   */
  function restartGame(client: ClientConnection, live: LiveRoom, by: string, t: number): void {
    const outcome = reduceRoom(live.room, { type: "restart", by, now: t });
    if (!outcome.ok) {
      send(client, { type: "error", reason: REJECTION_ERRORS[outcome.reason] });
      return;
    }
    live.room = outcome.room;
    const restarted =
      outcome.effects.some((e) => e.type === "restartGame") && !live.handingOff && live.game?.restart?.() === true;
    if (!restarted) {
      send(client, { type: "error", reason: "invalid-state" });
      return;
    }
    logger.log("INFO", "game restarted", { roomId: live.room.code, playerId: by });
  }

  /** WebRTC signalling for the game channel: an offer opens the client's DataChannel peer. */
  function handleSignal(client: ClientConnection, live: LiveRoom, signal: RtcSignal): void {
    const datagrams = options.datagrams;
    if (datagrams === undefined || live.game === null) return;
    if (signal.kind !== "offer") {
      client.datagram?.signal(signal);
      return;
    }
    client.datagram?.close();
    const peer = datagrams.open(`room-${live.room.code}`, {
      signal: (answer) => send(client, { type: "rtc", signal: answer }),
      message: (bytes) => receiveGame(client, bytes, (reply) => peer.send(reply)),
      open: () => {},
      close: () => {
        if (client.datagram === peer) client.datagram = null;
      },
    });
    client.datagram = peer;
    peer.signal(signal);
  }

  /** A game message from a member, on either channel, rate-limited per connection. */
  function receiveGame(client: ClientConnection, bytes: Uint8Array, reply: (bytes: Uint8Array) => void): void {
    const taken = takeToken(client.gameMessages, limits.gameMessagesPerConnection, now());
    client.gameMessages = taken.buckets;
    if (!taken.allowed) {
      if (logOnce(`game-flood:${client.ipHash}`))
        logger.log("WARNING", "game messages dropped over the rate limit", {});
      return;
    }
    const member = client.member;
    const live = member === null ? undefined : rooms.get(member.code);
    if (member === null || live?.game == null) return;
    activityOf(live.room.gameId).messages += 1;
    const seat = live.room.members.find((m) => m.playerId === member.playerId)?.seat ?? null;
    const from = { id: client.id, protocol: client.protocol ?? MIN_PROTOCOL_VERSION };
    const dropped = live.game.receive(from, seat, bytes, reply);
    // A summary only, never the payload (security-privacy.md → Server authority 2).
    if (dropped !== null && logOnce(`game-invalid:${client.ipHash}`))
      logger.log("WARNING", "invalid game message dropped", { roomId: live.room.code, reason: dropped });
  }

  async function handleText(client: ClientConnection, text: string): Promise<void> {
    const parsed = parseClientMessage(text);
    if (!parsed.ok) {
      // A summary without the payload: it may carry an identity token.
      if (logOnce(`invalid:${client.ipHash}`))
        logger.log("WARNING", "invalid control message dropped", { reason: parsed.reason });
      return send(client, { type: "error", reason: "invalid-message" });
    }
    const { message } = parsed;
    if (message.type === "hello") {
      if (client.protocol !== null) return send(client, { type: "error", reason: "invalid-message" });
      const protocol = negotiateProtocol(message.protocol);
      if (protocol === null) {
        send(client, { type: "reject", reason: "protocol-unsupported" });
        return client.connection.close(1008, "protocol-unsupported");
      }
      client.protocol = protocol;
      return send(client, { type: "welcome", protocol, build: options.build });
    }
    if (client.protocol === null) return send(client, { type: "error", reason: "invalid-message" });
    if (message.type === "join") return handleJoin(client, message);
    return handleMemberAction(client, message);
  }

  function onConnection(connection: Connection, request: IncomingMessage): void {
    const ipHash = hashIp(clientIp(request, options.trustProxy));
    connectionsPerIp.set(ipHash, (connectionsPerIp.get(ipHash) ?? 0) + 1);
    const client: ClientConnection = {
      id: (nextConnectionId += 1),
      connection,
      ipHash,
      protocol: null,
      member: null,
      messages: [],
      gameMessages: [],
      datagram: null,
      closed: false,
      queue: Promise.resolve(),
    };

    connection.onMessage((text) => {
      const taken = takeToken(client.messages, limits.messagesPerConnection, now());
      client.messages = taken.buckets;
      if (!taken.allowed) {
        if (logOnce(`flood:${ipHash}`)) logger.log("WARNING", "control messages dropped over the rate limit", {});
        return;
      }
      countMessage(client);
      client.queue = client.queue
        .then(() => handleText(client, text))
        .catch((error: unknown) => logger.log("ERROR", "control message failed", { error: String(error) }));
    });

    if (options.runtime !== undefined) {
      connection.onBinary((bytes) => receiveGame(client, bytes, (reply) => connection.sendBinary(reply)));
    }

    connection.onClose((cause) => {
      client.closed = true;
      client.datagram?.close();
      const left = (connectionsPerIp.get(ipHash) ?? 1) - 1;
      if (left <= 0) connectionsPerIp.delete(ipHash);
      else connectionsPerIp.set(ipHash, left);
      const member = client.member;
      client.member = null;
      // The path to the peer died unseen (#315): say so, with the room it was in.
      if (cause === "no-pong")
        logger.log(
          "WARNING",
          "connection dropped: no answer to the heartbeat",
          member === null ? {} : { roomId: member.code, playerId: member.playerId },
        );
      if (member === null) return;
      const live = rooms.get(member.code);
      if (live === undefined || live.connections.get(member.playerId) !== client) return;
      live.connections.delete(member.playerId);
      live.game?.disconnect?.(client.id);
      live.dropped.add(member.playerId);
      apply(live, { type: "disconnect", playerId: member.playerId, now: now() });
    });
  }

  // --- HTTP -----------------------------------------------------------------------------------

  /** A request's origin is fine when it is on the allow list, or absent (not a browser). */
  function originAllowed(request: IncomingMessage): boolean {
    const origin = request.headers.origin;
    return origin === undefined || allowedOrigins.has(origin);
  }

  function json(response: ServerResponse, status: number, body: unknown, request: IncomingMessage): void {
    const origin = request.headers.origin;
    const headers: Record<string, string> = {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      vary: "Origin",
    };
    if (origin !== undefined && allowedOrigins.has(origin)) headers["access-control-allow-origin"] = origin;
    response.writeHead(status, headers).end(status === 204 ? undefined : JSON.stringify(body));
  }

  function apiError(
    response: ServerResponse,
    status: number,
    error: ApiError["error"],
    request: IncomingMessage,
  ): void {
    json(response, status, { error } satisfies ApiError, request);
  }

  async function readBody(request: IncomingMessage, maxBytes = limits.maxRequestBytes): Promise<string | null> {
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      if (!Buffer.isBuffer(chunk)) return null;
      size += chunk.length;
      if (size > maxBytes) return null;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  async function createRoomRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const ipHash = hashIp(clientIp(request, options.trustProxy));
    if (!allow(`create:${ipHash}`, limits.createPerIp, "create")) {
      apiError(response, 429, "rate-limited", request);
      return;
    }
    const body = await readBody(request);
    let input: unknown = null;
    try {
      input = body === null ? null : JSON.parse(body);
    } catch {
      // stays null: invalid request
    }
    const parsed = createRoomRequestSchema.safeParse(input);
    if (!parsed.success) {
      apiError(response, 400, "invalid-request", request);
      return;
    }
    const game = games.get(parsed.data.gameId);
    if (game === undefined) {
      apiError(response, 400, "unknown-game", request);
      return;
    }
    const created = createdOf.get(game.id) ?? 0;
    if (faultFails(options.fault, game.id, created)) {
      logger.log("WARNING", "room creation failed by injection (rollback drill)", { gameId: game.id, created });
      // Not an `ApiError`: a staging drill's marker, never a protocol value.
      json(response, 503, { error: "fault-injected" }, request);
      return;
    }
    createdOf.set(game.id, created + 1);
    const code = await issueRoom(game);
    if (code === null) throw new Error("no free room code after several draws");
    json(response, 201, { code } satisfies CreateRoomResponse, request);
  }

  /**
   * `POST /api/client-errors` (ADR-0013 → Errors): a browser error, at most 4 KB, limited per IP
   * hash and per process, repeats sampled, logged as an Error Reporting event without the IP.
   * Answers 204 whether the report was logged or sampled out. The browser posts it as `text/plain`,
   * a simple request with no preflight.
   */
  async function clientErrorRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const ipHash = hashIp(clientIp(request, options.trustProxy));
    if (!allow(`client-error:${ipHash}`, limits.clientErrorsPerIp, "client-error")) {
      apiError(response, 429, "rate-limited", request);
      return;
    }
    const body = await readBody(request, CLIENT_ERROR_MAX_BYTES);
    const report = body === null ? null : parseClientError(body);
    if (report === null) {
      apiError(response, 400, "invalid-request", request);
      return;
    }
    // A repeat within the sample time is not logged; an error the process limit refuses is not
    // marked, so its next report may be.
    const key = clientErrorKey(report);
    const t = now();
    const last = clientErrorsLogged.get(key);
    if (
      (last === undefined || t - last >= limits.clientErrorSampleMs) &&
      allow("client-errors", limits.clientErrorsPerProcess, "client-errors")
    ) {
      if (clientErrorsLogged.size >= 10_000) clientErrorsLogged.clear(); // bounded under a flood of keys
      clientErrorsLogged.set(key, t);
      // The event's own `message` (the stack) replaces this one.
      logger.log("ERROR", "client error", clientErrorEvent(report));
    }
    json(response, 204, null, request);
  }

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path === "/health" && request.method === "GET") {
      // The VM supervisor stops a container that is draining and holds no rooms (ADR-0007). Form B
      // reads `inGameMoves` off the old realtime build: without it a room in a game stays until
      // its game ends (live-compatibility.md rule 1), so the move into the new build is untested.
      const health = {
        status: "ok",
        build: options.build,
        pool: options.pool,
        draining,
        rooms: rooms.size,
        inGameMoves: options.inGameMoves === true,
      };
      return json(response, 200, health, request);
    }
    if (path.startsWith("/api/") && !originAllowed(request))
      return apiError(response, 403, "forbidden-origin", request);
    const createsRooms = options.createsRooms ?? true;
    const api = path === "/api/rooms" || path === "/api/client-errors";
    if (createsRooms && api && request.method === "OPTIONS") {
      // Allowed origins only (originAllowed refused the rest); a request without Origin gets no CORS header.
      const origin = request.headers.origin;
      response
        .writeHead(204, {
          ...(origin === undefined ? {} : { "access-control-allow-origin": origin }),
          "access-control-allow-methods": "POST",
          "access-control-allow-headers": "content-type",
          "access-control-max-age": "600",
          vary: "Origin",
        })
        .end();
      return;
    }
    if (createsRooms && path === "/api/rooms" && request.method === "POST") return createRoomRequest(request, response);
    if (createsRooms && path === "/api/client-errors" && request.method === "POST")
      return clientErrorRequest(request, response);
    return apiError(response, 404, "not-found", request);
  }

  const http = createServer((request, response) => {
    route(request, response).catch((error: unknown) => {
      logger.log("ERROR", "request failed", {
        path: new URL(request.url ?? "/", "http://localhost").pathname,
        error: String(error),
      });
      if (!response.headersSent) response.writeHead(500).end();
    });
  });

  const ws = attachWebSocketServer(http, {
    path: "/ws",
    maxFrameBytes: limits.maxFrameBytes,
    decide: (request) => {
      if (!originAllowed(request)) return { accept: false, status: 403 };
      const ipHash = hashIp(clientIp(request, options.trustProxy));
      if ((connectionsPerIp.get(ipHash) ?? 0) >= limits.connectionsPerIp) return { accept: false, status: 429 };
      return { accept: true };
    },
    onConnection,
    ...(options.heartbeatMs === undefined ? {} : { heartbeatMs: options.heartbeatMs }),
  });

  const tickMs = options.tickMs ?? 1_000;
  const ticker = setInterval(() => {
    // Deleting a closed room from the map while iterating is safe for a Map.
    for (const live of rooms.values()) apply(live, { type: "tick", now: now() });
  }, tickMs);
  ticker.unref();
  const pruner = setInterval(pruneBuckets, 60_000);
  pruner.unref();
  const metrics = setInterval(reportMetrics, METRICS_INTERVAL_MS);
  metrics.unref();

  async function sweep(): Promise<void> {
    try {
      const deleted = await store.deleteExpired(now());
      if (deleted > 0) logger.log("INFO", "expired room records deleted", { deleted });
    } catch (error) {
      logger.log("ERROR", "room record sweep failed", { error: String(error) });
    }
  }
  void sweep();
  const sweeper = setInterval(() => void sweep(), 3_600_000);
  sweeper.unref();
  void pollManifest();
  const poller = setInterval(() => void pollManifest(), options.manifest?.pollMs ?? MANIFEST_POLL_MS);
  poller.unref();

  return {
    listen: (port, host) =>
      new Promise((resolve, reject) => {
        http.once("error", reject);
        http.listen(port, host, () => {
          const address = http.address();
          if (address === null || typeof address === "string") {
            reject(new Error("not listening on a TCP port"));
            return;
          }
          logger.log("INFO", "room server listening", { port: address.port, pool: options.pool });
          resolve(address);
        });
      }),
    pollManifest,
    reportMetrics,
    close: async () => {
      closed = true;
      clearInterval(poller);
      clearInterval(ticker);
      clearInterval(pruner);
      clearInterval(metrics);
      clearInterval(sweeper);
      for (const live of rooms.values()) live.game?.stop();
      ws.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
      await Promise.all([...rooms.values()].map((live) => live.writes));
    },
  };
}
