import { Room, makeBot } from '../src/room.js';
import { BTN, C, LEVEL, SUB, TICK_MS, TICK_HZ, KIND, playersOnGoal, setTickRate } from '../src/sim.js';
import { createState } from '../src/sim.js';
import { draw } from './draw.js';

const $ = (id) => document.getElementById(id);
const RTTS = [0, 5, 20, 30, 50, 100, 150, 200, 300];
const JITTERS = [0, 5, 10, 30];
const LOSSES = [0, 1, 2, 5, 10];
const MODES = [
  ['delay', 'input delay: everyone in the present, no interpolation'],
  ['none', 'server state, smoothed (adaptive jitter buffer)'],
  ['raw', 'server state only, no smoothing'],
  ['hybrid', 'hybrid: others as they were, contacts glued'],
  ['all', 'whole world (others guessed)'],
  ['local', 'own player only'],
];
const BUFFERS = [
  ['auto', 'auto (only when data is late)'],
  ['0', 'off'],
  ['1', '1 tick'],
  ['2', '2 ticks'],
  ['3', '3 ticks'],
  ['4', '4 ticks'],
];
const TRANSPORTS = [
  ['tcp', 'WebSocket (TCP)'],
  ['udp', 'UDP-like (WebRTC / WebTransport)'],
];
const opts = (list, selected) => list.map(([v, t]) => `<option value="${v}" ${v === selected ? 'selected' : ''}>${t}</option>`).join('');
for (const p of ['p1', 'p2']) {
  $(`${p}-rtt`).innerHTML = opts(RTTS.map((r) => [r, `${r} ms`]), 30);
  $(`${p}-jit`).innerHTML = opts(JITTERS.map((j) => [j, `±${j} ms`]), 5);
  $(`${p}-loss`).innerHTML = opts(LOSSES.map((l) => [l, `${l}%`]), 0);
  $(`${p}-tr`).innerHTML = opts(TRANSPORTS, 'tcp');
  $(`${p}-mode`).innerHTML = opts(MODES, 'delay');
  $(`${p}-buf`).innerHTML = opts(BUFFERS, 'auto');
  $(`${p}-delay`).innerHTML = opts(
    [
      ['auto', 'auto (≈ ping, max 100 ms)'],
      ['min+1', 'min + 1 tick'],
      ['0', 'min (own input just in time)'],
      ...[33, 50, 67, 83, 100, 133, 167].map((ms) => [`ms:${ms}`, `${ms} ms`]),
    ],
    'auto',
  );
}

const keys = new Set();
const KEYMAP = {
  1: { KeyA: BTN.LEFT, KeyD: BTN.RIGHT, KeyW: BTN.JUMP },
  2: { ArrowLeft: BTN.LEFT, ArrowRight: BTN.RIGHT, ArrowUp: BTN.JUMP },
};
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT') return;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

let room;
let bots;
let botIds = [];

function relabelSnapshots() {
  for (const o of $('snap').options) o.textContent = `${Math.round(TICK_HZ / Number(o.value))} Hz`;
}

function build(stateOverride = null) {
  setTickRate(Number($('tickrate').value));
  relabelSnapshots();
  const nBots = Number($('bots').value);
  botIds = Array.from({ length: nBots }, (_, i) => i + 3);
  const human = (n) => ({
    id: n,
    rttMs: Number($(`p${n}-rtt`).value),
    jitterMs: Number($(`p${n}-jit`).value),
    lossPct: Number($(`p${n}-loss`).value),
    transport: $(`p${n}-tr`).value,
    mode: $(`p${n}-mode`).value,
    inputDelay: delayValue(n),
    client: { smoothBuffer: bufValue(n) },
  });
  const players = [human(1), human(2), ...botIds.map((id) => ({ id, rttMs: 50, jitterMs: 5, mode: 'hybrid' }))];
  room = new Room({
    players,
    snapshotEvery: Number($('snap').value),
    interpSnapshots: $('interp').value === 'auto' ? 'auto' : Number($('interp').value),
    smoothing: $('smooth').checked,
    seed: Math.floor(Math.random() * 1e9),
    state: stateOverride,
  });
  bots = Object.fromEntries(botIds.map((id) => [id, makeBot(id * 977 + Math.floor(Math.random() * 1000))]));
}

