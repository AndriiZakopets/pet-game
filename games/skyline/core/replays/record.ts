// Writes golden replays into this directory (README.md here explains when and how):
//   node games/skyline/core/replays/record.ts add <replay.json> <name>   a replay file from a game becomes a golden
//   node games/skyline/core/replays/record.ts rerecord                   every golden here, for the current SIM_VERSION
//   node games/skyline/core/replays/record.ts scripted                   the scripted goldens (seeded random and fixed input)
// then `pnpm format`. Each golden is `<name as a slug>.json`.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { INPUT, INPUT_MASK, SIM_VERSION, TICK_HZ } from "../src/sim.ts";
import { type Replay, decodeReplay } from "../src/replay.ts";
import { type GoldenData, decodeGolden, recordGolden } from "../src/golden.ts";

const dir = new URL("./", import.meta.url);

function write(name: string, replay: Replay): void {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const golden: GoldenData = recordGolden(name, { ...replay, simVersion: SIM_VERSION });
  const url = new URL(`${slug}.json`, dir);
  writeFileSync(url, `${JSON.stringify(golden)}\n`);
  console.log(
    `${slug}.json: ${golden.ticks} ticks, ${golden.changes.length} input changes, hash ${golden.expected.hash}`,
  );
}

/** mulberry32: a tiny seeded generator, plenty for test input. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Random input that each seat holds for a while, about three changes a second, as a player's. */
function scripted(levelId: string, seed: number, seconds: number, seats: number): Replay {
  const next = random(seed);
  const held = Array.from({ length: seats }, () => 0);
  const inputs: number[][] = [];
  for (let t = 0; t < seconds * TICK_HZ; t++) {
    for (let seat = 0; seat < seats; seat++) {
      if (next() < 3 / TICK_HZ) held[seat] = Math.floor(next() * (INPUT_MASK + 1));
    }
    inputs.push([...held]);
  }
  return { simVersion: SIM_VERSION, levelId, seats, inputs };
}

/** `ticks` ticks of holding right and pressing jump every other tick: hops right whenever on the ground. */
const hop = (ticks: number): (readonly [number, number])[] =>
  Array.from(
    { length: ticks / 2 },
    () =>
      [
        [1, INPUT.right | INPUT.jump],
        [1, INPUT.right],
      ] as const,
  ).flat();

/** One seat holding `script[i][1]` for `script[i][0]` ticks, in order. */
function holding(levelId: string, script: readonly (readonly [ticks: number, input: number])[]): Replay {
  const inputs = script.flatMap(([ticks, input]) => Array.from({ length: ticks }, () => [input]));
  return { simVersion: SIM_VERSION, levelId, seats: 1, inputs };
}

const [command, file, name] = process.argv.slice(2);
if (command === "add" && file !== undefined && name !== undefined) {
  write(name, decodeReplay(JSON.parse(readFileSync(file, "utf8"))));
} else if (command === "rerecord") {
  for (const f of readdirSync(dir).filter((entry) => entry.endsWith(".json"))) {
    const golden = decodeGolden(JSON.parse(readFileSync(new URL(f, dir), "utf8")));
    write(golden.name, golden.replay);
  }
} else if (command === "scripted") {
  write("two seats, 100 s", scripted("test-steps", 64, 100, 2));
  write("eight seats, 30 s", scripted("test-room", 2026, 30, 8));
  // test-steps: seat 0 hops up the steps, drops onto the top one, walks off its far end and falls to the floor.
  write("a body falls", holding("test-steps", [...hop(880), [100, 0], [60, INPUT.right], [150, 0]]));
  // test-steps: seat 0 hops up the steps into the wall and slides down it, still pushing into it.
  write("a body slides along a wall", holding("test-steps", [...hop(920), [200, INPUT.right]]));
} else {
  console.error("usage: record.ts add <replay.json> <name> | rerecord | scripted");
  process.exitCode = 1;
}
