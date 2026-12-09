// `pnpm bots`: bots play a realtime game against the local stack (`pnpm dev`) and print a JSON
// summary; the exit code is 1 when a bot saw a problem.
import { probeRealtimeGame } from "@pet-game/probe-definition";
import { probeRealtime } from "@pet-game/probe-manifest";
import { parseArgs } from "./args.ts";
import { runBots } from "./run.ts";

const args = parseArgs(process.argv.slice(2));
if (args.game !== probeRealtime.id) {
  console.error(`the bots play ${probeRealtime.id} only`);
  process.exit(1);
}
const summary = await runBots(args, probeRealtimeGame);
console.log(JSON.stringify(summary, null, 2));
process.exit(summary.ok ? 0 : 1);
