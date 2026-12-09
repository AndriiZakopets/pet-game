// The room server shell (ADR-0017, ADR-0007 → `packages/room-server`): HTTP API, the control
// channel over WebSocket, the live rooms of this process and the room record store. Rules live in
// room-core; this file performs I/O, validates at the boundary and limits abuse. On the standard
// pool it hands a starting realtime room off through the room record; on the realtime pool it
// claims that room, runs its game behind the `GameRuntime` port and carries the game channel
// (binary WebSocket frames, or a DataChannel behind the `DatagramTransport` port).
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
  type RemovedReason,
  type RtcSignal,
  type ServerMessage,
  negotiateProtocol,
  toRoomView,
} from "@pet-game/room-protocol";
import { type Connection, attachWebSocketServer } from "@pet-game/transport-ws";
import { clientIp, createIpHasher, hashToken } from "./identity.ts";
import { LIMITS, type Limits } from "./limits.ts";
import { type Logger, throttle } from "./log.ts";
import { createRoomRequestSchema, parseClientMessage } from "./protocol-schema.ts";
import type { DatagramPeer, DatagramTransport, GameRuntime, RunningGame } from "./ports.ts";
import { type RoomLocation, type RoomRecord, type RoomStore, recordFromRoom, roomFromRecord } from "./store/types.ts";

export interface RoomServerOptions {
  /** This deployable's build; rooms are pinned to it. */
  readonly build: string;
  readonly pool: HostPool;
  /** The URL clients reach this process at; written into room records as `location.hostUrl`. */
  readonly publicUrl: string;
  /** Games rooms can be created for. */
  readonly games: readonly GameManifest[];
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
  /** `false`: `POST /api/rooms` is not served (the realtime pool: rooms are born on the standard pool). */
  readonly createsRooms?: boolean;
  /** Standard pool: where realtime-pool games are handed off when the host starts them. */
  readonly handOff?: {
    /** The realtime pool's public URL; its `/health` must answer with `pool: "realtime"`. */
    readonly realtimeUrl: string;
    /** How long the start waits for the realtime pool's health check (ADR-0007: 90 s on the VM). */
    readonly timeoutMs?: number;
  };
  /** Realtime pool: runs the games of rooms that begin here. */
  readonly runtime?: GameRuntime;
  /** Realtime pool: the UDP game channel. Absent: the game channel is the WebSocket only. */
  readonly datagrams?: DatagramTransport;
}

export interface RoomServer {
  listen(port: number, host?: string): Promise<AddressInfo>;
  close(): Promise<void>;
}

