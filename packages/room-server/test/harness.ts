// Test harness: a real room server on a free port with an in-memory (or given) store, a fake
// clock, captured log lines and WebSocket clients that record what they receive.
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { PROTOCOL_VERSION, type ServerMessage } from "@pet-game/room-protocol";
import { rawBytes, rawText } from "@pet-game/transport-ws";
import { WebSocket } from "ws";
import {
  type RealtimePool,
  type RoomServer,
  type RoomGame,
  type RoomServerOptions,
  type RoomStore,
  createRoomServer,
  jsonLogger,
  memoryRoomStore,
} from "../src/index.ts";

export const ORIGIN = "http://localhost:5173";

/**
 * How long a client waits for a message before the test fails with what it got instead. It is a
 * bound on a hang, not an assertion about speed: an answer that needs a file read (the file store)
 * can wait seconds on a runner whose disk stalls (#266). It stays under the test timeout in
 * `vitest.config.ts`, so the failure names the missing message.
 */
export const MESSAGE_TIMEOUT_MS = 15_000;

export const GAME: RoomGame = {
  id: "probe-event",
  players: { min: 1, max: 2 },
  hosting: { pool: "standard" },
};

export interface Harness {
  readonly url: string;
  readonly wsUrl: string;
  readonly logs: string[];
  readonly clock: { now: number };
  readonly server: RoomServer;
  readonly store: RoomStore;
  close(): Promise<void>;
}

export interface HarnessOptions {
  readonly store?: RoomStore;
  readonly tickMs?: number;
  readonly heartbeatMs?: number;
  readonly clock?: { now: number };
  readonly limits?: RoomServerOptions["limits"];
  /** The pool, games and pool-only ports; the standard pool with `GAME` by default. */
  readonly pool?: Pick<RoomServerOptions, "pool" | "games" | "createsRooms" | "handOff" | "runtime" | "inGameMoves">;
  /** `test` by default. */
  readonly build?: string;
  /** `http://localhost:0` by default; `true`: the server's own URL, so other processes can send members here. */
  readonly publicUrl?: string | true;
  readonly manifest?: RoomServerOptions["manifest"];
  readonly fault?: RoomServerOptions["fault"];
}

/** The harness's log lines, parsed (each is a JSON object). */
export function logLines(h: Harness): Record<string, unknown>[] {
  return h.logs.map((line) => {
    const value: unknown = JSON.parse(line);
    if (typeof value !== "object" || value === null || Array.isArray(value))
      throw new Error(`not a log object: ${line}`);
    return Object.fromEntries(Object.entries(value));
  });
}

export async function startServer(options: HarnessOptions = {}): Promise<Harness> {
  const logs: string[] = [];
  const clock = options.clock ?? { now: Date.UTC(2026, 11, 8, 12) };
  const store = options.store ?? memoryRoomStore();
  // The own URL is known only after listen: reserve a port first when the test needs it.
  const port = options.publicUrl === true ? await freePort() : 0;
  const server = createRoomServer({
    build: options.build ?? "test",
    pool: "standard",
    publicUrl: options.publicUrl === true ? `http://127.0.0.1:${port}` : (options.publicUrl ?? "http://localhost:0"),
    games: [GAME],
    ...options.pool,
    store,
    allowedOrigins: [ORIGIN],
    trustProxy: false,
    logger: jsonLogger(
      { build: "test" },
      (line) => logs.push(line),
      () => clock.now,
    ),
    now: () => clock.now,
    tickMs: options.tickMs ?? 60_000,
    ...(options.heartbeatMs === undefined ? {} : { heartbeatMs: options.heartbeatMs }),
    ...(options.limits === undefined ? {} : { limits: options.limits }),
    ...(options.manifest === undefined ? {} : { manifest: options.manifest }),
    ...(options.fault === undefined ? {} : { fault: options.fault }),
  });
  const address = await server.listen(port, "127.0.0.1");
  const url = `http://127.0.0.1:${address.port}`;
  return { url, wsUrl: `ws://127.0.0.1:${address.port}/ws`, logs, clock, server, store, close: () => server.close() };
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  if (address === null || typeof address === "string") throw new Error("no port");
  return address.port;
}

