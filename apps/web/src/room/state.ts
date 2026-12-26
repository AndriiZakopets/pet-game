// What the lobby page shows, as a pure function of the control channel's messages. The server is
// authoritative: the client only mirrors its latest `room` view.
import {
  type ErrorReason,
  MIN_PROTOCOL_VERSION,
  type RemovedReason,
  type RoomView,
  type ServerMessage,
} from "@pet-game/room-protocol";

/**
 * The realtime pool's welcome for the room's game: the kit's settings (`realtime` message), and
 * the game channel version, which is the protocol version that pool's handshake negotiated.
 */
export type RealtimeWelcome = Omit<Extract<ServerMessage, { type: "realtime" }>, "type"> & {
  readonly channelVersion: number;
};

/** Why the page cannot show the room. */
export type Failure = ErrorReason | "protocol-unsupported" | "unreachable";

/**
 * `protocol` in the connected phases: the version the current socket's handshake negotiated
 * (`welcome`), the oldest this build speaks before the first one. It is also the game channel's.
 */
export type RoomState =
  | { readonly phase: "connecting"; readonly protocol: number }
  | {
      readonly phase: "joined";
      readonly protocol: number;
      readonly room: RoomView;
      readonly you: string;
      readonly seq: number;
      /** The game's settings once the realtime pool runs it; `null` in the lobby. */
      readonly realtime: RealtimeWelcome | null;
      /** The answer to the player's last request (Start), until the room next changes. */
      readonly error: ErrorReason | null;
    }
  /**
   * The connection dropped; the last view stays on screen while the client retries. A running
   * game keeps its settings, so the game frame stays (frozen) until the pool's next welcome
   * starts the game client again.
   */
  | {
      readonly phase: "reconnecting";
      readonly protocol: number;
      readonly room: RoomView | null;
      readonly you: string | null;
      readonly realtime: RealtimeWelcome | null;
    }
  | { readonly phase: "failed"; readonly reason: Failure }
  | { readonly phase: "removed"; readonly reason: RemovedReason };

export const INITIAL: RoomState = { phase: "connecting", protocol: MIN_PROTOCOL_VERSION };

/** True when the client should not reconnect: the outcome is final until the player acts. */
export function isFinal(state: RoomState): state is Extract<RoomState, { phase: "failed" | "removed" }> {
  return state.phase === "failed" || state.phase === "removed";
}

/** The state after a server message. */
export function receive(state: RoomState, message: ServerMessage): RoomState {
  if (isFinal(state)) return state;
  // A new socket's handshake: every later game client of this socket speaks its version.
  if (message.type === "welcome") return { ...state, protocol: message.protocol };
  if (message.type === "reject") return { phase: "failed", reason: "protocol-unsupported" };
  if (message.type === "room") {
    if (state.phase === "joined" && message.seq <= state.seq) return state;
    const realtime = state.phase === "joined" || state.phase === "reconnecting" ? state.realtime : null;
    return {
      phase: "joined",
      protocol: state.protocol,
      room: message.room,
      you: message.you,
      seq: message.seq,
      realtime,
      error: null,
    };
  }
  // Before the first view an error ends the attempt; in the lobby it answers a request (Start)
  // and the room stays on screen.
  if (message.type === "error")
    return state.phase === "joined" ? { ...state, error: message.reason } : { phase: "failed", reason: message.reason };
  if (message.type === "removed") return { phase: "removed", reason: message.reason };
  // The room moves to another pool (the start hand-off): its view stays while the connection
  // follows, and the new pool's `seq` starts again. The new pool sends its own game settings.
  if (message.type === "migrate")
    return state.phase === "joined"
      ? { phase: "reconnecting", protocol: state.protocol, room: state.room, you: state.you, realtime: null }
      : state;
  if (message.type === "realtime") {
    if (state.phase !== "joined") return state;
    // Every welcome, even with the same settings, starts the game client again: after a reconnect
    // the server may be a restarted process at a lower tick, and it closed the old DataChannel.
    const { tickHz, simVersion, config } = message;
    return { ...state, realtime: { tickHz, simVersion, config, channelVersion: state.protocol } };
  }
  // `rtc` signals go to the game client, not the page.
  return state;
}

/**
 * The state as a new request (the host's restart) goes out: the last answer is cleared, so the
 * next one shows even when it is the same.
 */
export function requested(state: RoomState): RoomState {
  return state.phase === "joined" && state.error !== null ? { ...state, error: null } : state;
}

/** The state after the connection dropped without a final answer. */
export function dropped(state: RoomState): RoomState {
  if (isFinal(state)) return state;
  if (state.phase === "joined")
    return {
      phase: "reconnecting",
      protocol: state.protocol,
      room: state.room,
      you: state.you,
      realtime: state.realtime,
    };
  if (state.phase === "reconnecting") return state;
  return { phase: "reconnecting", protocol: state.protocol, room: null, you: null, realtime: null };
}

/** Retry delay (ADR-0017 → Reconnect): 250 ms doubling to 5 s, with jitter from `random` in [0, 1). */
export function backoffMs(attempt: number, random: number): number {
  const base = Math.min(5_000, 250 * 2 ** Math.min(attempt, 5));
  return Math.round(base * (0.5 + random / 2));
}

/** After this many failed connection attempts in a row the page says the server is unreachable. */
export const MAX_ATTEMPTS = 8;
