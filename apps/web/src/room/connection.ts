// The room's control channel in the browser: a WebSocket to the room's server that sends `hello`
// and `join`, mirrors the server's views and reconnects with backoff (ADR-0017). The same `join`
// resumes the member after a drop or a reload; #52 adds `resume` with `lastSeq`. On `migrate` (the
// start hand-off) it follows the room to the realtime pool. Once the game runs, the same socket
// carries the game channel: binary frames, and the WebRTC signals for the DataChannel.
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  type ClientMessage,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  type RtcSignal,
  type ServerMessage,
} from "@pet-game/room-protocol";
import { controlChannelUrl, loadConfig } from "../config.ts";
import type { BrowserIdentity } from "../identity.ts";
import { INITIAL, MAX_ATTEMPTS, type RoomState, backoffMs, dropped, isFinal, receive } from "./state.ts";

export class RoomConnection {
  private state: RoomState = INITIAL;
  private socket: WebSocket | null = null;
  private attempts = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private readonly listeners = new Set<() => void>();
  private readonly gameListeners = new Set<(bytes: Uint8Array) => void>();
  private readonly signalListeners = new Set<(signal: RtcSignal) => void>();
  /** The pool the room is on now; `null` until `migrate` moves it off the configured one. */
  private serverUrl: string | null = null;
  private readonly code: string;
  private readonly identity: BrowserIdentity;

  constructor(code: string, identity: BrowserIdentity) {
    this.code = code;
    this.identity = identity;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getState = (): RoomState => this.state;

  start(): void {
    void this.connect();
  }

  /** Leaves the room for good: the server removes the member. */
  leave(): void {
    this.send({ type: "leave" });
  }

  /** The host starts the game (ADR-0017: Lobby → Starting). */
  startGame(): void {
    this.send({ type: "start" });
  }

  /** The host takes the start back while the room waits for the game server (Starting → Lobby). */
  cancelStart(): void {
    this.send({ type: "cancelStart" });
  }

  /**
   * The protocol version the current socket's handshake negotiated (`welcome`), which is also its
   * game channel version (`RealtimeLink.channelVersion`); the oldest the build speaks before then.
   */
  protocol = MIN_PROTOCOL_VERSION;

  /** The game channel over this socket, for the game client (`RealtimeLink`). */
  readonly game = {
    sendReliable: (bytes: Uint8Array<ArrayBuffer>): void => {
      if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(bytes);
    },
    sendSignal: (signal: RtcSignal): void => this.send({ type: "rtc", signal }),
    onMessage: (handler: (bytes: Uint8Array) => void): (() => void) => {
      this.gameListeners.add(handler);
      return () => this.gameListeners.delete(handler);
    },
    onSignal: (handler: (signal: RtcSignal) => void): (() => void) => {
      this.signalListeners.add(handler);
      return () => this.signalListeners.delete(handler);
    },
  };

  /** Stops without leaving: the member stays and is shown as away. */
  stop(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    this.socket?.close(1000);
    this.socket = null;
  }

  private set(next: RoomState): void {
    if (next === this.state) return;
    this.state = next;
    for (const listener of this.listeners) listener();
  }

  private send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private async connect(): Promise<void> {
    const { roomServerUrl } = await loadConfig();
    if (this.stopped) return;
    const socket = new WebSocket(controlChannelUrl(this.serverUrl ?? roomServerUrl));
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.addEventListener("open", () => {
      const { playerId, identityToken, nickname } = this.identity;
      this.send({ type: "hello", protocol: { min: MIN_PROTOCOL_VERSION, max: PROTOCOL_VERSION }, build: "web" });
      this.send({ type: "join", code: this.code, playerId, identityToken, nickname: nickname ?? "" });
    });
    socket.addEventListener("message", (event) => {
      if (event.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(event.data);
        for (const listener of this.gameListeners) listener(bytes);
        return;
      }
      if (typeof event.data !== "string") return;
      const message: ServerMessage = JSON.parse(event.data);
      if (message.type === "welcome") this.protocol = message.protocol;
      if (message.type === "rtc") for (const listener of this.signalListeners) listener(message.signal);
      const next = receive(this.state, message);
      if (next.phase === "joined") this.attempts = 0;
      this.set(next);
      if (message.type === "migrate" && /^https?:\/\//.test(message.url)) this.follow(socket, message.url);
    });
    socket.addEventListener("close", () => {
      if (this.socket !== socket || this.stopped) return;
      this.socket = null;
      if (isFinal(this.state)) return;
      this.attempts += 1;
      if (this.attempts >= MAX_ATTEMPTS) return this.set({ phase: "failed", reason: "unreachable" });
      this.set(dropped(this.state));
      this.retry = setTimeout(() => void this.connect(), backoffMs(this.attempts - 1, Math.random()));
    });
  }

  /** Moves to the room's new server at once: the old one closes this socket itself. */
  private follow(socket: WebSocket, url: string): void {
    this.serverUrl = url.replace(/\/+$/, "");
    this.attempts = 0;
    this.socket = null;
    socket.close(1000);
    void this.connect();
  }
}

/** Connects to a room for as long as the component is mounted. */
export function useRoomConnection(
  code: string,
  identity: BrowserIdentity,
): {
  state: RoomState;
  leave: () => void;
  startGame: () => void;
  cancelStart: () => void;
  connection: RoomConnection | null;
} {
  const [connection, setConnection] = useState<RoomConnection | null>(null);
  useEffect(() => {
    const next = new RoomConnection(code, identity);
    setConnection(next);
    next.start();
    return () => next.stop();
  }, [code, identity]);
  const state = useSyncExternalStore(connection?.subscribe ?? noSubscribe, connection?.getState ?? initialState);
  return {
    state,
    leave: () => connection?.leave(),
    startGame: () => connection?.startGame(),
    cancelStart: () => connection?.cancelStart(),
    connection,
  };
}

const noSubscribe = () => () => {};
const initialState = (): RoomState => INITIAL;
