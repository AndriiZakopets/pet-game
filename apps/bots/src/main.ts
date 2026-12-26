// `pnpm bots`: bots play a realtime game against the local stack (`pnpm dev`) and print a JSON
// summary on stdout; progress (the room code and invite link) goes to stderr. Ctrl+C stops the run
// and still prints the summary; a second Ctrl+C exits at once. The exit code is 1 when a bot saw a
// problem.
import { type BotArgs, parseArgs } from "./args.ts";
import { BOT_GAMES } from "./games.ts";

let args: BotArgs;
try {
  args = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
const play = BOT_GAMES.get(args.game);
if (play === undefined) {
  console.error(`the bots play ${[...BOT_GAMES.keys()].join(" and ")} only`);
  process.exit(1);
}
const controller = new AbortController();
process.on("SIGINT", () => {
  if (controller.signal.aborted) process.exit(130);
  controller.abort();
});
const summary = await play(args, {
  log: (line) => console.error(line),
  signal: controller.signal,
});
console.log(JSON.stringify(summary, null, 2));
process.exit(summary.ok ? 0 : 1);
