// The results of a finished round (#301), as pure functions: which result the page shows, what it
// says about the player, how it writes the time, and whether the room has players enough.
import type { RoundResult } from "@pet-game/game-contract";
import type { MemberView } from "@pet-game/room-protocol";
import { nicknameInSeat } from "./seats.ts";

/** A round's result with each player's nickname as it was when the page first saw it. */
export interface ShownResult {
  readonly timeMs: number;
  readonly players: readonly { readonly seat: number; readonly nickname: string | null; readonly value: number }[];
}

/**
 * The result the page shows after the game client reported `reported`. A round's result does not
 * change once shown: the first one the page sees stays, with its nicknames, while a seat vacated
 * afterwards drops out of the game's own (its completing tick's result is the round's). A result
 * with another time is another round (the page missed a whole one in between): it replaces the
 * shown one. `null` once the round starts over.
 */
export function shownResult(
  shown: ShownResult | null,
  reported: RoundResult | null,
  members: readonly MemberView[],
): ShownResult | null {
  if (reported === null) return null;
  if (shown !== null && shown.timeMs === reported.timeMs) return shown;
  return {
    timeMs: reported.timeMs,
    players: reported.players.map((p) => ({ ...p, nickname: nicknameInSeat(members, p.seat) })),
  };
}

/**
 * Whether the player holds a seat but did not play the round to its end: they joined after it was
 * finished, so their character appears only when the host plays again.
 */
export function joinedAfterFinish(shown: ShownResult, seat: number | null): boolean {
  return seat !== null && !shown.players.some((p) => p.seat === seat);
}

/** A duration as minutes, seconds and tenths, `m:ss.s`, with the locale's decimal separator. */
export function formatDuration(ms: number, locale: string): string {
  const tenths = Math.max(0, Math.round(ms / 100));
  const minutes = Math.floor(tenths / 600);
  const seconds = (tenths % 600) / 10;
  const format = new Intl.NumberFormat(locale, {
    minimumIntegerDigits: 2,
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    useGrouping: false,
  });
  return `${minutes}:${format.format(seconds)}`;
}

/**
 * Whether fewer players hold a seat than the game needs. A game with a minimum (Hurtom's demo level
 * needs two) cannot be finished by fewer, and a restart does not change that: the page says more
 * players are needed. A seat held for a player who dropped still counts.
 */
export function needsPlayers(members: readonly MemberView[], minPlayers: number): boolean {
  return members.filter((m) => m.seat !== null).length < minPlayers;
}
