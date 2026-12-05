// Headless measurements for docs/research/001-netcode-architecture.md.
// Runs scripted scenarios through the same Room/Server/Client code as the browser demo.
// Usage: node bench/bench.mjs > bench/results.md

import { Room, makeBot } from '../src/room.js';
import { hitches } from './jitter-diag.mjs';
import { BTN, C, LEVEL, SUB, TICK_MS, TICK_HZ, createState, setTickRate } from '../src/sim.js';

const MODES = ['none', 'local', 'all', 'hybrid'];
// Tables before "Smoothing" describe the models without the client smoothing buffer.
const NO_BUFFER = { smoothBuffer: 0 };
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '–');
const pct = (arr, p) => {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN);
const px = (v) => v * SUB;

// ---------- scenarios: initial state + scripted inputs ----------
const stack = { 1: { x: px(300), y: LEVEL.floorY - 2 * C.PLAYER_H }, 2: { x: px(300) } };
const SCENARIOS = {
  ride: {
    title: 'ride — P1 stands on P2, P2 walks back and forth',
    state: () => createState([1, 2], stack),
    ticks: 1200,
    input: (id, t) => {
      if (id !== 2) return 0;
      const k = t % 100;
      return k < 40 ? BTN.RIGHT : k < 50 ? 0 : k < 90 ? BTN.LEFT : 0;
    },
    stack: true,
  },
  lift: {
    title: 'hop — P1 stands on P2 and jumps every second while P2 walks (P2 cannot jump with P1 on top)',
    state: () => createState([1, 2], stack),
    ticks: 1200,
    input: (id, t) => {
      const k = t % 100;
      if (id === 2) return k < 40 ? BTN.RIGHT : k < 50 ? 0 : k < 90 ? BTN.LEFT : 0;
      return t % 60 < 3 ? BTN.JUMP : 0;
    },
    stack: true,
  },
  push: {
    title: 'push — P1 and P2 push the crate together, 1 s on / 0.5 s off',
    state: () => createState([1, 2], { 1: { x: LEVEL.crate.x - C.PLAYER_W }, 2: { x: LEVEL.crate.x - 2 * C.PLAYER_W } }),
    ticks: 450,
    input: (id, t) => (t % 90 < 60 ? BTN.RIGHT : 0),
    stack: false,
  },
};

/**
 * Run a room, recording what viewers draw and what really happened.
 * "Phantom" = distance from a drawn body to the closest point of its real path
 * within ±0.5 s: how far it is drawn somewhere it never was (0 = only delayed).
 */
function run({ players, state = null, ticks, input, snapshotEvery = 1, interpSnapshots = 3, viewers = [1, 2], stackPair = false, warmup = 60 }) {
  const room = new Room({ clientOpts: NO_BUFFER, players, state, snapshotEvery, interpSnapshots, seed: 7 });
  const ids = players.map((p) => p.id);
  const truth = new Map(ids.map((id) => [id, []]));
  const drawn = new Map(viewers.map((v) => [v, new Map(ids.map((id) => [id, []]))]));
  const dev = new Map(viewers.map((v) => [v, []]));
  for (let t = 0; t < ticks; t++) {
    room.tick(input);
    if (t === warmup) for (const c of room.clients.values()) c.stats = { local: { count: 0, sum: 0, max: 0, last: 0 }, remote: { count: 0, sum: 0, max: 0, last: 0 } };
    const sb = new Map(room.server.state.bodies.map((b) => [b.id, b]));
    for (const id of ids) truth.get(id).push({ x: sb.get(id).x, y: sb.get(id).y });
    for (const v of viewers) {
      const view = new Map(room.clients.get(v).view(room.now).map((b) => [b.id, b]));
      for (const id of ids) drawn.get(v).get(id).push(view.get(id) ? { x: view.get(id).x, y: view.get(id).y } : null);
      if (stackPair && t >= warmup && sb.get(1).ground === 2 && view.get(1) && view.get(2)) {
        const dx = view.get(1).x - view.get(2).x - (sb.get(1).x - sb.get(2).x);
        const dy = view.get(1).y - view.get(2).y - (sb.get(1).y - sb.get(2).y);
        dev.get(v).push(Math.hypot(dx, dy) / SUB);
      }
    }
  }
  const W = Math.round(500 / TICK_MS); // ±0.5 s
  const phantom = new Map();
  for (const v of viewers) {
    const all = [];
    for (const id of ids) {
      const tr = truth.get(id);
      const dr = drawn.get(v).get(id);
      for (let t = warmup; t < ticks - W; t++) {
        const p = dr[t];
        if (!p) continue;
        let best = Infinity;
        for (let k = Math.max(0, t - W); k <= t + W; k++) best = Math.min(best, Math.hypot(p.x - tr[k].x, p.y - tr[k].y));
        all.push(best / SUB);
      }
    }
    phantom.set(v, all);
  }
  return { room, dev, phantom };
}

