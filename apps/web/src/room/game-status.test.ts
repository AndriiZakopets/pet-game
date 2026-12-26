import { describe, expect, it } from "vitest";
import { gameStatusMessage, shownStatus } from "./game-status.ts";

describe("game status", () => {
  it("tells a page older than the room's game to reload, and a newer one to start a new room", () => {
    expect(gameStatusMessage("outdated")).toBe("platform.game.outdated");
    expect(gameStatusMessage("roomOutdated")).toBe("platform.game.roomOutdated");
  });

  it("says nothing while the game plays, and names every other phase", () => {
    expect(gameStatusMessage("playing")).toBeNull();
    expect((["loading", "failed", "syncing", "frozen"] as const).map((load) => gameStatusMessage(load))).toEqual([
      "platform.game.loading",
      "platform.game.loadFailed",
      "platform.game.syncing",
      "platform.game.frozen",
    ]);
  });

  it("freezes a running game while the control channel reconnects, but keeps a refusal on screen", () => {
    expect(shownStatus("playing", false)).toBe("frozen");
    expect(shownStatus("syncing", false)).toBe("frozen");
    expect(shownStatus("outdated", false)).toBe("outdated");
    expect(shownStatus("roomOutdated", false)).toBe("roomOutdated");
    expect(shownStatus("playing", true)).toBe("playing");
  });
});
