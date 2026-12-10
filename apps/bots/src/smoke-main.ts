// `pnpm --filter @pet-game/bots smoke -- --url=<url> [--build=<id>] [--repeat-for=<seconds>]`:
// runs the deploy smoke (smoke.ts) once, or again every 20 seconds for `--repeat-for` seconds
// (release.yml's 5-minute staging canary). `--game=probe-realtime` runs the realtime smoke instead:
// bots play a realtime game through the hand-off, starting new rooms for up to 8 minutes while the
// VM boots. Prints one JSON line per run; exit code 1 on any failure.
import { runRealtimeSmoke, runSmoke } from "./smoke.ts";

const EVERY_MS = 20_000;
const USAGE =
  "usage: smoke --url=<url> [--build=<id>] [--repeat-for=<seconds>] | smoke --url=<url> --game=probe-realtime";

const flags = new Map<string, string>();
for (const arg of process.argv.slice(2)) {
  if (arg === "--") continue;
  const match = /^--(url|build|repeat-for|game)=(.+)$/.exec(arg);
  if (match?.[1] === undefined || match[2] === undefined) {
    console.error(`unknown argument ${arg}; ${USAGE}`);
    process.exit(2);
  }
  flags.set(match[1], match[2]);
}
const url = flags.get("url")?.replace(/\/$/, "");
if (url === undefined) {
  console.error("--url is required");
  process.exit(2);
}
const game = flags.get("game") ?? "probe-event";
if (game === "probe-realtime") {
  if (flags.has("build") || flags.has("repeat-for")) {
    console.error(`--game=probe-realtime takes only --url; ${USAGE}`);
    process.exit(2);
  }
  const result = await runRealtimeSmoke({ url, log: (line) => console.error(line) }).catch((error: unknown) => ({
    ok: false,
    room: null,
    problems: [String(error)],
    attempts: 0,
  }));
  console.log(JSON.stringify({ time: new Date().toISOString(), game, ...result }));
  process.exit(result.ok ? 0 : 1);
}
if (game !== "probe-event") {
  console.error(`unknown --game=${game}; ${USAGE}`);
  process.exit(2);
}
const repeatForMs = Number(flags.get("repeat-for") ?? "0") * 1_000;
const stopAt = Date.now() + repeatForMs;
let failures = 0;
for (;;) {
  const result = await runSmoke({ url, build: flags.get("build") ?? null }).catch((error: unknown) => ({
    ok: false,
    room: null,
    problems: [String(error)],
  }));
  console.log(JSON.stringify({ time: new Date().toISOString(), ...result }));
  if (!result.ok) failures += 1;
  if (failures > 0 || Date.now() + EVERY_MS > stopAt) break;
  await new Promise((resolve) => setTimeout(resolve, EVERY_MS));
}
process.exit(failures === 0 ? 0 : 1);
