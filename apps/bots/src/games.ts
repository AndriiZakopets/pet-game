// The games the bots play, by id: each realtime game's kit shape from its definition. `pnpm bots
// --game=<id>` picks one (the probe squares by default; `hurtom` for the first game, #74).
import { hurtomGame } from "@pet-game/hurtom-definition";
import { hurtom } from "@pet-game/hurtom-manifest";
import { probeRealtimeGame } from "@pet-game/probe-definition";
import { probeRealtime } from "@pet-game/probe-manifest";
import type { RealtimeGame } from "@pet-game/sync-realtime";
import type { BotArgs } from "./args.ts";
import { type RunOptions, type RunSummary, runBots } from "./run.ts";

/** Runs the bots on one game; the game's state type stays inside. */
export type PlayGame = (args: BotArgs, options: RunOptions) => Promise<RunSummary>;

const play =
  <S>(game: RealtimeGame<S>): PlayGame =>
  (args, options) =>
    runBots(args, game, options);

export const BOT_GAMES: ReadonlyMap<string, PlayGame> = new Map([
  [probeRealtime.id, play(probeRealtimeGame)],
  [hurtom.id, play(hurtomGame)],
]);
