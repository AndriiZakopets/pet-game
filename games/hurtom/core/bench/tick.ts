// The 8-player tick benchmark (#67: one tick within the server tick budget, ≤ 0.2 ms).
//   node games/hurtom/core/bench/tick.ts
// Plays seeded random input for eight seats on test-steps and on test-room from a tower of eight,
// and prints the mean time of one `step` after a warm-up. Record the result in the task's Notes.
import { INPUT_MASK, MAX_SEATS, type HurtomState, initState, step } from "../src/sim.ts";
import { levelById } from "../src/levels/index.ts";
import { restingSeat } from "../src/movement.ts";
import { fx } from "../src/fixed.ts";

/** mulberry32, as in replays/record.ts. */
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

function bench(name: string, levelId: string, start: HurtomState, ticks: number): void {
  const level = levelById(levelId);
  if (level === undefined) throw new Error(`no level ${levelId}`);
  const next = random(67);
  const held = Array.from({ length: MAX_SEATS }, () => 0);
  const inputs = Array.from({ length: ticks }, () => {
    for (let seat = 0; seat < MAX_SEATS; seat++) if (next() < 0.02) held[seat] = Math.floor(next() * (INPUT_MASK + 1));
    return [...held];
  });
  const play = (): HurtomState => inputs.reduce((state, input) => step(level, state, input), start);
  play(); // warm-up
  const begin = performance.now();
  const rounds = 5;
  for (let i = 0; i < rounds; i++) play();
  const perTick = (performance.now() - begin) / (rounds * ticks);
  console.log(`${name}: ${(perTick * 1000).toFixed(1)} µs per 8-player tick (${rounds} × ${ticks} ticks)`);
}

const steps = levelById("test-steps");
if (steps === undefined) throw new Error("no test-steps");
bench("8 seats, random input, test-steps", "test-steps", initState(steps, MAX_SEATS), 25_600);
bench(
  "a tower of 8, random input, test-room",
  "test-room",
  {
    tick: 0,
    levelId: "test-room",
    camera: { x: fx(0) },
    startTick: 0,
    doneTick: 0,
    seats: Array.from({ length: MAX_SEATS }, (_, i) => restingSeat(fx(440), fx(248 - 24 * i))),
    objects: [],
  },
  25_600,
);