function inputLatency(mode, rttMs, extra = {}) {
  const room = new Room({ clientOpts: NO_BUFFER, players: [{ id: 1, rttMs, mode, ...extra.player }], seed: 3, ...extra.room });
  const pressAt = Math.round(1000 / TICK_MS);
  let x0 = null;
  for (let t = 0; t < pressAt + Math.round(2400 / TICK_MS); t++) {
    room.tick(() => (t >= pressAt ? BTN.RIGHT : 0));
    const me = room.clients.get(1).view(room.now).find((b) => b.id === 1);
    if (!me) continue;
    if (t === pressAt - 1) x0 = me.x;
    if (t >= pressAt && x0 !== null && me.x !== x0) return (t - pressAt + 1) * TICK_MS;
  }
  return NaN;
}

console.log('# Netcode prototype bench\n');
console.log(`Generated by \`node bench/bench.mjs\` (Node ${process.version}). Simulation 60 Hz unless stated. Unless stated: snapshots 60 Hz, interpolation delay 3 snapshots (50 ms), jitter ±5 ms, transport TCP (WebSocket), no loss.\n`);
console.log('Modes: **none** = no prediction; **local** = predict own player only, others interpolated; **all** = predict and draw the whole world; **hybrid** = predict the whole world, draw others interpolated, glue bodies in contact.\n');

console.log('## Input-to-screen latency of your own player (ms)\n');
const RTTS = [0, 50, 100, 150];
console.log(`| Mode | ${RTTS.map((r) => `RTT ${r}`).join(' | ')} |`);
console.log(`|---|${RTTS.map(() => '---').join('|')}|`);
for (const m of MODES) console.log(`| ${m} | ${RTTS.map((r) => f1(inputLatency(m, r))).join(' | ')} |`);
console.log();

console.log('## Interactions\n');
console.log('- **Stack dev** — how far the drawn rider is from where it really sits on the carrier, mean / max px (player = 24 px).');
console.log('- **Phantom** — how far a player is drawn from anywhere it really was within ±0.5 s, p99 / max px. Interpolation only delays (≈0); guessing draws positions that never happened.');
console.log('- **P1 own corr** — largest prediction correction of P1 itself, px (before smoothing; hidden when glued).\n');
for (const sc of Object.values(SCENARIOS)) {
  console.log(`### ${sc.title}\n`);
  const head = sc.stack
    ? '| Mode | Snap Hz | RTT | Stack dev P1 view | Stack dev P2 view | Phantom P1 view | Phantom P2 view | P1 own corr |'
    : '| Mode | Snap Hz | RTT | Phantom P1 view | Phantom P2 view | P1 own corr |';
  console.log(head);
  console.log(head.replace(/[^|]+/g, '---'));
  const rows = [];
  for (const m of MODES) for (const r of [50, 100, 150]) rows.push([m, 1, r]);
  rows.push(['hybrid', 3, 100], ['all', 3, 100]);
  for (const [m, every, r] of rows) {
    const x = run({
      players: [1, 2].map((id) => ({ id, rttMs: r, jitterMs: 5, mode: m })),
      state: sc.state(),
      ticks: sc.ticks,
      input: sc.input,
      snapshotEvery: every,
      interpSnapshots: every === 1 ? 3 : 2,
      stackPair: sc.stack,
    });
    const ph = (v) => `${f1(pct(x.phantom.get(v), 0.99))} / ${f1(Math.max(...x.phantom.get(v)))}`;
    const dv = (v) => `${f1(mean(x.dev.get(v)))} / ${f1(Math.max(...x.dev.get(v)))}`;
    const own = f1(x.room.clients.get(1).stats.local.max);
    const hz = 60 / every;
    console.log(sc.stack ? `| ${m} | ${hz} | ${r} | ${dv(1)} | ${dv(2)} | ${ph(1)} | ${ph(2)} | ${own} |` : `| ${m} | ${hz} | ${r} | ${ph(1)} | ${ph(2)} | ${own} |`);
  }
  console.log();
}

