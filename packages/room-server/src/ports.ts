// Ports of the room server for what only some pools have (engineering.md → Ports and adapters):
// a running game (the realtime pool runs `sync-realtime` behind it) and a datagram transport
// (`transport-webrtc`, loaded only by `apps/room-server-realtime`). The standard pool passes
// neither. Nothing here knows a game or a kit.
import type { RtcSignal, ServerMessage } from "@pet-game/room-protocol";
import type { RoomSnapshot } from "./store/types.ts";

/** One member's connection as a running game sees it. */
export interface GameClient {
  /** Unique per connection in this process: a reconnect is a new connection. */
  readonly id: number;
  /** The room protocol version the connection negotiated, which is also its game channel version. */
  readonly protocol: number;
}

/** What a running game sends through the room server. */
export interface GameOutput {
  /**
   * Sends a game message to every connected member of the room: `encode` gives the bytes for one
   * connection (in its protocol version), or `null` to send it nothing.
   */
  readonly sendEach: (encode: (to: GameClient) => Uint8Array | null) => void;
}

/** One room's game, running in this process. */
export interface RunningGame {
  /** Sent on the control channel to every member who joins while the game runs. */
  readonly welcome: ServerMessage;
  /** The seated players; called whenever the room's members change. */
  setSeats(seats: readonly number[]): void;
  /**
   * A game message from a member's connection `from` (`seat` `null`: a spectator); `reply`
   * answers on the same channel. Returns why the message was dropped (the room server logs it), or `null`.
   */
  receive(
    from: GameClient,
    seat: number | null,
    bytes: Uint8Array,
    reply: (bytes: Uint8Array) => void,
  ): "too-large" | "invalid" | null;
  /** A member's connection closed or was replaced; absent: the game keeps nothing per connection. */
  disconnect?(connection: number): void;
  /**
   * Stops the game at its next safe point and resolves with its snapshot there (a release moves the
   * room then, ADR-0017 → Safe points and migration). `null`: no move, and the game runs on, because
   * it stopped first or its state is over `MAX_SNAPSHOT_STATE_BYTES`. Absent: the room stays until
   * its game ends.
   */
  freezeAtSafePoint?(): Promise<RoomSnapshot | null>;
  /** Runs a frozen game on: the move failed. */
  thaw?(): void;
  /**
   * Starts the game again with the same seats (the host's restart, #301), between two of its
   * ticks, so every client sees it in the same snapshot. `false`: not now, because the game is
   * frozen for a move or has stopped. Absent: the game has no restart.
   */
  restart?(): boolean;
  /**
   * The durations (ms) of the simulation ticks run since the last call, for the metrics line's tick
   * p99 (`metrics.ts`). Absent: the game has no tick loop.
   */
  drainTickDurations?(): readonly number[];
  /** Whether the game runs on from the snapshot `start` was given; `false` when it began afresh. */
  readonly resumed?: boolean;
  stop(): void;
}

export interface GameRuntime {
  /**
   * Starts the game of a room that begins here, or that a release moved here with its snapshot
   * `from`; `null` when this process does not run `gameId`.
   */
  start(gameId: string, output: GameOutput, from?: RoomSnapshot): RunningGame | null;
}

export interface DatagramHandlers {
  readonly signal: (signal: RtcSignal) => void;
  readonly message: (bytes: Uint8Array) => void;
  readonly open: () => void;
  readonly close: () => void;
}

export interface DatagramPeer {
  signal(signal: RtcSignal): void;
  send(bytes: Uint8Array): boolean;
  isOpen(): boolean;
  close(): void;
}

/** The UDP game channel (a WebRTC DataChannel per client). */
export interface DatagramTransport {
  open(label: string, handlers: DatagramHandlers): DatagramPeer;
  close(): void;
}

/**
 * The realtime pool as the standard pool sees it when a realtime game starts (ADR-0007 → Starting
 * the VM): the VM is asked to start when a realtime lobby is created, and a start waits until the
 * pool's room server answers. `realtime-pool.ts` has the HTTP adapter; tests pass a fake (ready
 * now, after a while, or never).
 */
export interface RealtimePool {
  /** Asks for the VM to start (a no-op while it runs). Resolves once asked, not once it runs. */
  wake(): Promise<void>;
  /** The build the realtime room server at `url` runs, or `null` when it does not answer within `timeoutMs`. */
  build(url: string, timeoutMs: number): Promise<string | null>;
}
