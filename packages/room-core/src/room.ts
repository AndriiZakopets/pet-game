/**
 * The room state machine, lobby part (ADR-0017 → Room runtime). Pure: the shell passes the
 * clock in (`now`, milliseconds since the epoch) and the identity token's hash; effects come
 * back as data. Lobby → Starting → InGame for a realtime-pool game (#139, #50): the host starts,
 * the shell waits until the realtime pool is ready (host ready) and hands the room off to it, and
 * the process that claims it begins the game. Before host ready the start times out or the host
 * cancels it, and the room goes back to Lobby as it was; the lobby is frozen while Starting (no
 * kick, no host transfer). Intermission and Ended arrive with the first game that has rounds.
 */
import type { RoomCode } from "./room-code.ts";

/** The host passes on after this long away (ADR-0017). */
export const HOST_AWAY_MS = 30_000;
/** A seated player's seat is held this long after a disconnect unless the game says otherwise. */
export const DEFAULT_SEAT_HOLD_MS = 60_000;
/** A room with no connected member for this long closes (decided by agent for #138; #48 tunes it). */
export const EMPTY_CLOSE_MS = 10 * 60_000;

export interface RoomLimits {
  /** Seats: the game's `players.max`. */
  readonly maxPlayers: number;
  /** The game's `seatHoldMs`. */
  readonly seatHoldMs: number;
}

export interface Member {
  readonly playerId: string;
  readonly nickname: string;
  /** Hash of the member's identity token; the token itself never reaches a room. */
  readonly tokenHash: string;
  /** 0-based seat, or `null` for a spectator. */
  readonly seat: number | null;
  /** The seat a spectator lost to the seat hold, given back on return if still free. */
  readonly lastSeat: number | null;
  readonly connected: boolean;
  /** When the member disconnected; `null` while connected. */
  readonly awaySince: number | null;
  readonly joinedAt: number;
  /** When the member took the current seat; `null` for a spectator. */
  readonly seatedAt: number | null;
}

/**
 * A start in progress in this process (Starting): until the host pool is ready, the deadline
 * passes or the host cancels. Not part of the room record: a process that reads a Starting record
 * back resolves it at once (it claims the room or undoes the start).
 */
export interface StartAttempt {
  /** When the start times out unless the host pool is ready by then (ADR-0007: 90 s for the VM). */
  readonly deadline: number;
  /** The host pool answered: the hand-off runs, and the start can no longer time out or be cancelled. */
  readonly hostReady: boolean;
}

/** Why a start went back to Lobby: the host pool was not ready in time, or the hand-off failed. */
export type StartFailure = "timeout" | "handOff";

/** GLOSSARY → Lobby → Starting → InGame ⇄ Intermission → Ended → Closed (lower case on the wire). */
export type RoomStatus = "lobby" | "starting" | "inGame" | "closed";

export interface Room {
  readonly code: RoomCode;
  readonly gameId: string;
  readonly status: RoomStatus;
  /** The start in progress; `null` outside Starting, and in a Starting room read back from its record. */
  readonly startAttempt: StartAttempt | null;
  readonly limits: RoomLimits;
  readonly hostId: string | null;
  /** In join order. */
  readonly members: readonly Member[];
  readonly createdAt: number;
  readonly lastActivityAt: number;
  /** Since when no member is connected; `null` while someone is. */
  readonly emptySince: number | null;
}

export type RoomEvent =
  | {
      readonly type: "join";
      readonly playerId: string;
      readonly nickname: string;
      readonly tokenHash: string;
      readonly now: number;
    }
  | { readonly type: "disconnect"; readonly playerId: string; readonly now: number }
  | { readonly type: "leave"; readonly playerId: string; readonly now: number }
  | { readonly type: "kick"; readonly by: string; readonly target: string; readonly now: number }
  | { readonly type: "transferHost"; readonly by: string; readonly target: string; readonly now: number }
  /**
   * The host starts the game; `minPlayers` is the game's `players.min`, `timeoutMs` how long the
   * start may wait for the host pool.
   */
  | {
      readonly type: "start";
      readonly by: string;
      readonly minPlayers: number;
      readonly timeoutMs: number;
      readonly now: number;
    }
  /** The host pool is ready for this start: the hand-off begins. */
  | { readonly type: "hostReady"; readonly now: number }
  /** The host takes the start back before the hand-off begins. */
  | { readonly type: "cancelStart"; readonly by: string; readonly now: number }
  /** The host starts the running game again: "Play again" and "Restart level" (#301). */
  | { readonly type: "restart"; readonly by: string; readonly now: number }
  /** The start hand-off failed: back to Lobby. */
  | { readonly type: "startFailed"; readonly reason: StartFailure; readonly now: number }
  /** The process that claimed the hand-off begins the game. */
  | { readonly type: "begin"; readonly now: number }
  | { readonly type: "tick"; readonly now: number };