/** One client's WebSocket and what the server knows about it. */
interface ClientConnection {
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
   * Set while the start hand-off writes the realtime record: no other write may follow it, or the
   * last write would put the room back on this pool.
   */
  handingOff: boolean;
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

/** Checks the realtime pool answers. Its build, or `null` when it does not in time. */
async function realtimeBuild(url: string, timeoutMs: number): Promise<string | null> {
  try {
    const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    const body: unknown = await response.json();
    if (!response.ok || typeof body !== "object" || body === null) return null;
    if (!("pool" in body) || body.pool !== "realtime" || !("build" in body) || typeof body.build !== "string")
      return null;
    return body.build;
  } catch {
    return null;
  }
}

export function createRoomServer(options: RoomServerOptions): RoomServer {
  const { logger, store } = options;
  const limits: Limits = { ...LIMITS, ...options.limits };
  const now = options.now ?? Date.now;
  const randomBytes = options.randomBytes ?? ((size: number) => new Uint8Array(nodeRandomBytes(size)));
  const games = new Map(options.games.map((g) => [g.id, g]));
  const allowedOrigins = new Set(options.allowedOrigins);
  const location: RoomLocation = { pool: options.pool, hostUrl: options.publicUrl, build: options.build };
  const hashIp = createIpHasher(now);
  const logOnce = throttle(10_000, now);

  const rooms = new Map<RoomCode, LiveRoom>();
  /** Rooms being read back from the store, so two joins never restore one room twice. */
  const restoring = new Map<RoomCode, Promise<Found>>();
  /** Rate-limit buckets by key, with their rates so idle ones can be pruned. */
  const buckets = new Map<string, { readonly rates: readonly Rate[]; readonly buckets: readonly Bucket[] }>();
  const connectionsPerIp = new Map<string, number>();
  let failedLookups: WindowCount | undefined;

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

  // --- rooms ----------------------------------------------------------------------------------

  function persist(live: LiveRoom): void {
    if (live.handingOff) return;
    const closedAt = live.room.status === "closed" ? now() : null;
    const record = recordFromRoom(live.room, location, closedAt, live.epoch);
    live.writes = live.writes
      .then(() => store.put(record))
      .catch((error: unknown) => {
        logger.log("ERROR", "room record write failed", { roomId: live.room.code, error: String(error) });
      });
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
      if (client !== undefined) detach(client, effect.reason);
    }
    for (const effect of effects) {
      if (effect.type === "persist") persist(live);
      else if (effect.type === "broadcast") broadcast(live);
      else if (effect.type === "handOff") void handOff(live);
      else if (effect.type === "closed") {
        logger.log("INFO", "room closed", { roomId: code, reason: effect.reason });
        for (const client of live.connections.values()) detach(client, "closed");
        live.connections.clear();
        live.game?.stop();
        live.game = null;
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
        if (record.location.pool !== options.pool) return { migrate: record.location.hostUrl };
        return restore(record);
      })().finally(() => restoring.delete(code));
      restoring.set(code, pending);
    }
    return pending;
  }

  function restore(record: RoomRecord): LiveRoom {
    const restored: LiveRoom = {
      room: roomFromRecord(record, now()),
      seq: 0,
      connections: new Map(),
      writes: Promise.resolve(),
      epoch: record.epoch,
      game: null,
      handingOff: false,
    };
    rooms.set(restored.room.code, restored);
    const roomId = restored.room.code;
    if (restored.room.status === "starting" && options.runtime !== undefined) {
      // The claim: the game must start here, or the room goes back to Lobby on this pool. This pool
      // has no hand-off target, so a Start there answers start-failed: the players make a new room
      // (moving a room back to the standard pool is #28's release migration).
      startGame(restored);
      if (restored.game === null) apply(restored, { type: "startFailed", now: now() });
      else {
        apply(restored, { type: "begin", now: now() });
        logger.log("INFO", "room hand-off claimed", { roomId, epoch: restored.epoch });
      }
    } else if (restored.room.status === "starting") {
      // A start that never reached the other pool (this process stopped mid hand-off): back to Lobby.
      apply(restored, { type: "startFailed", now: now() });
      logger.log("WARNING", "unfinished start hand-off undone", { roomId });
    } else {
      logger.log("INFO", "room restored from its record", { roomId });
      if (restored.room.status === "inGame") startGame(restored);
    }
    return restored;
  }

  function startGame(live: LiveRoom): void {
    if (live.game !== null || options.runtime === undefined) return;
    live.game = options.runtime.start(live.room.gameId, {
      broadcast: (bytes) => {
        for (const client of live.connections.values()) sendGame(client, bytes);
      },
    });
    if (live.game === null) {
      logger.log("ERROR", "no runtime for the room's game", { roomId: live.room.code, game: live.room.gameId });
      return;
    }
    live.game.setSeats(seatsOf(live.room));
    logger.log("INFO", "game started", { roomId: live.room.code, game: live.room.gameId });
  }

  /**
   * The start hand-off (ADR-0017 → Room runtime; ADR-0007 → `RoomHandoff` through the record):
   * the record names the realtime pool as the room's location with the next epoch, every member
   * is told to `migrate`, and the room leaves this process. The realtime pool claims it on the
   * first join. If the pool does not answer, the room goes back to Lobby and the host hears why.
   *
   * The realtime record is the last write this process makes for the room: it runs in the room's
   * write chain and `persist` stops once it is queued. The store's `put` has no expected-epoch
   * precondition yet, so two processes claiming one room are not excluded by the store; the cloud
   * store adds it (#140). Locally only one process ever reads a given hand-off record.
   */
  async function handOff(live: LiveRoom): Promise<void> {
    const code = live.room.code;
    const target = options.handOff;
    const build = target === undefined ? null : await realtimeBuild(target.realtimeUrl, target.timeoutMs ?? 5_000);
    if (rooms.get(code) !== live || live.room.status !== "starting") return;
    let failure: "no-target" | "health" | "write" | null =
      target === undefined ? "no-target" : build === null ? "health" : null;
    if (target !== undefined && build !== null) {
      const to: RoomLocation = { pool: "realtime", hostUrl: target.realtimeUrl, build };
      live.handingOff = true;
      const write = live.writes.then(() => store.put(recordFromRoom(live.room, to, null, live.epoch + 1)));
      live.writes = write.catch(() => {});
      try {
        await write;
      } catch (error) {
        failure = "write";
        logger.log("ERROR", "room record write failed", { roomId: code, error: String(error) });
      }
    }
    if (target === undefined || failure !== null) {
      logger.log("WARNING", "start hand-off failed", { roomId: code, reason: failure ?? "no-target" });
      live.handingOff = false;
      // Everyone left during the write and the room closed: save that close, skipped meanwhile.
      if (rooms.get(code) !== live) return persist(live);
      apply(live, { type: "startFailed", now: now() });
      const host = live.room.hostId === null ? undefined : live.connections.get(live.room.hostId);
      if (host !== undefined) send(host, { type: "error", reason: "start-failed" });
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
      send(client, { type: "migrate", url: target.realtimeUrl });
      client.connection.close(1000, "migrate");
    }
    live.connections.clear();
    logger.log("INFO", "room handed off", { roomId: code, pool: "realtime", epoch: live.epoch + 1 });
  }

  async function issueRoom(game: GameManifest): Promise<RoomCode | null> {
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
      });
      logger.log("INFO", "room created", { roomId: code, game: game.id });
      return code;
    }
    return null;
  }

  // --- control channel ------------------------------------------------------------------------

  async function handleJoin(
    client: ClientConnection,
    message: Extract<ClientMessage, { type: "join" }>,
  ): Promise<void> {
    if (client.member !== null) return send(client, { type: "error", reason: "invalid-message" });
    const code = parseRoomCode(message.code);
    const tokenHash = hashToken(message.identityToken);
    // A member coming back to a room this process holds resolves no unknown code: no join charge.
    const returning = code !== null && isMember(rooms.get(code), message.playerId, tokenHash);
    if (!returning) {
      if (!allow(`join:${client.ipHash}`, limits.joinPerIp, "join") || lookupsPaused())
        return send(client, { type: "error", reason: "rate-limited" });
      if (!allow("lookups", limits.lookupsPerProcess, "lookup"))
        return send(client, { type: "error", reason: "rate-limited" });
    }
    const nickname = normalizeNickname(message.nickname);
    if (nickname === null) return send(client, { type: "error", reason: "invalid-nickname" });

    const live = code === null ? null : await findRoom(code);
    // The connection may have closed while the store was read; its onClose saw no member.
    if (client.closed) return;
    if (live === null) {
      countFailedLookup();
      return send(client, { type: "error", reason: "room-not-found" });
    }
    if ("migrate" in live) return send(client, { type: "migrate", url: live.migrate });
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
      return send(client, { type: "error", reason: REJECTION_ERRORS[outcome.reason] });
    }
    // A second tab of the same browser identity takes the member over (ADR-0017).
    const previous = live.connections.get(playerId);
    if (previous !== undefined) detach(previous, "replaced");
    live.room = outcome.room;
    client.member = { code: live.room.code, playerId };
    live.connections.set(playerId, client);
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
    if (member === null || live === undefined) return send(client, { type: "error", reason: "not-a-member" });
    if (message.type === "rtc") return handleSignal(client, live, message.signal);
    const t = now();
    let event: RoomEvent;
    if (message.type === "start") {
      // Only a realtime-pool game starts for now: event-driven games wait for `sync-event`.
      const game = games.get(live.room.gameId);
      if (game?.hosting.pool !== "realtime" || options.handOff === undefined)
        return send(client, { type: "error", reason: "start-failed" });
      event = { type: "start", by: member.playerId, minPlayers: game.players.min, now: t };
    } else if (message.type === "leave") event = { type: "leave", playerId: member.playerId, now: t };
    else if (message.type === "kick") event = { type: "kick", by: member.playerId, target: message.playerId, now: t };
    else event = { type: "transferHost", by: member.playerId, target: message.playerId, now: t };
    const rejection = apply(live, event);
    if (rejection !== null) send(client, { type: "error", reason: REJECTION_ERRORS[rejection] });
  }

  /** WebRTC signalling for the game channel: an offer opens the client's DataChannel peer. */
  function handleSignal(client: ClientConnection, live: LiveRoom, signal: RtcSignal): void {
    const datagrams = options.datagrams;
    if (datagrams === undefined || live.game === null) return;
    if (signal.kind !== "offer") return client.datagram?.signal(signal);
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
    const seat = live.room.members.find((m) => m.playerId === member.playerId)?.seat ?? null;
    const dropped = live.game.receive(seat, bytes, reply);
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
      client.queue = client.queue
        .then(() => handleText(client, text))
        .catch((error: unknown) => logger.log("ERROR", "control message failed", { error: String(error) }));
    });

    if (options.runtime !== undefined) {
      connection.onBinary((bytes) => receiveGame(client, bytes, (reply) => connection.sendBinary(reply)));
    }

    connection.onClose(() => {
      client.closed = true;
      client.datagram?.close();
      const left = (connectionsPerIp.get(ipHash) ?? 1) - 1;
      if (left <= 0) connectionsPerIp.delete(ipHash);
      else connectionsPerIp.set(ipHash, left);
      const member = client.member;
      client.member = null;
      if (member === null) return;
      const live = rooms.get(member.code);
      if (live === undefined || live.connections.get(member.playerId) !== client) return;
      live.connections.delete(member.playerId);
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
    response.writeHead(status, headers).end(JSON.stringify(body));
  }

  function apiError(
    response: ServerResponse,
    status: number,
    error: ApiError["error"],
    request: IncomingMessage,
  ): void {
    json(response, status, { error } satisfies ApiError, request);
  }

  async function readBody(request: IncomingMessage): Promise<string | null> {
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      if (!Buffer.isBuffer(chunk)) return null;
      size += chunk.length;
      if (size > limits.maxRequestBytes) return null;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  async function createRoomRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const ipHash = hashIp(clientIp(request, options.trustProxy));
    if (!allow(`create:${ipHash}`, limits.createPerIp, "create"))
      return apiError(response, 429, "rate-limited", request);
    const body = await readBody(request);
    let input: unknown = null;
    try {
      input = body === null ? null : JSON.parse(body);
    } catch {
      // stays null: invalid request
    }
    const parsed = createRoomRequestSchema.safeParse(input);
    if (!parsed.success) return apiError(response, 400, "invalid-request", request);
    const game = games.get(parsed.data.gameId);
    if (game === undefined) return apiError(response, 400, "unknown-game", request);
    const code = await issueRoom(game);
    if (code === null) throw new Error("no free room code after several draws");
    json(response, 201, { code } satisfies CreateRoomResponse, request);
  }

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path === "/health" && request.method === "GET") {
      return json(response, 200, { status: "ok", build: options.build, pool: options.pool }, request);
    }
    if (path.startsWith("/api/") && !originAllowed(request))
      return apiError(response, 403, "forbidden-origin", request);
    const createsRooms = options.createsRooms ?? true;
    if (createsRooms && path === "/api/rooms" && request.method === "OPTIONS") {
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
  });

  const tickMs = options.tickMs ?? 1_000;
  const ticker = setInterval(() => {
    // Deleting a closed room from the map while iterating is safe for a Map.
    for (const live of rooms.values()) apply(live, { type: "tick", now: now() });
  }, tickMs);
  ticker.unref();
  const pruner = setInterval(pruneBuckets, 60_000);
  pruner.unref();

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

  return {
    listen: (port, host) =>
      new Promise((resolve, reject) => {
        http.once("error", reject);
        http.listen(port, host, () => {
          const address = http.address();
          if (address === null || typeof address === "string") return reject(new Error("not listening on a TCP port"));
          logger.log("INFO", "room server listening", { port: address.port, pool: options.pool });
          resolve(address);
        });
      }),
    close: async () => {
      clearInterval(ticker);
      clearInterval(pruner);
      clearInterval(sweeper);
      for (const live of rooms.values()) live.game?.stop();
      ws.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
      await Promise.all([...rooms.values()].map((live) => live.writes));
    },
  };
}
