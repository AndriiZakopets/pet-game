/**
 * The platform's control channel (ADR-0017 → Transport): JSON messages over the WebSocket,
 * validated by Zod in the room-server shell (`packages/room-server/src/protocol-schema.ts`).
 * Clients send intents, never state (security-privacy.md → Server authority 1).
 */
import type { RoomStatus } from "@pet-game/room-core";
import type { GameSignal, RealtimeConfig } from "@pet-game/sync-realtime";

/**
 * The protocol version this build speaks. The server also accepts N-1 (live-compatibility.md rule
 * 2). A connection's version is also its game channel version (`sync-realtime`'s wire). Version 2
 * (#69): the same control messages, and game channel 2 (acknowledgements, the delta base and a
 * run-length relay of scheduled inputs).
 */
export const PROTOCOL_VERSION = 2;
/** The oldest version a server of this build accepts: N-1, but versions start at 1. */
export const MIN_PROTOCOL_VERSION = Math.max(1, PROTOCOL_VERSION - 1);
/** Inbound control messages larger than this are dropped (research 010 → section 3: ≤ 4 KB). */
export const MAX_MESSAGE_BYTES = 4096;

/** `playerId`: a random UUID the browser keeps (ADR-0017). */
export const PLAYER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** `identityToken`: 128 random bits as base64url without padding (22 characters). */
export const IDENTITY_TOKEN_PATTERN = /^[A-Za-z0-9_-]{21}[AQgw]$/;

export interface ProtocolRange {
  min: number;
  max: number;
}

/**
 * WebRTC signalling over the control channel (ADR-0017 → Transport): the client offers, the room
 * server answers, and both trickle ICE candidates.
 */
export type RtcSignal = GameSignal;

export type ClientMessage =
  /** First message on every connection. */
  | { type: "hello"; protocol: ProtocolRange; build: string }
  /** Join a room by code; for a member already in the room it is a resume. */
  | { type: "join"; code: string; playerId: string; identityToken: string; nickname: string }
  | { type: "leave" }
  /** Host only. */
  | { type: "kick"; playerId: string }
  /** Host only. */
  | { type: "transferHost"; playerId: string }
  /** Host only, in Lobby: start the game. */
  | { type: "start" }
  /** Host only, while Starting and before the hand-off begins: back to Lobby (added in protocol 1, #50). */
  | { type: "cancelStart" }
  /**
   * Host only, while in a game: start the game again with the same seats ("Play again", "Restart
   * level"). Added in protocol 2 (#301) as `cancelStart` was in protocol 1: a server without it
   * answers `invalid-message` and the room is unchanged (live-compatibility.md rule 2).
   */
  | { type: "restart" }
  | { type: "rtc"; signal: RtcSignal };

/** Why a request failed; the client shows a localized message for each. */
export type ErrorReason =
  | "invalid-message"
  | "invalid-nickname"
  | "rate-limited"
  | "room-not-found"
  | "identity-mismatch"
  | "not-a-member"
  | "not-host"
  | "invalid-target"
  /** The request does not fit the room's state, e.g. a start outside Lobby or a restart the game cannot take now. */
  | "invalid-state"
  | "not-enough-players"
  /** The start timed out or its hand-off failed; the room is back in Lobby and the host may try again. */
  | "start-failed";

/** Why the server ended this connection's membership or presence. */
export type RemovedReason = "left" | "kicked" | "replaced" | "closed";

export interface MemberView {
  playerId: string;
  nickname: string;
  /** 0-based seat; `null` for a spectator. */
  seat: number | null;
  connected: boolean;
}

/** The lobby as every member sees it. Holds no secrets: no token hashes. */
export interface RoomView {
  code: string;
  gameId: string;
  status: RoomStatus;
  hostId: string | null;
  maxPlayers: number;
  members: MemberView[];
}

export type ServerMessage =
  | { type: "welcome"; protocol: number; build: string }
  | { type: "reject"; reason: "protocol-unsupported" }
  /** The current lobby; `seq` grows with every change in the room. */
  | { type: "room"; seq: number; you: string; room: RoomView }
  | { type: "error"; reason: ErrorReason }
  | { type: "removed"; reason: RemovedReason }
  /** The room moved to another process: reconnect at `url` and join again (ADR-0017 → hand-off). */
  | { type: "migrate"; url: string }
  /** A realtime game runs in this room: open the game channel with these values (ADR-0005 → Decision 8). */
  | { type: "realtime"; tickHz: number; simVersion: number; config: RealtimeConfig }
  | { type: "rtc"; signal: RtcSignal };

/** `POST /api/rooms` request body. */
export interface CreateRoomRequest {
  gameId: string;
}

/** `POST /api/rooms` success body (HTTP 201). */
export interface CreateRoomResponse {
  code: string;
}

/** Body of a failed API request. */
export interface ApiError {
  error: "invalid-request" | "unknown-game" | "rate-limited" | "forbidden-origin" | "not-found";
}
