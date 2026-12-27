import type { MemberView } from "@pet-game/room-protocol";
import { describe, expect, it } from "vitest";
import { isMenuKey, menuItems, playerRows } from "./menu.ts";

const none = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };

describe("isMenuKey", () => {
  it("is Escape by itself, and no other key", () => {
    expect(isMenuKey({ code: "Escape", ...none })).toBe(true);
    for (const code of ["KeyM", "Enter", "Space", "ArrowLeft", "F1", "Backspace"])
      expect(isMenuKey({ code, ...none })).toBe(false);
  });

  it("leaves Escape with a modifier to the browser, and one that ends an IME composition to the IME", () => {
    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const)
      expect(isMenuKey({ code: "Escape", ...none, [modifier]: true })).toBe(false);
    expect(isMenuKey({ code: "Escape", ...none, isComposing: true })).toBe(false);
    expect(isMenuKey({ code: "Escape", ...none, isComposing: false })).toBe(true);
  });

  it("ignores a held Escape's auto-repeat, which is not a new press", () => {
    expect(isMenuKey({ code: "Escape", ...none, repeat: true })).toBe(false);
    expect(isMenuKey({ code: "Escape", ...none, repeat: false })).toBe(true);
  });
});

describe("menuItems", () => {
  it("gives the host Resume, Restart and Leave, and everyone else Resume and Leave", () => {
    expect(menuItems(true)).toEqual(["resume", "restart", "leave"]);
    expect(menuItems(false)).toEqual(["resume", "leave"]);
  });
});

const member = (playerId: string, nickname: string, seat: number | null, connected = true): MemberView => ({
  playerId,
  nickname,
  seat,
  connected,
});
const colour = (seat: number) => `#00000${seat}`;

describe("playerRows", () => {
  it("lists seated players by seat, then spectators, with the seat's colour, host, you and away", () => {
    const rows = playerRows(
      [member("c", "Іра", 2), member("s", "Глядач", null), member("a", "Оля", 0), member("b", "Андрій", 1, false)],
      "a",
      "b",
      colour,
    );
    expect(rows.map((r) => [r.nickname, r.seat, r.colour, r.isHost, r.isYou, r.connected])).toEqual([
      ["Оля", 0, "#000000", true, false, true],
      ["Андрій", 1, "#000001", false, true, false],
      ["Іра", 2, "#000002", false, false, true],
      ["Глядач", null, null, false, false, true],
    ]);
  });

  it("marks nobody as host or you when there is none, and keeps a game's missing colour null", () => {
    const rows = playerRows([member("a", "Оля", 0)], null, null, () => null);
    expect(rows).toEqual([
      { playerId: "a", nickname: "Оля", seat: 0, isHost: false, isYou: false, connected: true, colour: null },
    ]);
  });
});
