// The room server shell (ADR-0017, ADR-0007 → `packages/room-server`): HTTP API, the control
// channel over WebSocket, the live rooms of this process and the room record store. Rules live in
// room-core; this file performs I/O, validates at the boundary and limits abuse.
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
  type ServerMessage,
  negotiateProtocol,
  toRoomView,
} from "@pet-game/room-protocol";
import { type Connection, attachWebSocketServer } from "@pet-game/transport-ws";
import { clientIp, createIpHasher, hashToken } from "./identity.ts";
import { LIMITS, type Limits } from "./limits.ts";
import { type Logger, throttle } from "./log.ts";
import { createRoomRequestSchema, parseClientMessage } from "./protocol-schema.ts";
import { type RoomLocation, type RoomStore, recordFromRoom, roomFromRecord } from "./store/types.ts";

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
}

export interface RoomServer {
  listen(port: number, host?: string): Promise<AddressInfo>;
  close(): Promise<void>;
}

interface Session {
  readonly connection: Connection;
  readonly ipHash: string;
  protocol: number | null;
  /** Set once the session joined a room. */
  member: { readonly code: RoomCode; readonly playerId: string } | null;
  messages: readonly (Bucket | undefined)[];
  /** Set when the connection closed; a join that was waiting on the store then stops. */
  closed: boolean;
  /** Messages are handled one at a time, in order. */
  queue: Promise<void>;
}

interface LiveRoom {
  room: Room;
  seq: number;
  /** The current connection of each connected member. */
  readonly sessions: Map<string, Session>;
  /** Record writes in order. */
  writes: Promise<void>;
}

const REJECTION_ERRORS: Readonly<Record<RoomRejection, ErrorReason>> = {
  "room-closed": "room-not-found",
  "identity-mismatch": "identity-mismatch",
  "not-a-member": "not-a-member",
  "not-host": "not-host",
  "invalid-target": "invalid-target",
};

/** Whether `playerId` is a member of `live` with this token hash. */
function isMember(live: LiveRoom | undefined, playerId: string, tokenHash: string): boolean {
  return live?.room.members.some((m) => m.playerId === playerId && m.tokenHash === tokenHash) ?? false;
}

function send(session: Session, message: ServerMessage): void {
  session.connection.send(JSON.stringify(message));
}