export type RoomEffect =
  /** The lobby view changed: send it to every connected member. */
  | { readonly type: "broadcast" }
  /** The room record changed: write it. */
  | { readonly type: "persist" }
  /** A member is gone from the room: close that member's connection with the reason. */
  | { readonly type: "removed"; readonly playerId: string; readonly reason: "left" | "kicked" }
  /** Starting: wait until the game's host pool is ready, then send `hostReady` (ADR-0017 → Starting). */
  | { readonly type: "awaitHost" }
  /** Host ready: hand the room off to the game's host pool (ADR-0017 → start hand-off). */
  | { readonly type: "handOff" }
  /** The start went back to Lobby: tell the host why, so they can try again. */
  | { readonly type: "startFailed"; readonly reason: StartFailure }
  /** The host's restart: start the running game again with the same seats (the game's restart hook). */
  | { readonly type: "restartGame" }
  /** The room closed. */
  | { readonly type: "closed"; readonly reason: "empty" };

export type RoomRejection =
  | "room-closed"
  | "identity-mismatch"
  | "not-a-member"
  | "not-host"
  | "invalid-target"
  | "invalid-state"
  | "not-enough-players";

export type RoomOutcome =
  | { readonly ok: true; readonly room: Room; readonly effects: readonly RoomEffect[] }
  | { readonly ok: false; readonly reason: RoomRejection };

export interface NewRoom {
  readonly code: RoomCode;
  readonly gameId: string;
  readonly limits: RoomLimits;
  readonly now: number;
}

/** A new room in Lobby with no members yet; the first member to join becomes the host. */
export function createRoom({ code, gameId, limits, now }: NewRoom): Room {
  return {
    code,
    gameId,
    status: "lobby",
    startAttempt: null,
    limits,
    hostId: null,
    members: [],
    createdAt: now,
    lastActivityAt: now,
    emptySince: now,
  };
}

const CHANGED: readonly RoomEffect[] = [{ type: "broadcast" }, { type: "persist" }];

/** Applies one event. A rejected event leaves the room as it was. */
export function reduceRoom(room: Room, event: RoomEvent): RoomOutcome {
  if (room.status === "closed") {
    return event.type === "tick" || event.type === "disconnect" ? unchanged(room) : reject("room-closed");
  }
  if (event.type === "join") return join(room, event);
  if (event.type === "disconnect") return disconnect(room, event.playerId, event.now);
  if (event.type === "leave") return leave(room, event.playerId, event.now);
  if (event.type === "kick") return kick(room, event.by, event.target, event.now);
  if (event.type === "transferHost") return transferHost(room, event.by, event.target, event.now);
  if (event.type === "start") return start(room, event);
  if (event.type === "hostReady") return hostReady(room);
  if (event.type === "cancelStart") return cancelStart(room, event.by, event.now);
  if (event.type === "restart") return restart(room, event.by);
  if (event.type === "startFailed") {
    return room.status === "starting" ? changed(...backToLobby(room, event.reason, event.now)) : unchanged(room);
  }
  if (event.type === "begin") return begin(room, event.now);
  return tick(room, event.now);
}

function join(room: Room, event: Extract<RoomEvent, { type: "join" }>): RoomOutcome {
  const { playerId, nickname, tokenHash, now } = event;
  const existing = findMember(room, playerId);
  if (existing !== undefined) {
    if (existing.tokenHash !== tokenHash) return reject("identity-mismatch");
    const seat = existing.seat ?? returningSeat(room, existing);
    const member: Member = {
      ...existing,
      nickname,
      connected: true,
      awaySince: null,
      seat,
      lastSeat: seat === null ? existing.lastSeat : null,
      seatedAt: existing.seat !== null ? existing.seatedAt : seat === null ? null : now,
    };
    const next = settle({ ...room, members: replaceMember(room, member), lastActivityAt: now }, now);
    return changed(next, recordChanged(room, next) ? CHANGED : [{ type: "broadcast" }]);
  }
  const seat = lowestFreeSeat(room);
  const member: Member = {
    playerId,
    nickname,
    tokenHash,
    seat,
    lastSeat: null,
    connected: true,
    awaySince: null,
    joinedAt: now,
    seatedAt: seat === null ? null : now,
  };
  const members = [...room.members, member];
  const next = settle({ ...room, members, hostId: room.hostId ?? playerId, lastActivityAt: now }, now);
  return changed(next, CHANGED);
}

