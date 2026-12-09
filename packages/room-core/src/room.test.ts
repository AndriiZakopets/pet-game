import { describe, expect, it } from "vitest";
import {
  DEFAULT_SEAT_HOLD_MS,
  EMPTY_CLOSE_MS,
  HOST_AWAY_MS,
  type Room,
  type RoomEvent,
  createRoom,
  parseRoomCode,
  reduceRoom,
} from "./index.ts";

const CODE = (() => {
  const code = parseRoomCode("K7MQ4X");
  if (code === null) throw new Error("test code is invalid");
  return code;
})();

function newRoom(maxPlayers = 2): Room {
  return createRoom({
    code: CODE,
    gameId: "probe-event",
    limits: { maxPlayers, seatHoldMs: DEFAULT_SEAT_HOLD_MS },
    now: 0,
  });
}

/** Applies events that must all succeed. */
function apply(room: Room, ...events: RoomEvent[]): Room {
  return events.reduce((r, event) => {
    const outcome = reduceRoom(r, event);
    if (!outcome.ok) throw new Error(`${event.type} rejected: ${outcome.reason}`);
    return outcome.room;
  }, room);
}

const join = (playerId: string, now = 1, tokenHash = `hash-${playerId}`, nickname = playerId): RoomEvent => ({
  type: "join",
  playerId,
  nickname,
  tokenHash,
  now,
});

function member(room: Room, playerId: string) {
  const found = room.members.find((m) => m.playerId === playerId);
  if (found === undefined) throw new Error(`${playerId} is not a member`);
  return found;
}

describe("createRoom", () => {
  it("starts in Lobby with no members and no host", () => {
    const room = newRoom();
    expect(room).toMatchObject({ code: CODE, status: "lobby", hostId: null, members: [], emptySince: 0 });
  });
});

describe("join", () => {
  it("makes the first member the host, seated at seat 0", () => {
    const outcome = reduceRoom(newRoom(), join("a"));
    expect(outcome).toMatchObject({ ok: true, effects: [{ type: "broadcast" }, { type: "persist" }] });
    const room = apply(newRoom(), join("a"));
    expect(room.hostId).toBe("a");
    expect(member(room, "a")).toMatchObject({ seat: 0, connected: true, seatedAt: 1 });
    expect(room.emptySince).toBeNull();
  });

  it("seats later members in the lowest free seat and keeps the host", () => {
    const room = apply(newRoom(3), join("a"), join("b", 2), join("c", 3), { type: "leave", playerId: "b", now: 4 });
    const again = apply(room, join("d", 5));
    expect(again.hostId).toBe("a");
    expect(member(again, "d").seat).toBe(1);
  });

  it("makes a member a spectator when every seat is taken", () => {
    const room = apply(newRoom(2), join("a"), join("b"), join("c"));
    expect(member(room, "c")).toMatchObject({ seat: null, seatedAt: null });
  });

  it("reconnects a member with the same token hash and keeps the seat", () => {
    let room = apply(newRoom(), join("a"), join("b", 2), { type: "disconnect", playerId: "b", now: 3 });
    expect(member(room, "b")).toMatchObject({ connected: false, awaySince: 3, seat: 1 });
    const outcome = reduceRoom(room, join("b", 4));
    expect(outcome).toMatchObject({ ok: true, effects: [{ type: "broadcast" }] });
    room = apply(room, join("b", 4));
    expect(member(room, "b")).toMatchObject({ connected: true, awaySince: null, seat: 1, seatedAt: 2, joinedAt: 2 });
  });

  it("takes a changed nickname on rejoin and persists it", () => {
    const room = apply(newRoom(), join("a"));
    const outcome = reduceRoom(room, join("a", 2, "hash-a", "Andrii"));
    expect(outcome).toMatchObject({ ok: true, effects: [{ type: "broadcast" }, { type: "persist" }] });
    expect(apply(room, join("a", 2, "hash-a", "Andrii")).members[0]?.nickname).toBe("Andrii");
  });

  it("rejects a join with the member's playerId but another token hash", () => {
    const room = apply(newRoom(), join("a"));
    expect(reduceRoom(room, join("a", 2, "other-hash"))).toEqual({ ok: false, reason: "identity-mismatch" });
  });

  it("rejects joins once the room is closed", () => {
    const room = apply(newRoom(), { type: "tick", now: EMPTY_CLOSE_MS });
    expect(room.status).toBe("closed");
    expect(reduceRoom(room, join("a", EMPTY_CLOSE_MS + 1))).toEqual({ ok: false, reason: "room-closed" });
  });
});