/** Ends a session's membership or presence: tells it why and closes the connection. */
function detach(session: Session, reason: RemovedReason): void {
  session.member = null;
  send(session, { type: "removed", reason });
  session.connection.close(1000, reason);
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
  const restoring = new Map<RoomCode, Promise<LiveRoom | null>>();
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
    const closedAt = live.room.status === "closed" ? now() : null;
    const record = recordFromRoom(live.room, location, closedAt);
    live.writes = live.writes
      .then(() => store.put(record))
      .catch((error: unknown) => {
        logger.log("ERROR", "room record write failed", { roomId: live.room.code, error: String(error) });
      });
  }

  function broadcast(live: LiveRoom): void {
    live.seq += 1;
    const room = toRoomView(live.room);
    for (const [playerId, session] of live.sessions)
      send(session, { type: "room", seq: live.seq, you: playerId, room });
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
      const session = live.sessions.get(effect.playerId);
      live.sessions.delete(effect.playerId);
      if (session !== undefined) detach(session, effect.reason);
    }
    for (const effect of effects) {
      if (effect.type === "persist") persist(live);
      else if (effect.type === "broadcast") broadcast(live);
      else if (effect.type === "closed") {
        logger.log("INFO", "room closed", { roomId: code, reason: effect.reason });
        for (const session of live.sessions.values()) detach(session, "closed");
        live.sessions.clear();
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

  /** The live room for a code: in this process, or read back from its open record. */
  async function findRoom(code: RoomCode): Promise<LiveRoom | null> {
    const live = rooms.get(code);
    if (live !== undefined) return live;
    let pending = restoring.get(code);
    if (pending === undefined) {
      pending = (async () => {
        const record = await store.get(code);
        const again = rooms.get(code);
        if (again !== undefined) return again;
        if (record === null || record.status === "closed") return null;
        const restored: LiveRoom = {
          room: roomFromRecord(record, now()),
          seq: 0,
          sessions: new Map(),
          writes: Promise.resolve(),
        };
        rooms.set(code, restored);
        logger.log("INFO", "room restored from its record", { roomId: code });
        return restored;
      })().finally(() => restoring.delete(code));
      restoring.set(code, pending);
    }
    return pending;
  }

  async function issueRoom(game: GameManifest): Promise<RoomCode | null> {
    for (let attempt = 0; attempt < limits.codeDrawAttempts; attempt++) {
      const code = drawRoomCode(randomBytes(12));
      if (code === null || rooms.has(code)) continue;
      const roomLimits = { maxPlayers: game.players.max, seatHoldMs: game.players.seatHoldMs ?? DEFAULT_SEAT_HOLD_MS };
      const room = createRoom({ code, gameId: game.id, limits: roomLimits, now: now() });
      if (!(await store.create(recordFromRoom(room, location, null)))) continue;
      rooms.set(code, { room, seq: 0, sessions: new Map(), writes: Promise.resolve() });
      logger.log("INFO", "room created", { roomId: code, game: game.id });
      return code;
    }
    return null;
  }

  // --- control channel ------------------------------------------------------------------------

  async function handleJoin(session: Session, message: Extract<ClientMessage, { type: "join" }>): Promise<void> {
    if (session.member !== null) return send(session, { type: "error", reason: "invalid-message" });
    const code = parseRoomCode(message.code);
    const tokenHash = hashToken(message.identityToken);
    // A member coming back to a room this process holds resolves no unknown code: no join charge.
    const returning = code !== null && isMember(rooms.get(code), message.playerId, tokenHash);
    if (!returning) {
      if (!allow(`join:${session.ipHash}`, limits.joinPerIp, "join") || lookupsPaused())
        return send(session, { type: "error", reason: "rate-limited" });
      if (!allow("lookups", limits.lookupsPerProcess, "lookup"))
        return send(session, { type: "error", reason: "rate-limited" });
    }
    const nickname = normalizeNickname(message.nickname);
    if (nickname === null) return send(session, { type: "error", reason: "invalid-nickname" });

    const live = code === null ? null : await findRoom(code);
    // The connection may have closed while the store was read; its onClose saw no member.
    if (session.closed) return;
    if (live === null) {
      countFailedLookup();
      return send(session, { type: "error", reason: "room-not-found" });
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
      return send(session, { type: "error", reason: REJECTION_ERRORS[outcome.reason] });
    }
    // A second tab of the same browser identity takes the member over (ADR-0017).
    const previous = live.sessions.get(playerId);
    if (previous !== undefined) detach(previous, "replaced");
    live.room = outcome.room;
    session.member = { code: live.room.code, playerId };
    live.sessions.set(playerId, session);
    logger.log("INFO", "member joined", { roomId: live.room.code, playerId });
    runEffects(live, outcome.effects);
  }

  function handleMemberAction(session: Session, message: Exclude<ClientMessage, { type: "hello" | "join" }>): void {
    const member = session.member;
    const live = member === null ? undefined : rooms.get(member.code);
    if (member === null || live === undefined) return send(session, { type: "error", reason: "not-a-member" });
    const t = now();
    const event: RoomEvent =
      message.type === "leave"
        ? { type: "leave", playerId: member.playerId, now: t }
        : message.type === "kick"
          ? { type: "kick", by: member.playerId, target: message.playerId, now: t }
          : { type: "transferHost", by: member.playerId, target: message.playerId, now: t };
    const rejection = apply(live, event);
    if (rejection !== null) send(session, { type: "error", reason: REJECTION_ERRORS[rejection] });
  }

  async function handleText(session: Session, text: string): Promise<void> {
    const parsed = parseClientMessage(text);
    if (!parsed.ok) {
      // A summary without the payload: it may carry an identity token.
      if (logOnce(`invalid:${session.ipHash}`))
        logger.log("WARNING", "invalid control message dropped", { reason: parsed.reason });
      return send(session, { type: "error", reason: "invalid-message" });
    }
    const { message } = parsed;
    if (message.type === "hello") {
      if (session.protocol !== null) return send(session, { type: "error", reason: "invalid-message" });
      const protocol = negotiateProtocol(message.protocol);
      if (protocol === null) {
        send(session, { type: "reject", reason: "protocol-unsupported" });
        return session.connection.close(1008, "protocol-unsupported");
      }
      session.protocol = protocol;
      return send(session, { type: "welcome", protocol, build: options.build });
    }
    if (session.protocol === null) return send(session, { type: "error", reason: "invalid-message" });
    if (message.type === "join") return handleJoin(session, message);
    return handleMemberAction(session, message);
  }

  function onConnection(connection: Connection, request: IncomingMessage): void {
    const ipHash = hashIp(clientIp(request, options.trustProxy));
    connectionsPerIp.set(ipHash, (connectionsPerIp.get(ipHash) ?? 0) + 1);
    const session: Session = {
      connection,
      ipHash,
      protocol: null,
      member: null,
      messages: [],
      closed: false,
      queue: Promise.resolve(),
    };

    connection.onMessage((text) => {
      const taken = takeToken(session.messages, limits.messagesPerConnection, now());
      session.messages = taken.buckets;
      if (!taken.allowed) {
        if (logOnce(`flood:${ipHash}`)) logger.log("WARNING", "control messages dropped over the rate limit", {});
        return;
      }
      session.queue = session.queue
        .then(() => handleText(session, text))
        .catch((error: unknown) => logger.log("ERROR", "control message failed", { error: String(error) }));
    });

    connection.onClose(() => {
      session.closed = true;
      const left = (connectionsPerIp.get(ipHash) ?? 1) - 1;
      if (left <= 0) connectionsPerIp.delete(ipHash);
      else connectionsPerIp.set(ipHash, left);
      const member = session.member;
      session.member = null;
      if (member === null) return;
      const live = rooms.get(member.code);
      if (live === undefined || live.sessions.get(member.playerId) !== session) return;
      live.sessions.delete(member.playerId);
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
    if (path === "/api/rooms" && request.method === "OPTIONS") {
      response
        .writeHead(204, {
          "access-control-allow-origin": request.headers.origin ?? "",
          "access-control-allow-methods": "POST",
          "access-control-allow-headers": "content-type",
          "access-control-max-age": "600",
          vary: "Origin",
        })
        .end();
      return;
    }
    if (path === "/api/rooms" && request.method === "POST") return createRoomRequest(request, response);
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
      ws.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
      await Promise.all([...rooms.values()].map((live) => live.writes));
    },
  };
}
