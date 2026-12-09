// What the lobby page shows, as a pure function of the control channel's messages. The server is
// authoritative: the client only mirrors its latest `room` view.
import type { ErrorReason, RemovedReason, RoomView, ServerMessage } from "@pet-game/room-protocol";

/** The realtime pool's welcome for the room's game: the kit's settings (`realtime` message). */
export type RealtimeWelcome = Omit<Extract<ServerMessage, { type: "realtime" }>, "type">;

/** Why the page cannot show the room. */
export type Failure = ErrorReason | "protocol-unsupported" | "unreachable";

export type RoomState =
  | { readonly phase: "connecting" }
  | {
      readonly phase: "joined";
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
   * game keeps its settings, so the game frame stays (frozen) and resumes on the same pool.
   */
  | {
      readonly phase: "reconnecting";
      readonly room: RoomView | null;
      readonly you: string | null;
      readonly realtime: RealtimeWelcome | null;
    }
  | { readonly phase: "failed"; readonly reason: Failure }
  | { readonly phase: "removed"; readonly reason: RemovedReason };

export const INITIAL: RoomState = { phase: "connecting" };

/** True when the client should not reconnect: the outcome is final until the player acts. */
export function isFinal(state: RoomState): boolean {
  return state.phase === "failed" || state.phase === "removed";
}

/** The state after a server message. */
export function receive(state: RoomState, message: ServerMessage): RoomState {
  if (isFinal(state)) return state;
  if (message.type === "welcome") return state;
  if (message.type === "reject") return { phase: "failed", reason: "protocol-unsupported" };
  if (message.type === "room") {
    if (state.phase === "joined" && message.seq <= state.seq) return state;
    const realtime = state.phase === "joined" || state.phase === "reconnecting" ? state.realtime : null;
    return { phase: "joined", room: message.room, you: message.you, seq: message.seq, realtime, error: null };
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
      ? { phase: "reconnecting", room: state.room, you: state.you, realtime: null }
      : state;
  if (message.type === "realtime") {
    if (state.phase !== "joined") return state;
    const { tickHz, simVersion, config } = message;
    // The same settings again (a reconnect to the same pool) keep the running game client.
    if (state.realtime !== null && sameWelcome(state.realtime, { tickHz, simVersion, config })) return state;
    return { ...state, realtime: { tickHz, simVersion, config } };
  }
  // `rtc` signals go to the game client, not the page.
  return state;
}

function sameWelcome(a: RealtimeWelcome, b: RealtimeWelcome): boolean {
  return (
    a.tickHz === b.tickHz && a.simVersion === b.simVersion && JSON.stringify(a.config) === JSON.stringify(b.config)
  );
}

/** The state after the connection dropped without a final answer. */
export function dropped(state: RoomState): RoomState {
  if (isFinal(state)) return state;
  if (state.phase === "joined")
    return { phase: "reconnecting", room: state.room, you: state.you, realtime: state.realtime };
  if (state.phase === "reconnecting") return state;
  return { phase: "reconnecting", room: null, you: null, realtime: null };
}

/** Retry delay (ADR-0017 → Reconnect): 250 ms doubling to 5 s, with jitter from `random` in [0, 1). */
export function backoffMs(attempt: number, random: number): number {
  const base = Math.min(5_000, 250 * 2 ** Math.min(attempt, 5));
  return Math.round(base * (0.5 + random / 2));
}

/** After this many failed connection attempts in a row the page says the server is unreachable. */
export const MAX_ATTEMPTS = 8;
