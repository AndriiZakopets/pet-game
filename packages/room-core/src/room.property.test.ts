// Invariants of the room state machine under random event sequences (engineering.md → Testing:
// property-based tests for invariants; security-privacy.md → Server authority 3).
import { fc, test } from "@fast-check/vitest";
import { expect } from "vitest";
import { HOST_AWAY_MS, type Room, type RoomEvent, createRoom, parseRoomCode, reduceRoom } from "./index.ts";

const CODE = (() => {
  const code = parseRoomCode("K7MQ4X");
  if (code === null) throw new Error("test code is invalid");
  return code;
})();

const playerId = fc.constantFrom("a", "b", "c", "d", "e");
const token = fc.constantFrom("t1", "t2");
const step = fc.integer({ min: 0, max: 40_000 });

/** An event without its time; the time is a running sum of steps, so it never goes back. */
const eventShape = fc.oneof(
  fc.record({ type: fc.constant("join" as const), playerId, tokenHash: token, nickname: fc.constantFrom("A", "B") }),
  fc.record({ type: fc.constant("disconnect" as const), playerId }),
  fc.record({ type: fc.constant("leave" as const), playerId }),
  fc.record({ type: fc.constant("kick" as const), by: playerId, target: playerId }),
  fc.record({ type: fc.constant("transferHost" as const), by: playerId, target: playerId }),
  fc.record({ type: fc.constant("tick" as const) }),
  fc.record({
    type: fc.constant("start" as const),
    by: playerId,
    minPlayers: fc.integer({ min: 1, max: 3 }),
    timeoutMs: fc.integer({ min: 0, max: 120_000 }),
  }),
  fc.record({ type: fc.constant("hostReady" as const) }),
  fc.record({ type: fc.constant("cancelStart" as const), by: playerId }),
  fc.record({ type: fc.constant("restart" as const), by: playerId }),
  fc.record({
    type: fc.constant("startFailed" as const),
    reason: fc.constantFrom("timeout" as const, "handOff" as const),
  }),
  fc.record({ type: fc.constant("begin" as const) }),
);

const scenario = fc.record({
  maxPlayers: fc.integer({ min: 1, max: 4 }),
  seatHoldMs: fc.integer({ min: 0, max: 120_000 }),
  events: fc.array(fc.tuple(eventShape, step), { maxLength: 40 }),
});

type Scenario = typeof scenario extends fc.Arbitrary<infer T> ? T : never;

/** Every room the scenario passes through, with the event that led to it. */
function run({ maxPlayers, seatHoldMs, events }: Scenario): { room: Room; event: RoomEvent | null }[] {
  let room = createRoom({ code: CODE, gameId: "probe-event", limits: { maxPlayers, seatHoldMs }, now: 0 });
  const seen: { room: Room; event: RoomEvent | null }[] = [{ room, event: null }];
  let now = 0;
  for (const [shape, dt] of events) {
    now += dt;
    const event = { ...shape, now } as RoomEvent;
    const outcome = reduceRoom(room, event);
    if (outcome.ok) room = outcome.room;
    seen.push({ room, event });
  }
  return seen;
}

test.prop([scenario])("seats are unique and never more than the game's maximum", (s) => {
  for (const { room } of run(s)) {
    const seats = room.members.flatMap((m) => (m.seat === null ? [] : [m.seat]));
    expect(new Set(seats).size).toBe(seats.length);
    expect(seats.length).toBeLessThanOrEqual(s.maxPlayers);
    for (const seat of seats) expect(seat).toBeLessThan(s.maxPlayers);
  }
});

test.prop([scenario])("the host is a member, and there is one whenever the room has members", (s) => {
  for (const { room } of run(s)) {
    if (room.members.length === 0) expect(room.hostId).toBeNull();
    else expect(room.members.some((m) => m.playerId === room.hostId)).toBe(true);
  }
});

test.prop([scenario])("playerIds are unique among members", (s) => {
  for (const { room } of run(s)) {
    const ids = room.members.map((m) => m.playerId);
    expect(new Set(ids).size).toBe(ids.length);
  }
});

test.prop([scenario])("only the host can kick or transfer the host role", (s) => {
  const seen = run(s);
  for (let i = 1; i < seen.length; i++) {
    const before = seen[i - 1]?.room;
    const event = seen[i]?.event;
    if (before === undefined || event === null || event === undefined) continue;
    if ((event.type === "kick" || event.type === "transferHost") && before.hostId !== event.by) {
      expect(reduceRoom(before, event).ok).toBe(false);
    }
  }
});

