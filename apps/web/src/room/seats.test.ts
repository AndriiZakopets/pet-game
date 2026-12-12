import type { MemberView } from "@pet-game/room-protocol";
import { describe, expect, it } from "vitest";
import { nicknameInSeat } from "./seats.ts";

const member = (playerId: string, nickname: string, seat: number | null): MemberView => ({
  playerId,
  nickname,
  seat,
  connected: true,
});

describe("nicknameInSeat", () => {
  const members = [member("a", "Оля", 0), member("b", "Sam", null), member("c", "Андрій", 2)];

  it("names the member in each seat", () => {
    expect(nicknameInSeat(members, 0)).toBe("Оля");
    expect(nicknameInSeat(members, 2)).toBe("Андрій");
  });

  it("gives null for an empty seat; a spectator holds none", () => {
    expect(nicknameInSeat(members, 1)).toBeNull();
    expect(nicknameInSeat([], 0)).toBeNull();
  });
});