function inputs(id, tick) {
  if (bots[id]) return bots[id](tick);
  let bits = 0;
  for (const [code, b] of Object.entries(KEYMAP[id] ?? {})) if (keys.has(code)) bits |= b;
  return bits;
}

function bufValue(n) {
  const v = $(`p${n}-buf`).value;
  return v === 'auto' ? v : Number(v);
}

function delayValue(n) {
  const v = $(`p${n}-delay`).value;
  if (v.startsWith('ms:')) return Math.max(1, Math.round(Number(v.slice(3)) / TICK_MS)); // fixed delay in ticks
  return v === 'auto' || v === 'min+1' ? v : Number(v);
}

// Live settings (no restart).
for (const n of [1, 2]) {
  $(`p${n}-rtt`).onchange = (e) => (room.net.get(n).rttMs = Number(e.target.value));
  $(`p${n}-jit`).onchange = (e) => (room.net.get(n).jitterMs = Number(e.target.value));
  $(`p${n}-loss`).onchange = (e) => (room.net.get(n).lossPct = Number(e.target.value));
  $(`p${n}-tr`).onchange = (e) => (room.net.get(n).transport = e.target.value);
  $(`p${n}-delay`).onchange = () => (room.clients.get(n).inputDelay = delayValue(n));
  $(`p${n}-buf`).onchange = () => (room.clients.get(n).cfg.smoothBuffer = bufValue(n));
  $(`p${n}-mode`).onchange = (e) => {
    const c = room.clients.get(n);
    c.mode = e.target.value;
    c.predicted = null;
    c.offsets.clear();
    c.rideLock = null;
    c.riderLocks.clear();
  };
}
for (const id of ['tickrate', 'snap', 'interp', 'bots', 'smooth']) $(id).onchange = () => {
  build();
  prev = cur = null;
};
$('restart').onclick = () => build();
$('stack').onclick = () => {
  const ids = [1, 2, ...botIds];
  build(createState(ids, { 1: { x: 300 * SUB, y: LEVEL.floorY - 2 * C.PLAYER_H }, 2: { x: 300 * SUB } }));
  log('P1 now stands on P2. Walk or jump with P2 and watch P1 on both screens.');
};
$('migrate').onclick = () => {
  const bytes = room.migrate(300);
  log(`Room moved to a new server instance: ${bytes}-byte snapshot, 300 ms handover. Game state continued from the same tick.`);
};
$('drop').onclick = () => {
  room.drop(2, 2000);
  log('P2 lost its connection for 2 s, then reconnects and resumes its seat.');
};

let logTimer;
function log(msg) {
  $('log').textContent = msg;
  clearTimeout(logTimer);
  logTimer = setTimeout(() => ($('log').textContent = ''), 6000);
}

const kb = (bytes, secs) => (secs > 0 ? (bytes / secs / 1000).toFixed(1) : '0.0');

const p = (arr, q) => {
  if (!arr.length) return 0;
  const s = arr.slice(-600).sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
};