export async function createRoom(h: Harness, gameId = GAME.id): Promise<string> {
  const response = await fetch(`${h.url}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ gameId }),
  });
  if (response.status !== 201) throw new Error(`create failed: ${response.status}`);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("code" in body) || typeof body.code !== "string")
    throw new Error("no code");
  return body.code;
}

/**
 * A fake `RealtimePool` (#50) on the harness clock: its VM is ready from the start (`readyAt`
 * `-Infinity`), from `readyAt` on, or never (`null`); a ready pool answers with `build`. A wake is
 * counted and never resolves, so a caller that waited for it would hang.
 */
export function fakeRealtimePool(
  clock: { now: number },
  readyAt: number | null = Number.NEGATIVE_INFINITY,
  build = "test",
) {
  const calls = { wakes: 0, checks: 0 };
  const state = { readyAt };
  const pool: RealtimePool = {
    wake: () => {
      calls.wakes += 1;
      return new Promise<void>(() => {});
    },
    build: async () => {
      calls.checks += 1;
      return state.readyAt !== null && clock.now >= state.readyAt ? build : null;
    },
  };
  return { pool, calls, state };
}

/** A browser identity as `apps/web` makes it. */
export function identity(nickname = "Оля") {
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
  return { playerId: randomUUID(), identityToken: token, nickname };
}

export class Client {
  readonly received: ServerMessage[] = [];
  /** Binary frames: game messages. */
  readonly binary: Uint8Array[] = [];
  private waiters: { match: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }[] = [];
  closed: Promise<number>;

  readonly socket: WebSocket;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.on("message", (data, isBinary) => {
      if (isBinary) {
        this.binary.push(rawBytes(data));
        return;
      }
      const message: ServerMessage = JSON.parse(rawText(data));
      this.received.push(message);
      this.waiters = this.waiters.filter((w) => {
        if (!w.match(message)) return true;
        w.resolve(message);
        return false;
      });
    });
    this.closed = new Promise((resolve) => socket.on("close", (code) => resolve(code)));
  }

  static async open(h: Harness, origin: string | undefined = ORIGIN): Promise<Client> {
    const socket = new WebSocket(h.wsUrl, origin === undefined ? {} : { origin });
    await new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve());
      socket.once("error", reject);
    });
    return new Client(socket);
  }

  /** Opens a connection and completes the handshake, in `protocol` (this build's by default). */
  static async ready(h: Harness, protocol = PROTOCOL_VERSION): Promise<Client> {
    const client = await Client.open(h);
    client.send({ type: "hello", protocol: { min: protocol, max: protocol }, build: "test" });
    await client.next((m) => m.type === "welcome");
    return client;
  }

  send(message: unknown): void {
    this.socket.send(typeof message === "string" ? message : JSON.stringify(message));
  }

  /** The first message (already received or still to come) that matches. */
  next<T extends ServerMessage>(match: (m: ServerMessage) => m is T): Promise<T>;
  next(match: (m: ServerMessage) => boolean): Promise<ServerMessage>;
  next(match: (m: ServerMessage) => boolean): Promise<ServerMessage> {
    const seen = this.received.find(match);
    if (seen !== undefined) {
      this.received.splice(this.received.indexOf(seen), 1);
      return Promise.resolve(seen);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`no matching message; got ${JSON.stringify(this.received)}`)),
        MESSAGE_TIMEOUT_MS,
      );
      this.waiters.push({
        match,
        resolve: (m) => {
          clearTimeout(timer);
          this.received.splice(this.received.indexOf(m), 1);
          resolve(m);
        },
      });
    });
  }

  /** Joins and waits for the first lobby view. */
  async join(code: string, who = identity()) {
    this.send({ type: "join", code, ...who });
    const message = await this.next((m) => m.type === "room" || m.type === "error");
    return { who, message };
  }

  close(): void {
    this.socket.close();
  }
}
