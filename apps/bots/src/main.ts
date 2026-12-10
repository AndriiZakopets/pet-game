// `pnpm bots`: bots play a realtime game against the local stack (`pnpm dev`) and print a JSON
// summary on stdout; progress (the room code and join link) goes to stderr. Ctrl+C stops the run
// and still prints the summary; a second Ctrl+C exits at once. The exit code is 1 when a bot saw a
// problem.
import { probeRealtimeGame } from "@pet-game/probe-definition";
import { probeRealtime } from "@pet-game/probe-manifest";
import { parseArgs } from "./args.ts";
import { runBots } from "./run.ts";

const args = parseArgs(process.argv.slice(2));
if (args.game !== probeRealtime.id) {
  console.error(`the bots play ${probeRealtime.id} only`);
  process.exit(1);
}
const controller = new AbortController();
process.on("SIGINT", () => {
  if (controller.signal.aborted) process.exit(130);
  controller.abort();
});
const summary = await runBots(args, probeRealtimeGame, {
  log: (line) => console.error(line),
  signal: controller.signal,
});
console.log(JSON.stringify(summary, null, 2));
process.exit(summary.ok ? 0 : 1);