function disconnect(room: Room, playerId: string, now: number): RoomOutcome {
  const member = findMember(room, playerId);
  if (member === undefined || !member.connected) return unchanged(room);
  const next = settle({ ...room, members: replaceMember(room, { ...member, connected: false, awaySince: now }) }, now);
  return changed(next, [{ type: "broadcast" }]);
}

function leave(room: Room, playerId: string, now: number): RoomOutcome {
  if (findMember(room, playerId) === undefined) return reject("not-a-member");
  return changed(removeMember(room, playerId, now), [...CHANGED, { type: "removed", playerId, reason: "left" }]);
}

function kick(room: Room, by: string, target: string, now: number): RoomOutcome {
  const denied = hostOnly(room, by, target) ?? frozen(room);
  if (denied !== null) return reject(denied);
  return changed(removeMember(room, target, now), [
    ...CHANGED,
    { type: "removed", playerId: target, reason: "kicked" },
  ]);
}

function transferHost(room: Room, by: string, target: string, now: number): RoomOutcome {
  const denied = hostOnly(room, by, target) ?? frozen(room);
  if (denied !== null) return reject(denied);
  if (findMember(room, target)?.connected !== true) return reject("invalid-target");
  return changed({ ...room, hostId: target, lastActivityAt: now }, CHANGED);
}

function start(room: Room, event: Extract<RoomEvent, { type: "start" }>): RoomOutcome {
  const { by, minPlayers, timeoutMs, now } = event;
  if (findMember(room, by) === undefined) return reject("not-a-member");
  if (room.hostId !== by) return reject("not-host");
  if (room.status !== "lobby") return reject("invalid-state");
  const ready = room.members.filter((m) => m.connected && m.seat !== null).length;
  if (ready < Math.max(1, minPlayers)) return reject("not-enough-players");
  const startAttempt: StartAttempt = { deadline: now + Math.max(0, timeoutMs), hostReady: false };
  return changed({ ...room, status: "starting", startAttempt, lastActivityAt: now }, [
    ...CHANGED,
    { type: "awaitHost" },
  ]);
}

/** Once per start: a second answer, or one after the start ended, changes nothing. */
function hostReady(room: Room): RoomOutcome {
  const attempt = room.startAttempt;
  if (room.status !== "starting" || attempt === null || attempt.hostReady) return unchanged(room);
  return changed({ ...room, startAttempt: { ...attempt, hostReady: true } }, [{ type: "handOff" }]);
}

function cancelStart(room: Room, by: string, now: number): RoomOutcome {
  if (findMember(room, by) === undefined) return reject("not-a-member");
  if (room.hostId !== by) return reject("not-host");
  if (room.status !== "starting" || room.startAttempt === null || room.startAttempt.hostReady)
    return reject("invalid-state");
  return changed({ ...room, status: "lobby", startAttempt: null, lastActivityAt: now }, CHANGED);
}

/**
 * The host restarts the game while the room is in it. The room itself does not change: members,
 * seats and the host stay, and the room stays In game (the platform's Intermission and Ended states
 * are #58's); the game starts again from its effect.
 */
function restart(room: Room, by: string): RoomOutcome {
  if (findMember(room, by) === undefined) return reject("not-a-member");
  if (room.hostId !== by) return reject("not-host");
  if (room.status !== "inGame") return reject("invalid-state");
  return changed(room, [{ type: "restartGame" }]);
}

/** Starting → Lobby with every member, seat and the host as they are; the host hears why. */
function backToLobby(room: Room, reason: StartFailure, now: number): [Room, RoomEffect[]] {
  return [
    { ...room, status: "lobby", startAttempt: null, lastActivityAt: now },
    [...CHANGED, { type: "startFailed", reason }],
  ];
}

function begin(room: Room, now: number): RoomOutcome {
  if (room.status === "inGame") return unchanged(room);
  if (room.status !== "starting") return reject("invalid-state");
  return changed({ ...room, status: "inGame", startAttempt: null, lastActivityAt: now }, CHANGED);
}

