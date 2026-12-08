/**
 * The WebSocket transport adapter, server side (ADR-0017 → Transport; ADR-0006: `ws`). It carries
 * the `control` channel as text frames; the game channels arrive with the sync kits (#139). The
 * browser side is the browser's own `WebSocket` (apps/web). Shell code: no rules live here.
 */
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { type RawData, WebSocketServer } from "ws";

/** One client's connection, as the room server sees it. */
export interface Connection {
  send(text: string): void;
  /** Closes the connection; `code` is a WebSocket close code (1000 normal, 1008 policy). */
  close(code?: number, reason?: string): void;
  onMessage(handler: (text: string) => void): void;
  onClose(handler: () => void): void;
}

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
}

/** A frame's payload as UTF-8 text, whichever form `ws` hands it over in. */
export function rawText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data)).toString("utf8");
  return data.toString("utf8");
}

const STATUS_TEXT = { 400: "Bad Request", 403: "Forbidden", 404: "Not Found", 429: "Too Many Requests" } as const;

function refuse(socket: Duplex, status: keyof typeof STATUS_TEXT): void {
  socket.end(`HTTP/1.1 ${status} ${STATUS_TEXT[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** Serves WebSocket upgrades on `path` of an HTTP server. Binary frames are refused (close 1003). */
export function attachWebSocketServer(server: Server, options: WebSocketServerOptions): { close(): void } {
  const wss = new WebSocketServer({ noServer: true, maxPayload: options.maxFrameBytes });

  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path !== options.path) return refuse(socket, 404);
    const decision = options.decide(request);
    if (!decision.accept) return refuse(socket, decision.status);
    wss.handleUpgrade(request, socket, head, (ws) => {
      const handlers: ((text: string) => void)[] = [];
      ws.on("message", (data, isBinary) => {
        if (isBinary) return ws.close(1003, "text frames only");
        const text = rawText(data);
        for (const handler of handlers) handler(text);
      });
      const connection: Connection = {
        send: (text) => {
          if (ws.readyState === ws.OPEN) ws.send(text);
        },
        close: (code = 1000, reason = "") => ws.close(code, reason),
        onMessage: (handler) => {
          handlers.push(handler);
        },
        onClose: (handler) => ws.on("close", handler),
      };
      // A socket error (for example an oversized frame) ends in "close"; nothing else to do here.
      ws.on("error", () => {});
      options.onConnection(connection, request);
    });
  });

  return {
    close: () => {
      for (const client of wss.clients) client.terminate();
      wss.close();
    },
  };
}
