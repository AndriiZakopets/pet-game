// Writes golden replays into this directory (README.md here explains when and how):
//   node games/hurtom/core/replays/record.ts add <replay.json> <name>   a replay file from a game becomes a golden
//   node games/hurtom/core/replays/record.ts rerecord                   every golden here, for the current SIM_VERSION
//   node games/hurtom/core/replays/record.ts scripted                   the scripted goldens (seeded random and fixed input)
// then `pnpm format`. Each golden is `<name as a slug>.json`.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { INPUT, INPUT_MASK, MAX_SEATS, SIM_VERSION, TICK_HZ } from "../src/sim.ts";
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

/**
 * `hops` hops right: right and jump held for 158 ticks (past the apex, 77 ticks after the jump, so
 * releasing does not cut it), then right alone for 2 ticks, so the next press jumps on landing.
 */
const hop = (hops: number): (readonly [number, number])[] =>
  Array.from(
    { length: hops },
    () =>
      [
        [158, INPUT.right | INPUT.jump],
        [2, INPUT.right],
      ] as const,
  ).flat();

/** Every one of `seats` seats holding `script[i][1]` for `script[i][0]` ticks, in order. */
function holding(levelId: string, script: readonly (readonly [ticks: number, input: number])[], seats = 1): Replay {
  const inputs = script.flatMap(([ticks, input]) =>
    Array.from({ length: ticks }, () => Array.from({ length: seats }, () => input)),
  );
  return { simVersion: SIM_VERSION, levelId, seats, inputs };
}

/** Each seat `i` holding `scripts[i][k][1]` for `scripts[i][k][0]` ticks in order, then nothing until the longest script ends. */
function perSeat(levelId: string, scripts: readonly (readonly (readonly [ticks: number, input: number])[])[]): Replay {
  const flat = scripts.map((script) => script.flatMap(([ticks, input]) => Array.from({ length: ticks }, () => input)));
  const ticks = Math.max(...flat.map((inputs) => inputs.length));
  const inputs = Array.from({ length: ticks }, (_, t) => flat.map((seat) => seat[t] ?? 0));
  return { simVersion: SIM_VERSION, levelId, seats: scripts.length, inputs };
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
  // test-steps: seat 0 hops up the steps onto the top one, stops, walks off its far end and falls to the floor.
  write("a body falls", holding("test-steps", [...hop(4), [100, 0], [60, INPUT.right], [150, 0]]));
  // test-steps: seat 0 hops up the steps into the wall and slides down it, still pushing into it.
  write("a body slides along a wall", holding("test-steps", [...hop(5), [200, INPUT.right]]));
  // test-steps: all eight seats hop right together, so the shared camera follows them to the wall.
  write("eight seats hop right", holding("test-steps", [...hop(6), [100, 0]], MAX_SEATS));
  // test-room: seats 1, 2 and 3 in turn walk left against the growing tower and jump up its side onto
  // its top, building a tower of four on seat 0; seat 0 walks right carrying it, then the top rider
  // jumps off onto the platform.
  const { left, right, jump } = INPUT;
  write(
    "a tower of four",
    perSeat("test-room", [
      [
        [700, 0],
        [100, right],
        [200, 0],
      ],
      [
        [40, left],
        [150, jump | left],
      ],
      [
        [240, left],
        [150, jump | left],
      ],
      [
        [440, left],
        [150, jump | left],
        [260, 0],
        [50, jump | right],
        [100, 0],
      ],
    ]),
  );
  // test-room: two seats walk right into the exit zone and complete the level (#73); later ticks only count.
  write("two seats reach the exit", holding("test-room", [[900, right]], 2));
  // test-pit: seat 0 runs into the pit, falls out, waits and respawns on the spawn point at 248 px,
  // then runs, jumps the pit and completes the level at the exit (#73).
  write(
    "a body falls out and respawns",
    holding("test-pit", [
      [700, right],
      [100, 0],
      [70, right],
      [160, right | jump],
      [300, right],
    ]),
  );
  // demo (#263): the two-seat solution of design.md → Demo level, played as people would, with pauses
  // and no frame-exact timing (`src/levels/demo.test.ts` replays it with every press moved up to
  // 10 ticks). Seat 1 spawns ahead, so it carries: it jumps the pit and stops beside the shelf. Seat 0
  // follows, walks up against it, jumps, steers onto its head, then jumps from there onto the shelf
  // and button 1. Seat 1 walks under the shelf and through the gate onto button 2; seat 0 steps off
  // the shelf, walks through and hops over seat 1, which then follows it to the exit.
  write(
    "demo, two seats",
    perSeat("demo", [
      [
        [160, 0],
        [415, right],
        [170, right | jump],
        [62, 0],
        [69, right],
        [30, jump],
        [25, right | jump],
        [70, jump],
        [70, 0],
        [110, right | jump],
        [530, 0],
        [290, right],
        [160, right | jump],
        [723, right],
      ],
      [
        [30, 0],
        [372, right],
        [170, right | jump],
        [52, right],
        [634, 0],
        [391, right],
        [703, 0],
        [532, right],
      ],
    ]),
  );
  // demo (#263): the same with eight seats. Seat 7 carries and seat 6 climbs as above, while seats 0
  // to 5 walk up to the pit and wait. Once the gate is half open they jump the pit one after another,
  // walk through the gate and hop over seat 7 on button 2; when the last of them is past, seat 6
  // comes down and follows, then seat 7.
  write(
    "demo, eight seats",
    perSeat("demo", [
      [
        [315, 0],
        [215, right],
        [928, 0],
        [201, right],
        [170, right | jump],
        [439, right],
        [160, right | jump],
        [1163, right],
      ],
      [
        [292, 0],
        [207, right],
        [909, 0],
        [164, right],
        [170, right | jump],
        [438, right],
        [160, right | jump],
        [1251, right],
      ],
      [
        [269, 0],
        [198, right],
        [826, 0],
        [127, right],
        [170, right | jump],
        [439, right],
        [160, right | jump],
        [900, right],
        [502, 0],
      ],
      [
        [246, 0],
        [190, right],
        [812, 0],
        [90, right],
        [170, right | jump],
        [438, right],
        [160, right | jump],
        [900, right],
        [585, 0],
      ],
      [
        [223, 0],
        [181, right],
        [684, 0],
        [53, right],
        [170, right | jump],
        [439, right],
        [160, right | jump],
        [900, right],
        [781, 0],
      ],
      [
        [200, 0],
        [173, right],
        [665, 0],
        [15, right],
        [170, right | jump],
        [439, right],
        [160, right | jump],
        [900, right],
        [869, 0],
      ],
      [
        [140, 0],
        [141, right],
        [170, right | jump],
        [62, 0],
        [70, right],
        [30, jump],
        [25, right | jump],
        [70, jump],
        [70, 0],
        [110, right | jump],
        [1580, 0],
        [291, right],
        [160, right | jump],
        [672, right],
      ],
      [
        [40, 0],
        [99, right],
        [170, right | jump],
        [52, right],
        [604, 0],
        [616, right],
        [1478, 0],
        [532, right],
      ],
    ]),
  );
} else {
  console.error("usage: record.ts add <replay.json> <name> | rerecord | scripted");
  process.exitCode = 1;
}
