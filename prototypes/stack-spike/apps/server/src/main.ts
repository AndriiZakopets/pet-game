// Imperative shell spike: Node runs the shared TypeScript core directly (type stripping, no build step)
// and times a 256 Hz-equivalent workload: 25,600 ticks (100 s of game time) for 8 players.
import { hashState, replay } from "@spike/sim";

const started = performance.now();
const state = replay(42, 25_600, 8);
const ms = performance.now() - started;
console.log(
  JSON.stringify({
    runtime: `node ${process.version}`,
    tick: state.tick,
    hash: hashState(state),
    ms: Math.round(ms),
    usPerTick: Number(((ms * 1000) / 25_600).toFixed(2)),
  }),
);
