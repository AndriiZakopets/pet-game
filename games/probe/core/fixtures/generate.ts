// Writes the golden replays `replay-<n>.json` (ADR-0011 level 3). Run it only when the simulation's
// rules change on purpose, together with a new `SIM_VERSION`:
//   node games/probe/core/fixtures/generate.ts && pnpm format
// The scripts are random button presses from a fixed seed, so the files are reproducible.
import { writeFileSync } from "node:fs";
import { SIM_VERSION, TICK_HZ } from "../src/squares.ts";
import { type GoldenReplay, type ReplayEvent, type ReplayScript, playReplay } from "../src/replay.ts";

/** mulberry32: a tiny seeded generator, plenty for test scripts. */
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

function script(name: string, seed: number, seconds: number, seats: number): ReplayScript {
  const next = random(seed);
  const ticks = seconds * TICK_HZ;
  const events: ReplayEvent[] = [];
  for (let seat = 0; seat < seats; seat++) events.push([1 + seat * 64, "join", seat]);
  for (let tick = 1; tick <= ticks; tick++) {
    for (let seat = 0; seat < seats; seat++) {
      // About four button changes per second per seat.
      if (next() < 4 / TICK_HZ) events.push([tick, "buttons", seat, Math.floor(next() * 8)]);
    }
    // Now and then a seat leaves and comes back, as in a real room.
    if (tick === Math.floor(ticks / 2)) events.push([tick, "leave", seats - 1]);
    if (tick === Math.floor(ticks / 2) + TICK_HZ) events.push([tick, "join", seats - 1]);
  }
  events.sort((a, b) => a[0] - b[0]);
  return { name, simVersion: SIM_VERSION, ticks, events };
}

const scripts = [script("two squares, 20 s", 139, 20, 2), script("eight squares, 30 s", 2026, 30, 8)];
scripts.forEach((s, i) => {
  const golden: GoldenReplay = { ...s, expected: playReplay(s) };
  const url = new URL(`replay-${i + 1}.json`, import.meta.url);
  writeFileSync(url, `${JSON.stringify(golden)}\n`);
  console.log(`${url.pathname}: ${s.events.length} events, hash ${golden.expected.hash}`);
});
