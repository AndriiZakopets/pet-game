/**
 * The WebSocket transport adapter, server side (ADR-0017 → Transport; ADR-0006: `ws`). It carries
 * every channel: `control` as text frames, the game channel (`sync-realtime`'s binary messages)
 * as binary frames, the fallback when a WebRTC DataChannel cannot open. The browser side is the
 * browser's own `WebSocket` (apps/web). Shell code: no rules live here.
 */
import type { IncomingMessage, Server } from "node:http";
import { Socket } from "node:net";
import type { Duplex } from "node:stream";
import { type RawData, type WebSocket, WebSocketServer } from "ws";

/** One client's connection, as the room server sees it. */
export interface Connection {
  send(text: string): void;
  /** Sends a binary frame (the game channel). */
  sendBinary(bytes: Uint8Array): void;
  /** Closes the connection; `code` is a WebSocket close code (1000 normal, 1008 policy). */
  close(code?: number, reason?: string): void;
  onMessage(handler: (text: string) => void): void;
  /** Binary frames; while no handler is set, a binary frame closes the connection (close code 1003). */
  onBinary(handler: (bytes: Uint8Array) => void): void;
  /** `cause`: `no-pong` when the heartbeat ended it (the peer answered no ping), else `closed`. */
  onClose(handler: (cause: CloseCause) => void): void;
}

export type CloseCause = "closed" | "no-pong";

/**
 * Between heartbeat pings (#315). An idle connection (a lobby) sends nothing for minutes; a NAT or
 * proxy on the way may then drop it without either end knowing, and a `migrate` sent into it is
 * lost. A ping every interval keeps the path's mappings fresh, and an open connection that sent
 * nothing (no pong, no message) by the next one is dead: it is terminated, so the room sees the
 * player leave.
 */
export const HEARTBEAT_MS = 25_000;

/** An upgrade is accepted, or refused with an HTTP status. */
export type UpgradeDecision = { readonly accept: true } | { readonly accept: false; readonly status: 403 | 429 };

export interface WebSocketServerOptions {
  /** The only path that upgrades, e.g. `/ws`. */
  readonly path: string;
  /** Frames larger than this close the connection (WebSocket close code 1009). */
  readonly maxFrameBytes: number;
  /** Called for each upgrade request on `path` before the handshake. */
  readonly decide: (request: IncomingMessage) => UpgradeDecision;
  readonly onConnection: (connection: Connection, request: IncomingMessage) => void;
  /** Between heartbeat pings; default `HEARTBEAT_MS`. */
  readonly heartbeatMs?: number;
}

/** A frame's payload as bytes, whichever form `ws` hands it over in. */
export function rawBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/** A frame's payload as UTF-8 text, whichever form `ws` hands it over in. */
export function rawText(data: RawData): string {
  return Buffer.from(rawBytes(data)).toString("utf8");
}

const STATUS_TEXT = { 400: "Bad Request", 403: "Forbidden", 404: "Not Found", 429: "Too Many Requests" } as const;

function refuse(socket: Duplex, status: keyof typeof STATUS_TEXT): void {
  socket.end(`HTTP/1.1 ${status} ${STATUS_TEXT[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** Serves WebSocket upgrades on `path` of an HTTP server. */
export function attachWebSocketServer(server: Server, options: WebSocketServerOptions): { close(): void } {
  const wss = new WebSocketServer({ noServer: true, maxPayload: options.maxFrameBytes });
  /** Each open connection: whether it answered since the last ping, and why it ended. */
  const alive = new Map<WebSocket, { answered: boolean; cause: CloseCause }>();
  const heartbeat = setInterval(() => {
    for (const [ws, state] of alive) {
      if (ws.readyState !== ws.OPEN) continue; // closing: its close comes on its own
      if (!state.answered) {
        state.cause = "no-pong";
        ws.terminate();
        continue;
      }
      state.answered = false;
      ws.ping();
    }
  }, options.heartbeatMs ?? HEARTBEAT_MS);
  heartbeat.unref();

  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path !== options.path) {
      refuse(socket, 404);
      return;
    }
    const decision = options.decide(request);
    if (!decision.accept) {
      refuse(socket, decision.status);
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      const state: { answered: boolean; cause: CloseCause } = { answered: true, cause: "closed" };
      alive.set(ws, state);
      // A pong, or any message (below), since the last ping: the peer is there.
      ws.on("pong", () => {
        state.answered = true;
      });
      ws.on("close", () => alive.delete(ws));
      const handlers: ((text: string) => void)[] = [];
      const binaryHandlers: ((bytes: Uint8Array) => void)[] = [];
      ws.on("message", (data, isBinary) => {
        state.answered = true; // any frame from the peer shows its path is alive
        if (isBinary) {
          if (binaryHandlers.length === 0) {
            ws.close(1003, "text frames only");
            return;
          }
          const bytes = rawBytes(data);
          for (const handler of binaryHandlers) handler(bytes);
          return;
        }
        const text = rawText(data);
        for (const handler of handlers) handler(text);
      });
      // Game messages are small and time-critical: no Nagle delay. `_socket` is `ws`'s private
      // field (no public way to reach the TCP socket); if it goes away, this silently does nothing.
      const tcp: unknown = Reflect.get(ws, "_socket");
      if (tcp instanceof Socket) tcp.setNoDelay(true);
      const connection: Connection = {
        send: (text) => {
          if (ws.readyState === ws.OPEN) ws.send(text);
        },
        sendBinary: (bytes) => {
          if (ws.readyState === ws.OPEN) ws.send(bytes, { binary: true });
        },
        close: (code = 1000, reason = "") => ws.close(code, reason),
        onMessage: (handler) => {
          handlers.push(handler);
        },
        onBinary: (handler) => {
          binaryHandlers.push(handler);
        },
        onClose: (handler) => ws.on("close", () => handler(state.cause)),
      };
      // A socket error (for example an oversized frame) ends in "close"; nothing else to do here.
      ws.on("error", () => {});
      options.onConnection(connection, request);
    });
  });

  return {
    close: () => {
      clearInterval(heartbeat);
      for (const client of wss.clients) client.terminate();
      wss.close();
    },
  };
}