const away = () => apply(newRoom(2), join("a"), join("b", 2), { type: "disconnect", playerId: "b", now: 10 });

describe("seat hold", () => {
  it("keeps the seat while the hold lasts", () => {
    const room = apply(away(), { type: "tick", now: 10 + DEFAULT_SEAT_HOLD_MS - 1 });
    expect(member(room, "b").seat).toBe(1);
  });

  it("makes the player a spectator when the hold runs out", () => {
    const outcome = reduceRoom(away(), { type: "tick", now: 10 + DEFAULT_SEAT_HOLD_MS });
    expect(outcome).toMatchObject({ ok: true, effects: [{ type: "broadcast" }, { type: "persist" }] });
    const room = apply(away(), { type: "tick", now: 10 + DEFAULT_SEAT_HOLD_MS });
    expect(member(room, "b")).toMatchObject({ seat: null, lastSeat: 1, seatedAt: null });
  });

  it("gives the old seat back on return when it is still free", () => {
    const t = 10 + DEFAULT_SEAT_HOLD_MS;
    const room = apply(away(), { type: "tick", now: t }, join("b", t + 1));
    expect(member(room, "b")).toMatchObject({ seat: 1, lastSeat: null, seatedAt: t + 1 });
  });

  it("gives another free seat when the old one was taken", () => {
    const t = 10 + DEFAULT_SEAT_HOLD_MS;
    let room = apply(newRoom(3), join("a"), join("b", 2), { type: "disconnect", playerId: "b", now: 10 });
    room = apply(room, { type: "tick", now: t }, join("c", t + 1), join("b", t + 2));
    expect(member(room, "c").seat).toBe(1);
    expect(member(room, "b").seat).toBe(2);
  });

  it("leaves the player a spectator when no seat is free on return", () => {
    const t = 10 + DEFAULT_SEAT_HOLD_MS;
    const room = apply(away(), { type: "tick", now: t }, join("c", t + 1), join("b", t + 2));
    expect(member(room, "b")).toMatchObject({ seat: null, lastSeat: 1, connected: true });
  });
});

