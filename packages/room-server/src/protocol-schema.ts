// Zod schemas of the control channel and the HTTP API: the shell boundary of the room server
// (ADR-0006: Zod validates every untrusted message at the shell; engineering.md keeps Zod out of
// core paths, so the schemas live here, tied to room-protocol's pure types by `z.toZod`).
import {
  type ClientMessage,
  type CreateRoomRequest,
  IDENTITY_TOKEN_PATTERN,
  MAX_MESSAGE_BYTES,
  PLAYER_ID_PATTERN,
} from "@pet-game/room-protocol";
import { z } from "zod";

/** An SDP offer of one DataChannel is about 1 KB; the control channel caps a message at MAX_MESSAGE_BYTES anyway. */
const MAX_SDP_LENGTH = 4_000;
const version = z.int().min(0).max(1_000);
const playerId = z.string().regex(PLAYER_ID_PATTERN);

export const clientMessageSchema = z.toZod<ClientMessage>()(
  z.discriminatedUnion("type", [
    z.strictObject({
      type: z.literal("hello"),
      protocol: z.strictObject({ min: version, max: version }),
      build: z.string().max(64),
    }),
    z.strictObject({
      type: z.literal("join"),
      // Shape only; the room code and the nickname rules are room-core's (parseRoomCode, normalizeNickname).
      code: z.string().max(16),
      playerId,
      identityToken: z.string().regex(IDENTITY_TOKEN_PATTERN),
      nickname: z.string().max(128),
    }),
    z.strictObject({ type: z.literal("leave") }),
    z.strictObject({ type: z.literal("kick"), playerId }),
    z.strictObject({ type: z.literal("transferHost"), playerId }),
    z.strictObject({ type: z.literal("start") }),
    z.strictObject({ type: z.literal("cancelStart") }),
    z.strictObject({ type: z.literal("restart") }),
    z.strictObject({
      type: z.literal("rtc"),
      signal: z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.enum(["offer", "answer"]), sdp: z.string().max(MAX_SDP_LENGTH) }),
        z.strictObject({ kind: z.literal("candidate"), candidate: z.string().max(512), mid: z.string().max(32) }),
      ]),
    }),
  ]),
);

export const createRoomRequestSchema = z.toZod<CreateRoomRequest>()(z.strictObject({ gameId: z.string().max(64) }));

/** Why an inbound control message was dropped. Never includes the payload: it may hold a token. */
export type InvalidMessage = "too-large" | "not-json" | "schema";

/** Parses one text frame; a failure names the reason only. */
export function parseClientMessage(
  text: string,
): { readonly ok: true; readonly message: ClientMessage } | { readonly ok: false; readonly reason: InvalidMessage } {
  if (Buffer.byteLength(text, "utf8") > MAX_MESSAGE_BYTES) return { ok: false, reason: "too-large" };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not-json" };
  }
  const parsed = clientMessageSchema.safeParse(json);
  return parsed.success ? { ok: true, message: parsed.data } : { ok: false, reason: "schema" };
}