function tick(room: Room, now: number): RoomOutcome {
  if (room.emptySince !== null && now - room.emptySince >= EMPTY_CLOSE_MS) {
    return changed({ ...room, status: "closed", startAttempt: null }, [
      ...CHANGED,
      { type: "closed", reason: "empty" },
    ]);
  }
  const attempt = room.startAttempt;
  if (room.status === "starting" && attempt !== null && !attempt.hostReady && now >= attempt.deadline) {
    const [lobby, effects] = backToLobby(room, "timeout", now);
    const after = tick(lobby, now);
    return changed(after.ok ? after.room : lobby, effects);
  }
  const members = room.members.map((m): Member => {
    if (m.seat === null || m.connected || m.awaySince === null || now - m.awaySince < room.limits.seatHoldMs) return m;
    return { ...m, seat: null, lastSeat: m.seat, seatedAt: null };
  });
  let next: Room = { ...room, members };
  const host = room.hostId === null ? undefined : findMember(next, room.hostId);
  if (host !== undefined && !host.connected && host.awaySince !== null && now - host.awaySince >= HOST_AWAY_MS) {
    const successor = electHost(next.members, { connectedOnly: true });
    if (successor !== null) next = { ...next, hostId: successor };
  }
  return recordChanged(room, next) ? changed(next, CHANGED) : unchanged(room);
}

/** The lobby is frozen while Starting: the members going to the game are the ones who started it. */
function frozen(room: Room): RoomRejection | null {
  return room.status === "starting" ? "invalid-state" : null;
}

/** Why `by` may not act on `target` as host, or `null` when it may. */
function hostOnly(room: Room, by: string, target: string): RoomRejection | null {
  if (findMember(room, by) === undefined) return "not-a-member";
  if (room.hostId !== by) return "not-host";
  if (target === by || findMember(room, target) === undefined) return "invalid-target";
  return null;
}

function removeMember(room: Room, playerId: string, now: number): Room {
  const members = room.members.filter((m) => m.playerId !== playerId);
  const hostId = room.hostId === playerId ? electHost(members, { connectedOnly: false }) : room.hostId;
  return settle({ ...room, members, hostId, lastActivityAt: now }, now);
}

/**
 * The next host: the longest-seated connected player, else the longest-present connected
 * member, else (unless `connectedOnly`) the longest-present member. `null` when none.
 */
function electHost(members: readonly Member[], { connectedOnly }: { readonly connectedOnly: boolean }): string | null {
  const connected = members.filter((m) => m.connected);
  const seated = connected.filter((m) => m.seat !== null).toSorted((a, b) => (a.seatedAt ?? 0) - (b.seatedAt ?? 0));
  const pick = seated[0] ?? connected[0] ?? (connectedOnly ? undefined : members[0]);
  return pick?.playerId ?? null;
}

/** Keeps `emptySince` in step with who is connected. */
function settle(room: Room, now: number): Room {
  const anyoneConnected = room.members.some((m) => m.connected);
  const emptySince = anyoneConnected ? null : (room.emptySince ?? now);
  return emptySince === room.emptySince ? room : { ...room, emptySince };
}

function returningSeat(room: Room, member: Member): number | null {
  if (member.lastSeat !== null && !room.members.some((m) => m.seat === member.lastSeat)) return member.lastSeat;
  return lowestFreeSeat(room);
}

function lowestFreeSeat(room: Room): number | null {
  const taken = new Set(room.members.map((m) => m.seat));
  for (let seat = 0; seat < room.limits.maxPlayers; seat++) if (!taken.has(seat)) return seat;
  return null;
}

function findMember(room: Room, playerId: string): Member | undefined {
  return room.members.find((m) => m.playerId === playerId);
}

function replaceMember(room: Room, member: Member): readonly Member[] {
  return room.members.map((m) => (m.playerId === member.playerId ? member : m));
}

/** True when a field the room record keeps changed (ADR-0017: members, seats, host, status). */
function recordChanged(before: Room, after: Room): boolean {
  if (before.status !== after.status || before.hostId !== after.hostId) return true;
  if (before.members.length !== after.members.length) return true;
  return before.members.some((m, i) => {
    const n = after.members[i];
    return n === undefined || m.playerId !== n.playerId || m.nickname !== n.nickname || m.seat !== n.seat;
  });
}

function changed(room: Room, effects: readonly RoomEffect[]): RoomOutcome {
  return { ok: true, room, effects };
}

function unchanged(room: Room): RoomOutcome {
  return { ok: true, room, effects: [] };
}

function reject(reason: RoomRejection): RoomOutcome {
  return { ok: false, reason };
}
