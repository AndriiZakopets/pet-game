import type { RoomView } from "@pet-game/room-protocol";
import { describe, expect, it } from "vitest";
import { INITIAL, type RoomState, backoffMs, dropped, isFinal, receive } from "./state.ts";

const ROOM: RoomView = {
  code: "K7MQ4X",
  gameId: "probe-event",
  status: "lobby",
  hostId: "a",
  maxPlayers: 8,
  members: [],
};
const joined: RoomState = { phase: "joined", room: ROOM, you: "a", seq: 2 };

describe("receive", () => {
  it("shows the room from the first view on", () => {
    expect(receive(INITIAL, { type: "welcome", protocol: 1, build: "x" })).toBe(INITIAL);
    expect(receive(INITIAL, { type: "room", seq: 1, you: "a", room: ROOM })).toEqual({
      phase: "joined",
      room: ROOM,
      you: "a",
      seq: 1,
    });
  });

  it("ignores an older or repeated view", () => {
    expect(receive(joined, { type: "room", seq: 2, you: "a", room: { ...ROOM, hostId: "b" } })).toBe(joined);
    expect(receive(joined, { type: "room", seq: 3, you: "a", room: ROOM })).toMatchObject({ seq: 3 });
  });

  it("fails on an error before the first view, and keeps the lobby on an error after it", () => {
    expect(receive(INITIAL, { type: "error", reason: "room-not-found" })).toEqual({
      phase: "failed",
      reason: "room-not-found",
    });
    expect(receive(joined, { type: "error", reason: "not-host" })).toBe(joined);
  });

  it("fails on reject and ends on removed", () => {
    expect(receive(INITIAL, { type: "reject", reason: "protocol-unsupported" })).toEqual({
      phase: "failed",
      reason: "protocol-unsupported",
    });
    expect(receive(joined, { type: "removed", reason: "replaced" })).toEqual({ phase: "removed", reason: "replaced" });
  });

  it("stays final", () => {
    const failed: RoomState = { phase: "failed", reason: "rate-limited" };
    expect(isFinal(failed)).toBe(true);
    expect(receive(failed, { type: "room", seq: 9, you: "a", room: ROOM })).toBe(failed);
    expect(dropped(failed)).toBe(failed);
  });
});

describe("dropped", () => {
  it("keeps the last view on screen while reconnecting", () => {
    expect(dropped(joined)).toEqual({ phase: "reconnecting", room: ROOM, you: "a" });
    expect(dropped(INITIAL)).toEqual({ phase: "reconnecting", room: null, you: null });
    const reconnecting = dropped(joined);
    expect(dropped(reconnecting)).toBe(reconnecting);
  });

  it("accepts the next view after a reconnect, whatever its seq", () => {
    expect(receive(dropped(joined), { type: "room", seq: 1, you: "a", room: ROOM })).toMatchObject({
      phase: "joined",
      seq: 1,
    });
  });
});

describe("backoffMs", () => {
  it("doubles from 250 ms up to 5 s, with jitter between half and all of it", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((a) => backoffMs(a, 0.999_999))).toEqual([
      250, 500, 1_000, 2_000, 4_000, 5_000, 5_000,
    ]);
    expect(backoffMs(0, 0)).toBe(125);
    expect(backoffMs(9, 0)).toBe(2_500);
  });
});
