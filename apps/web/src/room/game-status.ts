// What the game frame says around the game (GameView's live region), as a pure function of the
// game client's status, the loading phase and the control channel.
import type { GameClientStatus } from "@pet-game/sync-realtime/client";
import type { MessageId } from "../messages.ts";

/** Where the game's client bundle is: still loading, failed to load, or running with a status. */
export type GameLoad = "loading" | "failed" | GameClientStatus;

const MESSAGES: Readonly<Record<GameLoad, MessageId | null>> = {
  loading: "platform.game.loading",
  failed: "platform.game.loadFailed",
  syncing: "platform.game.syncing",
  playing: null,
  frozen: "platform.game.frozen",
  // The page's game is older than the room's: a reload loads the newer one (ADR-0005 → Decision 5).
  outdated: "platform.game.outdated",
  // The room finishes its game on the previous build: a reload cannot help (#299).
  roomOutdated: "platform.game.roomOutdated",
};

/** The status a running client shows: frozen while the control channel reconnects, unless it refused the room's game. */
export function shownStatus(status: GameClientStatus, connected: boolean): GameClientStatus {
  const refused = status === "outdated" || status === "roomOutdated";
  return !connected && !refused ? "frozen" : status;
}

/** The message for the live region; `null` while the game plays. */
export function gameStatusMessage(load: GameLoad): MessageId | null {
  return MESSAGES[load];
}
