import type { MemberView, RoomView } from "@pet-game/room-protocol";
import { describe, expect, it } from "vitest";
import { announcements } from "./announce.ts";

const member = (playerId: string, connected = true): MemberView => ({
  playerId,
  nickname: playerId.toUpperCase(),
  seat: 0,
  connected,
});
const view = (members: MemberView[], hostId = "me"): RoomView => ({
  code: "K7MQ4X",
  gameId: "probe-event",
  status: "lobby",
  hostId,
  maxPlayers: 8,
  members,
});

describe("announcements", () => {
  it("says nothing for the first view", () => {
    expect(announcements(null, view([member("me"), member("a")]), "me")).toEqual([]);
  });

  it("announces joins, leaves, away and back of others, never of the player", () => {
    const before = view([member("me"), member("a"), member("b"), member("c", false)]);
    const after = view([member("me", false), member("a", false), member("c"), member("d")]);
    expect(announcements(before, after, "me")).toEqual([
      { kind: "wentAway", nickname: "A" },
      { kind: "cameBack", nickname: "C" },
      { kind: "joined", nickname: "D" },
      { kind: "left", nickname: "B" },
    ]);
  });

  it("announces a new host, also when it is the player", () => {
    const before = view([member("me"), member("a")], "a");
    expect(announcements(before, view([member("me")], "me"), "me")).toEqual([
      { kind: "left", nickname: "A" },
      { kind: "newHost", nickname: "ME" },
    ]);
  });
});