describe("host rules", () => {
  it("passes the host to the longest-seated connected player when the host leaves", () => {
    const room = apply(newRoom(3), join("a"), join("b", 2), join("c", 3), { type: "leave", playerId: "a", now: 4 });
    expect(room.hostId).toBe("b");
  });

  it("prefers a connected member over a disconnected one", () => {
    const room = apply(
      newRoom(3),
      join("a"),
      join("b", 2),
      join("c", 3),
      { type: "disconnect", playerId: "b", now: 4 },
      { type: "leave", playerId: "a", now: 5 },
    );
    expect(room.hostId).toBe("c");
  });

  it("prefers a connected spectator over a disconnected player", () => {
    const room = apply(
      newRoom(2),
      join("a"),
      join("b", 2),
      join("c", 3),
      { type: "disconnect", playerId: "b", now: 4 },
      { type: "leave", playerId: "a", now: 5 },
    );
    expect(room.hostId).toBe("c");
  });

  it("falls back to a disconnected member when nobody is connected", () => {
    const room = apply(
      newRoom(),
      join("a"),
      join("b", 2),
      { type: "disconnect", playerId: "b", now: 3 },
      {
        type: "leave",
        playerId: "a",
        now: 4,
      },
    );
    expect(room.hostId).toBe("b");
  });

  it("has no host once the last member leaves", () => {
    const room = apply(newRoom(), join("a"), { type: "leave", playerId: "a", now: 2 });
    expect(room).toMatchObject({ hostId: null, members: [], emptySince: 2 });
  });

  it("passes the host on after 30 s away, not before", () => {
    const room = apply(newRoom(), join("a"), join("b", 2), { type: "disconnect", playerId: "a", now: 10 });
    expect(apply(room, { type: "tick", now: 10 + HOST_AWAY_MS - 1 }).hostId).toBe("a");
    expect(apply(room, { type: "tick", now: 10 + HOST_AWAY_MS }).hostId).toBe("b");
  });

  it("keeps an away host when nobody else is connected", () => {
    const room = apply(
      newRoom(),
      join("a"),
      join("b", 2),
      { type: "disconnect", playerId: "b", now: 3 },
      { type: "disconnect", playerId: "a", now: 4 },
    );
    const outcome = reduceRoom(room, { type: "tick", now: 4 + HOST_AWAY_MS });
    expect(outcome.ok && outcome.room.hostId).toBe("a");
  });

  it("lets the host kick a member", () => {
    const outcome = reduceRoom(apply(newRoom(), join("a"), join("b", 2)), {
      type: "kick",
      by: "a",
      target: "b",
      now: 3,
    });
    expect(outcome).toMatchObject({
      ok: true,
      effects: [{ type: "broadcast" }, { type: "persist" }, { type: "removed", playerId: "b", reason: "kicked" }],
    });
    expect(outcome.ok && outcome.room.members.map((m) => m.playerId)).toEqual(["a"]);
  });

  it("lets the host transfer the host role to a connected member", () => {
    const room = apply(newRoom(), join("a"), join("b", 2), { type: "transferHost", by: "a", target: "b", now: 3 });
    expect(room.hostId).toBe("b");
  });

  it.each([
    [{ type: "kick", by: "b", target: "a", now: 3 }, "not-host"],
    [{ type: "transferHost", by: "b", target: "a", now: 3 }, "not-host"],
    [{ type: "kick", by: "x", target: "b", now: 3 }, "not-a-member"],
    [{ type: "kick", by: "a", target: "a", now: 3 }, "invalid-target"],
    [{ type: "kick", by: "a", target: "x", now: 3 }, "invalid-target"],
    [{ type: "transferHost", by: "a", target: "x", now: 3 }, "invalid-target"],
  ] as const)("rejects %j with %s", (event, reason) => {
    expect(reduceRoom(apply(newRoom(), join("a"), join("b", 2)), event)).toEqual({ ok: false, reason });
  });

  it("rejects a transfer to a disconnected member", () => {
    const room = apply(newRoom(), join("a"), join("b", 2), { type: "disconnect", playerId: "b", now: 3 });
    expect(reduceRoom(room, { type: "transferHost", by: "a", target: "b", now: 4 })).toEqual({
      ok: false,
      reason: "invalid-target",
    });
  });
});

describe("leave and disconnect", () => {
  it("removes a leaving member and says so", () => {
    const outcome = reduceRoom(apply(newRoom(), join("a"), join("b", 2)), { type: "leave", playerId: "b", now: 3 });
    expect(outcome).toMatchObject({
      ok: true,
      effects: [{ type: "broadcast" }, { type: "persist" }, { type: "removed", playerId: "b", reason: "left" }],
    });
  });

  it("rejects leave from a non-member", () => {
    expect(reduceRoom(newRoom(), { type: "leave", playerId: "x", now: 1 })).toEqual({
      ok: false,
      reason: "not-a-member",
    });
  });

  it("ignores a disconnect of a non-member or an already disconnected member", () => {
    const room = apply(newRoom(), join("a"), { type: "disconnect", playerId: "a", now: 2 });
    expect(reduceRoom(room, { type: "disconnect", playerId: "a", now: 3 })).toEqual({ ok: true, room, effects: [] });
    expect(reduceRoom(room, { type: "disconnect", playerId: "x", now: 3 })).toEqual({ ok: true, room, effects: [] });
  });

  it("does not count a disconnect as activity", () => {
    const room = apply(newRoom(), join("a", 5), { type: "disconnect", playerId: "a", now: 9 });
    expect(room.lastActivityAt).toBe(5);
    expect(room.emptySince).toBe(9);
  });
});

