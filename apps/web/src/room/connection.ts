// The lobby's control channel in the browser: a WebSocket to the standard room server that sends
// `hello` and `join`, mirrors the server's views and reconnects with backoff (ADR-0017). The same
// `join` resumes the member after a drop or a reload; #52 adds `resume` with `lastSeq`.
import { useEffect, useState, useSyncExternalStore } from "react";
import { type ClientMessage, PROTOCOL_VERSION, type ServerMessage } from "@pet-game/room-protocol";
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
    const socket = new WebSocket(controlChannelUrl(roomServerUrl));
    this.socket = socket;
    socket.addEventListener("open", () => {
      const { playerId, identityToken, nickname } = this.identity;
      this.send({ type: "hello", protocol: { min: PROTOCOL_VERSION, max: PROTOCOL_VERSION }, build: "web" });
      this.send({ type: "join", code: this.code, playerId, identityToken, nickname: nickname ?? "" });
    });
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      const message: ServerMessage = JSON.parse(event.data);
      const next = receive(this.state, message);
      if (next.phase === "joined") this.attempts = 0;
      this.set(next);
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
}

/** Connects to a room for as long as the component is mounted. */
export function useRoomConnection(code: string, identity: BrowserIdentity): { state: RoomState; leave: () => void } {
  const [connection, setConnection] = useState<RoomConnection | null>(null);
  useEffect(() => {
    const next = new RoomConnection(code, identity);
    setConnection(next);
    next.start();
    return () => next.stop();
  }, [code, identity]);
  const state = useSyncExternalStore(connection?.subscribe ?? noSubscribe, connection?.getState ?? initialState);
  return { state, leave: () => connection?.leave() };
}

const noSubscribe = () => () => {};
const initialState = (): RoomState => INITIAL;
