// The room record's shape, checked where a record comes back from a store the process does not
// own (Firestore): a malformed document is refused instead of restoring a broken room. Loose: a
// field a newer build added is kept (`live-compatibility.md` rule 6, build N reads what N+1 writes)
// and written back by `put` (`withUnknownFields`); only the fields this build uses are checked.
import { z } from "zod";
import { MAX_SNAPSHOT_STATE_BYTES, type RoomRecord } from "./types.ts";

const count = z.number().int().nonnegative();

const memberSchema = z.looseObject({
  playerId: z.string(),
  nickname: z.string(),
  tokenHash: z.string(),
  seat: count.nullable(),
  lastSeat: count.nullable(),
  joinedAt: count,
  seatedAt: count.nullable(),
});

export const roomRecordSchema = z.looseObject({
  code: z.string(),
  gameId: z.string(),
  status: z.enum(["lobby", "starting", "inGame", "closed"]),
  limits: z.looseObject({ maxPlayers: count, seatHoldMs: count }),
  hostId: z.string().nullable(),
  members: z.array(memberSchema),
  location: z.looseObject({ pool: z.enum(["standard", "realtime"]), hostUrl: z.string(), build: z.string() }),
  createdAt: count,
  lastActivityAt: count,
  closedAt: count.nullable(),
  epoch: count,
  snapshot: z
    .looseObject({
      simVersion: count,
      tick: count,
      seats: z.array(count),
      // Base64: 4 characters per 3 bytes.
      state: z.string().max(Math.ceil(MAX_SNAPSHOT_STATE_BYTES / 3) * 4),
      hash: count.optional(),
    })
    .nullable()
    .optional(),
}) satisfies z.ZodType<RoomRecord>;