describe("closing", () => {
  it("closes a room nobody joined after the empty timeout", () => {
    expect(apply(newRoom(), { type: "tick", now: EMPTY_CLOSE_MS - 1 }).status).toBe("lobby");
    const outcome = reduceRoom(newRoom(), { type: "tick", now: EMPTY_CLOSE_MS });
    expect(outcome).toMatchObject({
      ok: true,
      effects: [{ type: "broadcast" }, { type: "persist" }, { type: "closed", reason: "empty" }],
    });
  });

  it("closes a room whose members all went away, counted from the last disconnect", () => {
    const room = apply(
      newRoom(),
      join("a"),
      join("b", 2),
      { type: "disconnect", playerId: "a", now: 100 },
      {
        type: "disconnect",
        playerId: "b",
        now: 200,
      },
    );
    expect(apply(room, { type: "tick", now: 200 + EMPTY_CLOSE_MS - 1 }).status).toBe("lobby");
    expect(apply(room, { type: "tick", now: 200 + EMPTY_CLOSE_MS }).status).toBe("closed");
  });

  it("keeps a room open while one member is connected", () => {
    const room = apply(newRoom(), join("a"), { type: "tick", now: 10 * EMPTY_CLOSE_MS });
    expect(room.status).toBe("lobby");
  });

  it("ignores ticks and disconnects once closed", () => {
    const room = apply(newRoom(), { type: "tick", now: EMPTY_CLOSE_MS });
    expect(reduceRoom(room, { type: "tick", now: 2 * EMPTY_CLOSE_MS })).toEqual({ ok: true, room, effects: [] });
    expect(reduceRoom(room, { type: "disconnect", playerId: "a", now: 1 })).toEqual({ ok: true, room, effects: [] });
    expect(reduceRoom(room, { type: "leave", playerId: "a", now: 1 })).toEqual({ ok: false, reason: "room-closed" });
  });

  it("emits nothing for a tick that changes nothing", () => {
    const room = apply(newRoom(), join("a"));
    expect(reduceRoom(room, { type: "tick", now: 5 })).toEqual({ ok: true, room, effects: [] });
  });
});

const lobby = () => apply(newRoom(), join("a"), join("b", 2));
const start = (by = "a", minPlayers = 1): RoomEvent => ({ type: "start", by, minPlayers, now: 5 });

describe("start, startFailed and begin", () => {
  it("lets the host start: Starting, written, shown, and handed off", () => {
    const outcome = reduceRoom(lobby(), start());
    expect(outcome).toMatchObject({
      ok: true,
      room: { status: "starting", lastActivityAt: 5 },
      effects: [{ type: "broadcast" }, { type: "persist" }, { type: "handOff" }],
    });
  });

  it.each([
    ["a guest", start("b"), "not-host"],
    ["a stranger", start("x"), "not-a-member"],
    ["too few connected players", start("a", 3), "not-enough-players"],
  ])("refuses a start by %s", (_name, event, reason) => {
    expect(reduceRoom(lobby(), event)).toEqual({ ok: false, reason });
  });

  it("counts only connected, seated players", () => {
    const bAway = apply(lobby(), { type: "disconnect", playerId: "b", now: 3 });
    expect(reduceRoom(bAway, start("a", 2))).toEqual({ ok: false, reason: "not-enough-players" });
    expect(reduceRoom(bAway, start("a", 0)).ok).toBe(true); // at least one player, whatever the game says
  });

  it("refuses a second start", () => {
    expect(reduceRoom(apply(lobby(), start()), start())).toEqual({ ok: false, reason: "invalid-state" });
  });

  it("goes back to Lobby when the hand-off fails", () => {
    const failed = reduceRoom(apply(lobby(), start()), { type: "startFailed", now: 9 });
    expect(failed).toMatchObject({
      ok: true,
      room: { status: "lobby" },
      effects: [{ type: "broadcast" }, { type: "persist" }],
    });
    const room = lobby();
    expect(reduceRoom(room, { type: "startFailed", now: 9 })).toEqual({ ok: true, room, effects: [] });
  });

  it("begins the game once, from Starting only", () => {
    const begun = apply(lobby(), start(), { type: "begin", now: 7 });
    expect(begun.status).toBe("inGame");
    expect(reduceRoom(begun, { type: "begin", now: 8 })).toEqual({ ok: true, room: begun, effects: [] });
    expect(reduceRoom(lobby(), { type: "begin", now: 8 })).toEqual({ ok: false, reason: "invalid-state" });
  });

  it("keeps joins, leaves and timers working in the game", () => {
    let room = apply(lobby(), start(), { type: "begin", now: 7 }, join("c", 8));
    expect(member(room, "c").seat).toBeNull(); // two seats, both taken: a spectator
    room = apply(room, { type: "leave", playerId: "b", now: 9 }, join("c", 10));
    expect(member(room, "c").seat).toBe(1);
    expect(room.status).toBe("inGame");
  });
});
