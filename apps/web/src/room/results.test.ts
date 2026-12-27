import type { MemberView } from "@pet-game/room-protocol";
import { describe, expect, it } from "vitest";
import { formatDuration, joinedAfterFinish, needsPlayers, shownResult } from "./results.ts";

const member = (playerId: string, nickname: string, seat: number | null, connected = true): MemberView => ({
  playerId,
  nickname,
  seat,
  connected,
});
const OLYA = member("a", "Оля", 0);
const ANDRII = member("b", "Андрій", 1);

describe("shownResult", () => {
  const finished = {
    timeMs: 12_340,
    players: [
      { seat: 0, value: 0 },
      { seat: 1, value: 2 },
    ],
  };

  it("shows the first result with the nicknames of that moment, and keeps it while the round stays finished", () => {
    const shown = shownResult(null, finished, [OLYA, ANDRII]);
    expect(shown).toEqual({
      timeMs: 12_340,
      players: [
        { seat: 0, nickname: "Оля", value: 0 },
        { seat: 1, nickname: "Андрій", value: 2 },
      ],
    });
    // Андрій's seat is vacated after the finish: the game's result drops him, the page keeps him.
    expect(shownResult(shown, { ...finished, players: [{ seat: 0, value: 0 }] }, [OLYA])).toBe(shown);
  });

  it("shows the next round's result when the page missed the restart in between (another time)", () => {
    const shown = shownResult(null, finished, [OLYA, ANDRII]);
    const next = { timeMs: 9_000, players: [{ seat: 0, value: 1 }] };
    expect(shownResult(shown, next, [OLYA])).toEqual({
      timeMs: 9_000,
      players: [{ seat: 0, nickname: "Оля", value: 1 }],
    });
  });

  it("clears once the round starts over, and shows nothing while it is played", () => {
    const shown = shownResult(null, finished, [OLYA, ANDRII]);
    expect(shownResult(shown, null, [OLYA, ANDRII])).toBeNull();
    expect(shownResult(null, null, [OLYA])).toBeNull();
    // A seat nobody holds any more by the time the page sees the result has no nickname.
    expect(shownResult(null, finished, [OLYA])?.players[1]?.nickname).toBeNull();
  });
});

describe("joinedAfterFinish", () => {
  const shown = { timeMs: 1_000, players: [{ seat: 0, nickname: "Оля", value: 0 }] };
  it("is true for a seat that did not play the round, false for a player in it and for a spectator", () => {
    expect(joinedAfterFinish(shown, 2)).toBe(true);
    expect(joinedAfterFinish(shown, 0)).toBe(false);
    expect(joinedAfterFinish(shown, null)).toBe(false);
  });
});

describe("formatDuration", () => {
  it.each([
    [0, "en", "0:00.0"],
    [12_340, "en", "0:12.3"],
    [12_340, "uk", "0:12,3"],
    [65_049, "en", "1:05.0"],
    [59_960, "en", "1:00.0"],
    [3_725_000, "en", "62:05.0"],
    [-5, "en", "0:00.0"],
  ])("writes %i ms in %s as %s", (ms, locale, text) => {
    expect(formatDuration(ms, locale)).toBe(text);
  });
});

describe("needsPlayers", () => {
  it("counts the seats held, a dropped player's included, against the game's minimum", () => {
    expect(needsPlayers([OLYA], 2)).toBe(true);
    expect(needsPlayers([OLYA, member("c", "Глядач", null)], 2)).toBe(true);
    expect(needsPlayers([OLYA, member("b", "Андрій", 1, false)], 2)).toBe(false);
    expect(needsPlayers([OLYA], 1)).toBe(false);
  });
});