function stats() {
  const srv = room.server;
  const tt = srv.tickTimes.length ? srv.tickTimes.reduce((a, b) => a + b, 0) / srv.tickTimes.length : 0;
  $('srv-h').textContent = `tick ${srv.state.tick}`;
  $('s0').textContent =
    `players ${room.clients.size}, on goal ${playersOnGoal(srv.state)}/${room.clients.size} · ` +
    `${TICK_HZ} Hz · sim tick ${(tt * 1000).toFixed(0)} µs (budget ${Math.round(TICK_MS * 1000)} µs)`;
  for (const n of [1, 2]) {
    const c = room.clients.get(n);
    const seat = srv.clients.get(n);
    const cfg = room.net.get(n);
    c.since ??= { at: room.now, down: c.down.bytes, up: c.up.bytes };
    if (c.since.link !== c.down) c.since = { at: room.now, down: c.down.bytes, up: c.up.bytes, link: c.down };
    const secs = (room.now - c.since.at) / 1000;
    const own = c.stats.local;
    const rem = c.stats.remote;
    $(`s${n}`).textContent =
      `${cfg.transport === 'udp' ? 'UDP-like' : 'WebSocket'} · ping ${cfg.rttMs} ms ±${cfg.jitterMs} · loss ${cfg.lossPct}% · ${c.mode}` +
      (c.mode === 'delay' ? ` · input delay ${c.effDelay} ticks = ${Math.round(c.effDelay * TICK_MS)} ms · smoothing buffer ${c.bufferTicks.toFixed(1)} ticks = ${Math.round(c.bufferTicks * TICK_MS)} ms` : '') +
      (c.interpSnapshots === 'auto' && ['none', 'local', 'hybrid'].includes(c.mode) ? ` · jitter buffer ${Math.round(c.jitterBufferMs)} ms` : '') +
      (c.frozen ? ' · RECONNECTING' : '') +
      `\ninput reaches server after p50 ${p(seat?.inputDelays ?? [], 0.5).toFixed(0)} / p99 ${p(seat?.inputDelays ?? [], 0.99).toFixed(0)} ms · ` +
      `snapshot gaps p99 ${p(c.gaps, 0.99).toFixed(0)} / max ${Math.max(0, ...c.gaps.slice(-600)).toFixed(0)} ms` +
      `\nown corrections: ${own.count} (last ${own.last.toFixed(1)} px, max ${own.max.toFixed(1)} px)` +
      (c.mode === 'all' || c.mode === 'delay' ? ` · others: ${rem.count} (max ${rem.max.toFixed(1)} px)` : '') +
      `\ntraffic incl. headers: down ${kb(c.down.bytes - c.since.down, secs)} kB/s, up ${kb(c.up.bytes - c.since.up, secs)} kB/s · ` +
      `server: starved ticks ${seat?.starved ?? 0}, dropped inputs ${seat?.dropped ?? 0}`;
  }
}

// ---------- loop ----------
// Ticks run at the tick rate, frames at the screen's rate, so a frame holds 0, 1 or
// 2 ticks. Drawing positions between the last two ticks (by how far we are into the
// next one) keeps motion even. Costs at most one tick of display delay.
function lerpBodies(a, b, f) {
  if (!a || !$('tween').checked) return b;
  const byId = new Map(a.map((x) => [x.id, x]));
  return b.map((nb) => {
    const ob = byId.get(nb.id);
    if (!ob || Math.abs(nb.x - ob.x) > 32 * SUB || Math.abs(nb.y - ob.y) > 32 * SUB) return nb;
    return { ...nb, x: ob.x + (nb.x - ob.x) * f, y: ob.y + (nb.y - ob.y) * f };
  });
}
const views = () => [room.server.state.bodies, room.clients.get(1).view(room.now), room.clients.get(2).view(room.now)];

build();
let last = performance.now();
let acc = 0;
let frames = 0;
let prev = null;
let cur = null;
function frame(t) {
  acc += Math.min(250, t - last);
  last = t;
  while (acc >= TICK_MS) {
    acc -= TICK_MS;
    room.tick(inputs);
    prev = cur;
    cur = views();
  }
  cur ??= views();
  const f = acc / TICK_MS;
  const [s0, s1, s2] = cur.map((v, i) => lerpBodies(prev?.[i], v, f));
  const ghost = $('ghost').checked ? s0 : null;
  draw($('c0'), s0);
  draw($('c1'), s1, { me: 1, ghost });
  draw($('c2'), s2, { me: 2, ghost });
  if (++frames % 15 === 0) stats();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
