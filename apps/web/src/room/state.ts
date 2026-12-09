// What the lobby page shows, as a pure function of the control channel's messages. The server is
// authoritative: the client only mirrors its latest `room` view.
import type { ErrorReason, RemovedReason, RoomView, ServerMessage } from "@pet-game/room-protocol";

/** Why the page cannot show the room. */
export type Failure = ErrorReason | "protocol-unsupported" | "unreachable";

export type RoomState =
  | { readonly phase: "connecting" }
  | { readonly phase: "joined"; readonly room: RoomView; readonly you: string; readonly seq: number }
  /** The connection dropped; the last view stays on screen while the client retries. */
  | { readonly phase: "reconnecting"; readonly room: RoomView | null; readonly you: string | null }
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
    return { phase: "joined", room: message.room, you: message.you, seq: message.seq };
  }
  // Before the first view an error ends the attempt; in the lobby it answers one request (none
  // of which the lobby sends yet) and the room stays on screen.
  if (message.type === "error") return state.phase === "joined" ? state : { phase: "failed", reason: message.reason };
  if (message.type === "removed") return { phase: "removed", reason: message.reason };
  // The game messages (`migrate`, `realtime`, `rtc`) are the game page's (#139, next PR).
  return state;
}

/** The state after the connection dropped without a final answer. */
export function dropped(state: RoomState): RoomState {
  if (isFinal(state)) return state;
  if (state.phase === "joined") return { phase: "reconnecting", room: state.room, you: state.you };
  if (state.phase === "reconnecting") return state;
  return { phase: "reconnecting", room: null, you: null };
}

/** Retry delay (ADR-0017 → Reconnect): 250 ms doubling to 5 s, with jitter from `random` in [0, 1). */
export function backoffMs(attempt: number, random: number): number {
  const base = Math.min(5_000, 250 * 2 ** Math.min(attempt, 5));
  return Math.round(base * (0.5 + random / 2));
}

/** After this many failed connection attempts in a row the page says the server is unreachable. */
export const MAX_ATTEMPTS = 8;
