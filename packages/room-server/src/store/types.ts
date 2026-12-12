// The `RoomStore` port and the room record (ADR-0017 → Room record; ADR-0011: a file adapter
// locally, Firestore in the cloud). The record is the room's durable copy: written on create and
// on member, host and status changes, never per message.
import type { HostPool } from "@pet-game/game-contract";
import {
  type Member,
  type Room,
  type RoomCode,
  type RoomLimits,
  type RoomStatus,
  isRoomCode,
} from "@pet-game/room-core";

/** Closed records are deleted this long after closing (ADR-0017; security-privacy.md → Personal data 3). */
export const RECORD_TTL_MS = 24 * 3_600_000;

export interface MemberRecord {
  readonly playerId: string;
  readonly nickname: string;
  readonly tokenHash: string;
  readonly seat: number | null;
  readonly lastSeat: number | null;
  readonly joinedAt: number;
  readonly seatedAt: number | null;
}

/** The largest encoded game state a room snapshot carries (Firestore documents hold at most 1 MiB). */
export const MAX_SNAPSHOT_STATE_BYTES = 256 * 1024;

/**
 * The room snapshot (GLOSSARY → room record): a game in progress at a safe point (ADR-0017 → Room
 * record: the latest safe-point snapshot), which a release's move hands to the next build.
 */
export interface RoomSnapshot {
  /** The game's rules version (GLOSSARY → `simVersion`); another version cannot read `state`. */
  readonly simVersion: number;
  readonly tick: number;
  /** The seats in the game at that tick. */
  readonly seats: readonly number[];
  /** The game's own encoding of its state, base64; at most `MAX_SNAPSHOT_STATE_BYTES` decoded. */
  readonly state: string;
  /**
   * The game's 32-bit hash of that state (`hashState`): the resuming build checks the state it
   * decoded against it, and the release harness compares both sides' logs (ADR-0011 assertion 3).
   */
  readonly hash?: number | undefined;
}

/** Where the live room runs: the process that holds it. */
export interface RoomLocation {
  readonly pool: HostPool;
  readonly hostUrl: string;
  readonly build: string;
}

export interface RoomRecord {
  readonly code: string;
  readonly gameId: string;
  readonly status: RoomStatus;
  readonly limits: RoomLimits;
  readonly hostId: string | null;
  readonly members: readonly MemberRecord[];
  readonly location: RoomLocation;
  readonly createdAt: number;
  readonly lastActivityAt: number;
  /** When the room closed; the store deletes the record `RECORD_TTL_MS` later. */
  readonly closedAt: number | null;
  /** Grows with every hand-off; the process that claims a hand-off takes its epoch (ADR-0007). */
  readonly epoch: number;
  /**
   * The room snapshot, when a release moved the room in its game at a safe point; `null` on every
   * other write. Absent in records of builds before #142 (an expand step, `live-compatibility.md` rule 6).
   */
  readonly snapshot?: RoomSnapshot | null | undefined;
}

/** What a writer last saw of a record: its epoch and location (ADR-0007 → `RoomHandoff`). */
export type RecordVersion = Pick<RoomRecord, "epoch" | "location">;

export interface RoomStore {
  /** Writes a new record. `false` when a record with that code exists, open or closed, so codes are not reissued within 24 h. */
  create(record: RoomRecord): Promise<boolean>;
  get(code: string): Promise<RoomRecord | null>;
  /**
   * Replaces the record with the same code only while the stored one still has `expected`'s epoch
   * and location (the expected-epoch precondition). `false` when another writer moved the room
   * on (a claim, a hand-off, a migration) or the record is gone: this writer is stale.
   */
  put(record: RoomRecord, expected: RecordVersion): Promise<boolean>;
  /** Deletes records closed at least `RECORD_TTL_MS` before `now`; returns how many. */
  deleteExpired(now: number): Promise<number>;
}

export function recordFromRoom(
  room: Room,
  location: RoomLocation,
  closedAt: number | null,
  epoch: number,
  snapshot: RoomSnapshot | null = null,
): RoomRecord {
  return {
    code: room.code,
    gameId: room.gameId,
    status: room.status,
    limits: room.limits,
    hostId: room.hostId,
    members: room.members.map(({ playerId, nickname, tokenHash, seat, lastSeat, joinedAt, seatedAt }) => ({
      playerId,
      nickname,
      tokenHash,
      seat,
      lastSeat,
      joinedAt,
      seatedAt,
    })),
    location,
    createdAt: room.createdAt,
    lastActivityAt: room.lastActivityAt,
    closedAt,
    epoch,
    snapshot,
  };
}

/** The live room again from its record, e.g. after a restart: every member starts disconnected now. */
export function roomFromRecord(record: RoomRecord, now: number): Room {
  if (!isRoomCode(record.code)) throw new Error("room record has an invalid code");
  const code: RoomCode = record.code;
  const members = record.members.map((m): Member => ({ ...m, connected: false, awaySince: now }));
  return {
    code,
    gameId: record.gameId,
    status: record.status,
    // A start in progress lives in its process only: the reader claims the room or undoes the start.
    startAttempt: null,
    limits: record.limits,
    hostId: record.hostId,
    members,
    createdAt: record.createdAt,
    lastActivityAt: record.lastActivityAt,
    emptySince: now,
  };
}

/**
 * The record to store: `next`, plus whatever fields of `stored` this build does not know, at the top
 * level, in `location` and in each member (matched by `playerId`). A newer build may add fields
 * (expand step); an older build writing the record during a drain or a rollback keeps them
 * (`live-compatibility.md` rule 6). `stored` comes from a loose read, so it may carry such fields.
 */
export function withUnknownFields(stored: RoomRecord, next: RoomRecord): RoomRecord {
  const members = new Map(stored.members.map((m) => [m.playerId, m]));
  return {
    ...stored,
    ...next,
    location: { ...stored.location, ...next.location },
    members: next.members.map((m) => ({ ...members.get(m.playerId), ...m })),
  };
}

/** Whether the stored record is still the version a writer expects. */
export function isVersion(record: RoomRecord, expected: RecordVersion): boolean {
  const a = record.location;
  const b = expected.location;
  return record.epoch === expected.epoch && a.pool === b.pool && a.hostUrl === b.hostUrl && a.build === b.build;
}

export function isExpired(record: RoomRecord, now: number): boolean {
  return record.closedAt !== null && now - record.closedAt >= RECORD_TTL_MS;
}