test.prop([scenario])("after a tick, an away host is replaced when a member is connected", (s) => {
  for (const { room, event } of run(s)) {
    if (event?.type !== "tick" || room.status === "closed") continue;
    const host = room.members.find((m) => m.playerId === room.hostId);
    const awayTooLong = host !== undefined && host.awaySince !== null && event.now - host.awaySince >= HOST_AWAY_MS;
    if (awayTooLong) expect(room.members.some((m) => m.connected)).toBe(false);
  }
});

test.prop([scenario])("a member's token hash never changes while it stays in the room", (s) => {
  const firstHash = new Map<string, string>();
  for (const { room } of run(s)) {
    for (const id of firstHash.keys()) if (!room.members.some((m) => m.playerId === id)) firstHash.delete(id);
    for (const m of room.members) {
      const known = firstHash.get(m.playerId);
      if (known === undefined) firstHash.set(m.playerId, m.tokenHash);
      else expect(m.tokenHash).toBe(known);
    }
  }
});

test.prop([scenario])("a closed room stays closed", (s) => {
  let closed = false;
  for (const { room } of run(s)) {
    if (closed) expect(room.status).toBe("closed");
    closed = room.status === "closed";
  }
});

// The game's player limits (#43, ADR-0017 → Game contract): `players.max` caps the seats at join,
// `players.min` gates the start, and the platform adds no cap of its own.

test.prop([scenario])("a start succeeds exactly when the host starts a lobby with the game's minimum seated", (s) => {
  const seen = run(s);
  for (let i = 1; i < seen.length; i++) {
    const before = seen[i - 1]?.room;
    const event = seen[i]?.event;
    if (before === undefined || event?.type !== "start") continue;
    const ready = before.members.filter((m) => m.connected && m.seat !== null).length;
    const allowed = before.status === "lobby" && before.hostId === event.by && ready >= Math.max(1, event.minPlayers);
    expect(reduceRoom(before, event).ok).toBe(allowed);
  }
});

test.prop([fc.integer({ min: 1, max: 64 }), fc.integer({ min: 1, max: 80 })])(
  "every game's maximum is the only cap on seats: players past it join without a seat",
  (maxPlayers, players) => {
    let room = createRoom({ code: CODE, gameId: "probe-event", limits: { maxPlayers, seatHoldMs: 0 }, now: 0 });
    for (let i = 0; i < players; i++) {
      const outcome = reduceRoom(room, { type: "join", playerId: `p${i}`, tokenHash: "t", nickname: "N", now: i });
      expect(outcome.ok).toBe(true);
      if (outcome.ok) room = outcome.room;
    }
    expect(room.members).toHaveLength(players);
    expect(room.members.filter((m) => m.seat !== null)).toHaveLength(Math.min(players, maxPlayers));
  },
);

test.prop([scenario])("a start attempt exists only while Starting", (s) => {
  for (const { room } of run(s)) if (room.startAttempt !== null) expect(room.status).toBe("starting");
});

test.prop([scenario])("a start never outlives its deadline before host ready: a tick past it ends it", (s) => {
  const seen = run(s);
  for (let i = 1; i < seen.length; i++) {
    const before = seen[i - 1]?.room;
    const next = seen[i];
    if (before === undefined || next?.event?.type !== "tick") continue;
    const attempt = before.startAttempt;
    if (attempt === null || attempt.hostReady || next.event.now < attempt.deadline) continue;
    expect(next.room.status).not.toBe("starting");
  }
});

test.prop([scenario])("the lobby is frozen while Starting, and a start ends with the same members", (s) => {
  const seen = run(s);
  for (let i = 1; i < seen.length; i++) {
    const before = seen[i - 1]?.room;
    const next = seen[i];
    if (before === undefined || next?.event === null || next?.event === undefined) continue;
    if (before.status !== "starting") continue;
    const { event } = next;
    if (event.type === "kick" || event.type === "transferHost") expect(reduceRoom(before, event).ok).toBe(false);
    if (event.type === "cancelStart" || event.type === "startFailed") {
      expect(next.room.members.map((m) => [m.playerId, m.seat])).toEqual(
        before.members.map((m) => [m.playerId, m.seat]),
      );
      expect(next.room.hostId).toBe(before.hostId);
    }
  }
});

test.prop([scenario])("a restart succeeds exactly when the host asks in a game, and never changes the room", (s) => {
  const seen = run(s);
  for (let i = 1; i < seen.length; i++) {
    const before = seen[i - 1]?.room;
    const next = seen[i];
    if (before === undefined || next?.event?.type !== "restart") continue;
    const outcome = reduceRoom(before, next.event);
    expect(outcome.ok).toBe(before.status === "inGame" && before.hostId === next.event.by);
    expect(next.room).toBe(before);
  }
});
