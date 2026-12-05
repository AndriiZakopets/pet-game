// Where does hitching under jitter come from? Counts uneven ticks for the own
// player and for another player, per mode. Used by bench.mjs ("Smoothing") and
// runnable on its own: node bench/jitter-diag.mjs [jitterMs] [rttMs] [tickHz]
import { Room } from '../src/room.js';
import { BTN, C, SUB, TICK_HZ, createState, setTickRate } from '../src/sim.js';

const px = (v) => v * SUB;

/**
 * P2 walks back and forth, P1 stands still. "other" = P2 on P1's screen, "own" = P2 on its own screen.
 * An uneven tick: P2 really walks at a steady speed but is drawn moving < ½ or > 1½ steps.
 */
export function hitches({ mode, rttMs = 30, jitterMs = 30, lossPct = 0, transport = 'tcp', seconds = 30, room: roomOpts = {} }) {
  const hz = TICK_HZ;
  const room = new Room({
    players: [1, 2].map((id) => ({ id, rttMs, jitterMs, lossPct, transport, mode })),
    state: createState([1, 2], { 1: { x: px(650) }, 2: { x: px(60) } }),
    seed: 11,
    ...roomOpts,
  });
  const period = Math.round(1.6 * hz);
  const input = (id, t) => (id === 2 ? (t % period < period / 2 ? BTN.RIGHT : BTN.LEFT) : 0);
  const res = { other: { bad: 0, n: 0 }, own: { bad: 0, n: 0 } };
  let steady = 0;
  let lastTrue = null;
  const last = { other: null, own: null };
  const bufs = [];
  for (let t = 0; t < seconds * hz; t++) {
    room.tick(input);
    const tx = room.server.state.bodies.find((b) => b.id === 2).x;
    steady = lastTrue !== null && Math.abs(tx - lastTrue) === C.MOVE ? steady + 1 : 0;
    lastTrue = tx;
    for (const [k, viewer] of [['other', 1], ['own', 2]]) {
      const x = room.clients.get(viewer).view(room.now).find((b) => b.id === 2)?.x;
      if (t > 3 * hz && steady > hz / 3 && last[k] !== null && x !== undefined) {
        const step = Math.abs(x - last[k]);
        res[k].n++;
        if (step < C.MOVE / 2 || step > 1.5 * C.MOVE) res[k].bad++;
      }
      last[k] = x;
    }
    if (t > 3 * hz) {
      const c1 = room.clients.get(1);
      bufs.push(mode === 'delay' ? c1.bufferTicks * (1000 / hz) : c1.jitterBufferMs);
    }
  }
  const c1 = room.clients.get(1);
  const c2 = room.clients.get(2);
  const pct = (r) => (100 * r.bad) / Math.max(1, r.n);
  return {
    other: pct(res.other),
    own: pct(res.own),
    corrOwnMax: c2.stats.local.max,
    corrOtherMax: c1.stats.remote.max,
    corrPerSec: (c1.stats.remote.count + c2.stats.local.count) / 2 / seconds,
    effDelay: c2.effDelay,
    bufferMs: bufs.length ? bufs.reduce((a, b) => a + b, 0) / bufs.length : 0,
  };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const jitterMs = Number(process.argv[2] ?? 30);
  const rttMs = Number(process.argv[3] ?? 30);
  setTickRate(Number(process.argv[4] ?? 60));
  console.log(`jitter ${jitterMs} ms, rtt ${rttMs} ms, ${TICK_HZ} Hz`);
  const f = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v * 10) / 10]));
  for (const [name, opts] of [
    ['raw', { mode: 'raw' }],
    ['none interp3', { mode: 'none' }],
    ['none auto', { mode: 'none', room: { interpSnapshots: 'auto' } }],
    ['hybrid auto', { mode: 'hybrid', room: { interpSnapshots: 'auto' } }],
    ['delay buf 0', { mode: 'delay', room: { clientOpts: { smoothBuffer: 0 } } }],
    ['delay buf auto', { mode: 'delay' }],
  ]) {
    for (const [transport, lossPct] of [['tcp', 0], ['udp', 2]]) {
      console.log(name.padEnd(14), transport, `loss ${lossPct}%`, JSON.stringify(f(hitches({ ...opts, rttMs, jitterMs, transport, lossPct }))));
    }
  }
}
