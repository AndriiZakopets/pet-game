import { describe, expect, it } from "vitest";
import { DEFAULT_ARGS } from "./args.ts";
import { BOT_GAMES } from "./games.ts";

describe("the bots' games", () => {
  it("play the probe squares by default and the first game by its id", () => {
    expect([...BOT_GAMES.keys()]).toEqual(["probe-realtime", "hurtom"]);
    expect(BOT_GAMES.has(DEFAULT_ARGS.game)).toBe(true);
  });
});
