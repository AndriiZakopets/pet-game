// The room record's shape, checked where a record comes back from a store the process does not
// own (Firestore): a malformed document is refused instead of restoring a broken room.
import { z } from "zod";
import type { RoomRecord } from "./types.ts";

const count = z.number().int().nonnegative();

const memberSchema = z.strictObject({
  playerId: z.string(),
  nickname: z.string(),
  tokenHash: z.string(),
  seat: count.nullable(),
  lastSeat: count.nullable(),
  joinedAt: count,
  seatedAt: count.nullable(),
});

export const roomRecordSchema = z.strictObject({
  code: z.string(),
  gameId: z.string(),
  status: z.enum(["lobby", "starting", "inGame", "closed"]),
  limits: z.strictObject({ maxPlayers: count, seatHoldMs: count }),
  hostId: z.string().nullable(),
  members: z.array(memberSchema),
  location: z.strictObject({ pool: z.enum(["standard", "realtime"]), hostUrl: z.string(), build: z.string() }),
  createdAt: count,
  lastActivityAt: count,
  closedAt: count.nullable(),
  epoch: count,
}) satisfies z.ZodType<RoomRecord>;
