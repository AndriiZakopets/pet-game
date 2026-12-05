// Tick rate × snapshot rate sweep at the measured Warsaw round trip (task-14 tuning).
// node bench/tune.mjs [rttMs]
import { hitches } from './jitter-diag.mjs';
import { setTickRate, TICK_MS } from '../src/sim.js';

const rttMs = Number(process.argv[2] ?? 39);
const nets = [
  ['clean (±2 ms)', { jitterMs: 2 }],
  ['jitter 0–30 ms', { jitterMs: 30 }],
  ['0–30 ms, 2% loss, UDP', { jitterMs: 30, lossPct: 2, transport: 'udp' }],
];
console.log(`| Tick | Snapshots | Network | D ticks | Own lag ≈ ms | Buffer ms | Uneven other / own | Corrections/s, max px |`);
console.log('|---|---|---|---|---|---|---|---|');
for (const [hz, every] of [[128, 2], [128, 1], [256, 4], [256, 2], [256, 1]]) {
  setTickRate(hz);
  for (const [name, n] of nets) {
    const h = hitches({ mode: 'delay', rttMs, seconds: 20, ...n, room: { snapshotEvery: every, clientOpts: {} } });
    const lag = (h.effDelay + 1) * TICK_MS + h.bufferMs;
    console.log(`| ${hz} | ${hz / every} Hz | ${name} | ${h.effDelay} | ${lag.toFixed(1)} | ${h.bufferMs.toFixed(1)} | ${h.other.toFixed(1)}% / ${h.own.toFixed(1)}% | ${h.corrPerSec.toFixed(1)}, ${h.corrOwnMax > h.corrOtherMax ? h.corrOwnMax.toFixed(1) : h.corrOtherMax.toFixed(1)} |`);
  }
}
