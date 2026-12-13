// What the lobby shows while the room is Starting (#50): the seconds since the player saw it
// start, the moments the live region speaks (accessibility.md rule 6: progress is announced, not
// every second of it), and the host's button label after a failed start. Pure: the page passes
// the clock in.
import type { ErrorReason } from "@pet-game/room-protocol";
import type { MessageId } from "../messages.ts";

/** The live region repeats the progress this often, in seconds. */
export const ANNOUNCE_EVERY_S = 15;

/** Whole seconds from `since` to `now` (milliseconds), never negative. */
export function elapsedSeconds(since: number, now: number): number {
  return Math.max(0, Math.floor((now - since) / 1_000));
}

/** The seconds the live region says: the last multiple of `ANNOUNCE_EVERY_S`, so it changes only that often. */
export function announcedSeconds(elapsed: number): number {
  return elapsed - (elapsed % ANNOUNCE_EVERY_S);
}

/** The host's start button: "Try again" after a start that failed, else "Start the game". */
export function startLabel(error: ErrorReason | null): MessageId {
  return error === "start-failed" ? "platform.room.tryAgain" : "platform.room.start";
}