// ---------- input delay instead of interpolation ----------
console.log('## Input delay instead of interpolation (owner question)\n');
console.log("**delay D** = own input scheduled D ticks ahead (1 tick = 16.7 ms), server relays scheduled inputs with each snapshot, every client simulates and draws the whole world at the present tick. inputs that are still unknown are predicted (repeat last). *min* = just enough for your own input to reach the server in time; *auto* = enough for other players' inputs to reach you too (≈ RTT), optionally capped. **none, no interp** = draw the newest server state as it arrives. **hybrid** shown for reference. Own input → screen includes one display tick. Lift stack dev for none/hybrid reflects drawing an earlier moment, not a visual error.\n");
console.log('| Variant | RTT | Effective D | Own input → screen ms | Others drawn behind real time | Ride: stack dev P2 view max | Ride: phantom P1 view p99 / max | Lift: stack dev max (P1 / P2 view) | Push: phantom max | P1 own corr max | Others corr max (P1 view) |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
{
  const variants = [
    { name: 'hybrid', mode: 'hybrid' },
    { name: 'none, no interp', mode: 'none', interp: 0 },
    { name: 'delay min (own input just in time)', mode: 'delay', d: 0 },
    { name: 'delay min + 1', mode: 'delay', d: 'min+1' },
    { name: 'delay auto, cap 100 ms', mode: 'delay', d: 'auto' },
    { name: 'delay auto, no cap (others always in time)', mode: 'delay', d: 'auto', cap: Infinity },
  ];
  for (const r of [50, 100, 150]) {
    for (const v of variants) {
      const players = (ids) => ids.map((id) => ({ id, rttMs: r, jitterMs: 5, mode: v.mode, inputDelay: v.d, delayCapMs: v.cap }));
      const interpSnapshots = v.interp ?? 3;
      const ride = run({ players: players([1, 2]), state: SCENARIOS.ride.state(), ticks: SCENARIOS.ride.ticks, input: SCENARIOS.ride.input, interpSnapshots, stackPair: true });
      const lift = run({ players: players([1, 2]), state: SCENARIOS.lift.state(), ticks: SCENARIOS.lift.ticks, input: SCENARIOS.lift.input, interpSnapshots, stackPair: true });
      const push = run({ players: players([1, 2]), state: SCENARIOS.push.state(), ticks: SCENARIOS.push.ticks, input: SCENARIOS.push.input, interpSnapshots });
      const c1 = ride.room.clients.get(1);
      const lat = inputLatency(v.mode, r, { player: { jitterMs: 5, inputDelay: v.d, delayCapMs: v.cap }, room: { interpSnapshots } });
      const behind = v.mode === 'delay' ? '0' : v.mode === 'none' ? `≈${Math.round(r / 2)}` : `≈${Math.round(r / 2 + interpSnapshots * TICK_MS)}`;
      const maxOf = (a) => (a.length ? Math.max(...a) : NaN);
      const own = Math.max(c1.stats.local.max, lift.room.clients.get(1).stats.local.max, push.room.clients.get(1).stats.local.max);
      const others = Math.max(c1.stats.remote.max, lift.room.clients.get(1).stats.remote.max, push.room.clients.get(1).stats.remote.max);
      console.log(
        `| ${v.name} | ${r} | ${v.mode === 'delay' ? c1.effDelay : '–'} | ${f1(lat)} | ${behind} ms | ${f1(maxOf(ride.dev.get(2)))} | ${f1(pct(ride.phantom.get(1), 0.99))} / ${f1(maxOf(ride.phantom.get(1)))} | ${f1(maxOf(lift.dev.get(1)))} / ${f1(maxOf(lift.dev.get(2)))} | ${f1(maxOf(push.phantom.get(1)))} | ${f1(own)} | ${v.mode === 'delay' ? f1(others) : '–'} |`,
      );
    }
  }
  console.log();
}

// ---------- tick rate and server distance ----------
console.log('## Tick rate and server distance (owner questions)\n');
console.log(
  'Physics is defined per second, so the game plays the same at every tick rate. Snapshots are sent every tick unless stated. Jitter ±5 ms (±1 ms at 5 ms ping). ' +
    'RTT 5 ms ≈ server in the same city, 30 ms ≈ Kyiv → Warsaw, 50 ms ≈ Kyiv → Frankfurt or a busy route. ' +
    '**Own input → picture** = from a key press (just after a tick) until the client has a new picture, as in the tables above. ' +
    'A real screen adds its own refresh wait on top, the same at every tick rate: ≈ 8 ms on average at 60 Hz, ≈ 3.5 ms at 144 Hz. ' +
    '**Server state only** = mode "raw": draw the newest server state as it arrives (no prediction, no interpolation, no added delay). ' +
    '**Input delay auto** is capped at 100 ms. Corrections and phantom come from the ride scenario (P1 stands on a walking P2).\n',
);
console.log('| Tick rate | RTT | Server state only: own input → picture / others behind, ms | Input delay auto: D (ticks) / own input → picture, ms | Input delay auto: corrections max own / others, px | Hybrid: own input → picture / others behind, ms |');
console.log('|---|---|---|---|---|---|');
{
  const at60 = (fn) => (id, t) => fn(id, Math.floor((t * 60) / TICK_HZ)); // scenarios are scripted in 60 Hz ticks
  for (const hz of [60, 64, 128, 256]) {
    setTickRate(hz);
    for (const r of [5, 30, 50]) {
      const jitterMs = r <= 10 ? 1 : 5;
      const lat = (mode) => inputLatency(mode, r, { player: { jitterMs } });
      const ride = run({
        players: [1, 2].map((id) => ({ id, rttMs: r, jitterMs, mode: 'delay' })),
        state: SCENARIOS.ride.state(),
        ticks: Math.round((SCENARIOS.ride.ticks * hz) / 60),
        input: at60(SCENARIOS.ride.input),
        stackPair: true,
        warmup: hz,
      });
      const c1 = ride.room.clients.get(1);
      console.log(
        `| ${hz} Hz | ${r} | ${f1(lat('raw'))} / ≈${Math.round(r / 2)} | ${c1.effDelay} / ${f1(lat('delay'))} | ${f1(c1.stats.local.max)} / ${f1(c1.stats.remote.max)} | ${f1(lat('hybrid'))} / ≈${Math.round(r / 2 + 3 * TICK_MS)} |`,
      );
    }
  }
  setTickRate(60);
  console.log();

  console.log('### Cost of a higher tick rate — 8 bot players, mode input delay, TCP delta, RTT 30 ms, 20 s\n');
  console.log('Inputs are sent once per tick, as in the rest of the prototype. A real client would batch them once per display frame, so upload at 128–256 Hz would stay near the 60 Hz figure.\n');
  console.log('| Tick rate | Snapshots | Down per client | Up per client | Room egress | Room egress per hour | Server CPU per room | Client CPU (re-simulating 8 players) | Own input → picture, input delay auto / server state only |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const [hz, every] of [[60, 1], [64, 1], [128, 1], [128, 2], [256, 1], [256, 4]]) {
    setTickRate(hz);
    const ids = [1, 2, 3, 4, 5, 6, 7, 8];
    const bots = Object.fromEntries(ids.map((id) => [id, makeBot(id * 31)]));
    const room = new Room({ clientOpts: NO_BUFFER, players: ids.map((id) => ({ id, rttMs: 30, jitterMs: 5, mode: 'delay' })), snapshotEvery: every, seed: 5 });
    const secs = 20;
    const ticks = secs * hz;
    const clientTimes = [];
    const serverTimes = [];
    for (let t = 0; t < ticks; t++) {
      room.now += TICK_MS;
      const t0 = performance.now();
      for (const [id, c] of room.clients) c.update(room.now, bots[id](t));
      const t1 = performance.now();
      room.server.update(room.now);
      clientTimes.push((t1 - t0) / ids.length);
      serverTimes.push(performance.now() - t1);
    }
    const c = room.clients.get(1);
    const egress = (c.down.bytes * ids.length) / secs;
    const cpu = (msPerTick) => `${((mean(msPerTick) * hz) / 10).toFixed(2)}%`; // ms per tick × ticks/s → % of one core
    console.log(
      `| ${hz} Hz | ${hz / every} Hz | ${(c.down.bytes / secs / 1000).toFixed(1)} kB/s | ${(c.up.bytes / secs / 1000).toFixed(1)} kB/s | ${(egress / 1000).toFixed(0)} kB/s | ${((egress * 3600) / 1e6).toFixed(0)} MB | ${cpu(serverTimes)} | ${cpu(clientTimes)} | ${f1(inputLatency('delay', 30, { player: { jitterMs: 5 }, room: { snapshotEvery: every } }))} / ${f1(inputLatency('raw', 30, { player: { jitterMs: 5 }, room: { snapshotEvery: every } }))} ms |`,
    );
  }
  setTickRate(60);
  console.log();

  console.log('### Smoothness under jitter — 60 Hz, RTT 30 ms, P2 walks back and forth, seen on P1\'s screen, 30 s\n');
  console.log('**Uneven ticks** = ticks where P2 really walks at a steady speed but is drawn moving by 0 or by two or more steps (a visible hitch). Jitter is the random variation in one-way delay.\n');
  console.log('| Jitter | Server state only | Input delay auto | Hybrid (50 ms interpolation) |');
  console.log('|---|---|---|---|');
  for (const jitterMs of [0, 5, 10, 20]) {
    const uneven = (mode) => {
      const room = new Room({ clientOpts: NO_BUFFER, 
        players: [1, 2].map((id) => ({ id, rttMs: 30, jitterMs, mode })),
        state: createState([1, 2], { 1: { x: px(650) }, 2: { x: px(60) } }),
        seed: 11,
      });
      const input = (id, t) => (id === 2 ? (t % 96 < 48 ? BTN.RIGHT : BTN.LEFT) : 0);
      let steady = 0;
      let lastTrue = null;
      let lastDrawn = null;
      let bad = 0;
      let n = 0;
      for (let t = 0; t < 1800; t++) {
        room.tick(input);
        const tx = room.server.state.bodies.find((b) => b.id === 2).x;
        const dx = room.clients.get(1).view(room.now).find((b) => b.id === 2)?.x;
        steady = lastTrue !== null && Math.abs(tx - lastTrue) === C.MOVE ? steady + 1 : 0;
        if (t > 60 && steady > 20 && lastDrawn !== null && dx !== undefined) {
          const step = Math.abs(dx - lastDrawn);
          n++;
          if (step < C.MOVE / 2 || step > 1.5 * C.MOVE) bad++;
        }
        lastTrue = tx;
        lastDrawn = dx;
      }
      return `${((100 * bad) / n).toFixed(1)}%`;
    };
    console.log(`| ±${jitterMs} ms | ${uneven('raw')} | ${uneven('delay')} | ${uneven('hybrid')} |`);
  }
  console.log();
}

// ---------- client-only smoothing ----------
console.log('## Smoothing (owner question: smooth jitter and loss on the client, at the cost of a few ticks)\n');
console.log(
  '128 Hz ticks, 64 Hz snapshots, RTT 30 ms, 30 s. Jitter = random extra one-way delay of 0…N ms per packet. ' +
    '**Uneven ticks** as above, for another player / for your own player (own player measured on its own screen); "server state only" can move only when a snapshot arrives, so with snapshots every second tick it always moves in two-tick steps. ' +
    '**Buffer** = how far behind the picture is drawn on average because of smoothing: for input delay the adaptive smoothing buffer (only grows when other players\' inputs arrive late), for "server state, smoothed" the adaptive jitter buffer. ' +
    '**Own input → picture** includes that buffer. Interpolation between ticks in the browser is not modelled here (it removes frame/tick judder and adds at most one tick).\n',
);
console.log('| Variant | Network | Uneven ticks other / own | Corrections per s / max px | Buffer ms | Own input → picture ms |');
console.log('|---|---|---|---|---|---|');
{
  setTickRate(128);
  const variants = [
    ['Server state only (no smoothing)', { mode: 'raw', room: { snapshotEvery: 2, clientOpts: {} } }],
    ['Server state, smoothed (adaptive jitter buffer)', { mode: 'none', room: { interpSnapshots: 'auto', snapshotEvery: 2, clientOpts: {} } }],
    ['Input delay, no buffer', { mode: 'delay', room: { snapshotEvery: 2, clientOpts: { smoothBuffer: 0 } } }],
    ['Input delay + adaptive smoothing buffer', { mode: 'delay', room: { snapshotEvery: 2, clientOpts: {} } }],
  ];
  const nets = [
    ['jitter 0–10 ms', { jitterMs: 10 }],
    ['jitter 0–30 ms', { jitterMs: 30 }],
    ['jitter 0–30 ms, 2% loss, UDP', { jitterMs: 30, lossPct: 2, transport: 'udp' }],
    ['jitter 0–30 ms, 2% loss, TCP', { jitterMs: 30, lossPct: 2, transport: 'tcp' }],
  ];
  for (const [vname, v] of variants) {
    for (const [nname, n] of nets) {
      const h = hitches({ ...v, rttMs: 30, ...n });
      // Own latency with the buffer the client settles on under this network.
      const lat = inputLatency(v.mode, 30, {
        player: { jitterMs: n.jitterMs, lossPct: n.lossPct ?? 0, transport: n.transport ?? 'tcp' },
        room: { ...v.room, clientOpts: { smoothBuffer: 0 } }, // the buffer is added below as measured
      });
      const corr = v.mode === 'delay' ? `${f1(h.corrPerSec)} / ${f1(Math.max(h.corrOwnMax, h.corrOtherMax))}` : '–';
      console.log(`| ${vname} | ${nname} | ${f1(h.other)}% / ${f1(h.own)}% | ${corr} | ${Math.round(h.bufferMs)} | ${f1(lat + (v.mode === 'delay' ? h.bufferMs : 0))} |`);
    }
  }
  setTickRate(60);
  console.log();
}

// ---------- transport under packet loss ----------
console.log('## Transport under packet loss — 8 bot players, RTT 50 ms, 60 s\n');
console.log('TCP = WebSocket (lost packet retransmitted ≈ RTT + 3 send intervals later; everything behind it waits). UDP = WebRTC DataChannel unordered/unreliable or WebTransport datagrams (lost packet dropped; each input message repeats the last 8 inputs; snapshots sent full).\n');
console.log('| Mode | Transport | Loss | Input delay to server p50 / p99 / max ms | Snapshot gap p99 / max ms | P1 own corr/s / max px | Phantom P1 view p99 / max px | Down / up per client kB/s |');
console.log('|---|---|---|---|---|---|---|---|');
const IDS = [1, 2, 3, 4, 5, 6, 7, 8];
for (const mode of ['hybrid', 'delay']) for (const transport of ['tcp', 'udp']) {
  for (const lossPct of [0, 1, 2, 5]) {
    const bots = Object.fromEntries(IDS.map((id) => [id, makeBot(id * 31)]));
    const ticks = 3600;
    const x = run({
      players: IDS.map((id) => ({ id, rttMs: 50, jitterMs: 5, lossPct, transport, mode })),
      ticks,
      input: (id, t) => bots[id](t),
      viewers: [1],
    });
    const seat = x.room.server.clients.get(1);
    const c = x.room.clients.get(1);
    const secs = ticks / 60;
    const d = seat.inputDelays;
    console.log(
      `| ${mode} | ${transport.toUpperCase()} | ${lossPct}% | ${f1(pct(d, 0.5))} / ${f1(pct(d, 0.99))} / ${f1(Math.max(...d))} | ${f1(pct(c.gaps, 0.99))} / ${f1(Math.max(...c.gaps))} | ${f1(c.stats.local.count / secs)} / ${f1(c.stats.local.max)} | ${f1(pct(x.phantom.get(1), 0.99))} / ${f1(Math.max(...x.phantom.get(1)))} | ${(c.down.bytes / secs / 1000).toFixed(1)} / ${(c.up.bytes / secs / 1000).toFixed(1)} |`,
    );
  }
}
console.log();

// ---------- bandwidth and CPU ----------
console.log('## Bandwidth and CPU — 8 bot players, mode hybrid, RTT 100 ms, 60 s\n');
console.log('Per client, including estimated per-message header overhead (TCP/TLS/WebSocket ≈ 76–80 B, UDP/DTLS or QUIC ≈ 75 B).\n');
console.log('| Snapshots | Transport | Down JSON (reference) | Down actual | Up actual | Room egress | Server tick mean / p99 µs | Client update mean / max µs |');
console.log('|---|---|---|---|---|---|---|---|');
for (const [every, transport] of [[1, 'tcp'], [2, 'tcp'], [3, 'tcp'], [1, 'udp']]) {
  const bots = Object.fromEntries(IDS.map((id) => [id, makeBot(id * 31)]));
  const room = new Room({ clientOpts: NO_BUFFER, players: IDS.map((id) => ({ id, rttMs: 100, jitterMs: 5, transport, mode: 'hybrid' })), snapshotEvery: every, interpSnapshots: every === 1 ? 3 : 2, seed: 5 });
  const ticks = 3600;
  const clientTimes = [];
  for (let t = 0; t < ticks; t++) {
    room.now += TICK_MS;
    const t0 = performance.now();
    for (const [id, c] of room.clients) c.update(room.now, bots[id](t));
    clientTimes.push(((performance.now() - t0) / IDS.length) * 1000);
    room.server.update(room.now);
  }
  const secs = ticks / 60;
  const seat = room.server.clients.get(1);
  const c = room.clients.get(1);
  const overhead = c.down.bytes - (transport === 'udp' ? seat.bytes.full : seat.bytes.delta);
  const json = (seat.bytes.json + overhead) / secs;
  const tick = room.server.tickTimes.map((ms) => ms * 1000);
  console.log(
    `| ${60 / every} Hz | ${transport.toUpperCase()}${transport === 'tcp' ? ' (delta)' : ' (full)'} | ${(json / 1000).toFixed(1)} kB/s | ${(c.down.bytes / secs / 1000).toFixed(1)} kB/s | ${(c.up.bytes / secs / 1000).toFixed(1)} kB/s | ${((c.down.bytes * 8) / secs / 1000).toFixed(0)} kB/s | ${mean(tick).toFixed(0)} / ${pct(tick, 0.99).toFixed(0)} | ${mean(clientTimes).toFixed(0)} / ${Math.max(...clientTimes).toFixed(0)} |`,
  );
}
console.log();

// ---------- reconnect and moving a room ----------
console.log('## Reconnect and room migration — mode hybrid, RTT 100 ms, push scenario\n');
{
  const sc = SCENARIOS.push;
  const mk = () => new Room({ clientOpts: NO_BUFFER, players: [1, 2].map((id) => ({ id, rttMs: 100, jitterMs: 5, mode: 'hybrid' })), state: sc.state(), seed: 9 });
  const room = mk();
  for (let t = 0; t < 120; t++) room.tick(sc.input);
  const before = room.clients.get(1).stats.local.max;
  const size = room.migrate(300);
  const tickBefore = room.server.state.tick;
  for (let t = 120; t < 400; t++) room.tick(sc.input);
  console.log(`- Room snapshot for migration: ${size} bytes (2 players + crate; 8 players ≈ ${5 + 8 * 20 + 15} bytes).`);
  console.log(`- Server tick continued from ${tickBefore} to ${room.server.state.tick} after a 300 ms handover; P1 max correction before ${f1(before)} px, after ${f1(room.clients.get(1).stats.local.max)} px.`);

  const room2 = mk();
  for (let t = 0; t < 120; t++) room2.tick(sc.input);
  room2.drop(1, 2000);
  for (let t = 120; t < 400; t++) room2.tick(sc.input);
  console.log(`- P1 dropped for 2 s while pushing, then reconnected: the seat resumed (input ack ${room2.server.clients.get(1).ack}). The server repeated P1's last input for 6 ticks, then idled the seat; the client froze its prediction after 250 ms without snapshots. Largest P1 correction: ${f1(room2.clients.get(1).stats.local.max)} px.`);
}
