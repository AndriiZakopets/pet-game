// `pnpm bots` arguments (ADR-0011 → Commands). Pure: `main.ts` passes `process.argv` in.

export type BotTransport = "webrtc" | "websocket";

export interface BotArgs {
  /** The standard pool's room server, which creates the room. */
  readonly url: string;
  readonly game: string;
  readonly players: number;
  readonly durationMs: number;
  /** `webrtc`: each bot opens a DataChannel (and must get one); `websocket`: binary frames only. */
  readonly transport: BotTransport;
  /** Seeds the bots' random buttons, so a run can be repeated. */
  readonly seed: number;
}

export const DEFAULT_ARGS: BotArgs = {
  url: "http://localhost:8787",
  game: "probe-realtime",
  players: 2,
  durationMs: 10_000,
  transport: "webrtc",
  seed: 1,
};

export const USAGE =
  "pnpm bots [--url=http://localhost:8787] [--game=probe-realtime] [--players=2] [--duration=10] [--transport=webrtc|websocket] [--seed=1]";

function integer(name: string, text: string, min: number, max: number): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`invalid --${name}=${text}`);
  return value;
}

export function parseArgs(argv: readonly string[]): BotArgs {
  let args = DEFAULT_ARGS;
  for (const arg of argv) {
    if (arg === "--") continue; // what `pnpm run` may pass before the arguments
    const match = /^--([a-z]+)=(.*)$/.exec(arg);
    const name = match?.[1];
    const value = match?.[2];
    if (name === undefined || value === undefined) throw new Error(`unknown argument ${arg}\n${USAGE}`);
    if (name === "url") args = { ...args, url: value.replace(/\/$/, "") };
    else if (name === "game") args = { ...args, game: value };
    else if (name === "players") args = { ...args, players: integer(name, value, 1, 8) };
    else if (name === "duration") args = { ...args, durationMs: integer(name, value, 1, 3_600) * 1_000 };
    else if (name === "seed") args = { ...args, seed: integer(name, value, 0, 2 ** 32 - 1) };
    else if (name === "transport" && (value === "webrtc" || value === "websocket"))
      args = { ...args, transport: value };
    else throw new Error(`unknown argument ${arg}\n${USAGE}`);
  }
  return args;
}
