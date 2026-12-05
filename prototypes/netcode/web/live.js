// Live client: one player per page against the live server (live/server.mjs).
// Same Client class as the simulated demo; only the links are real sockets.
import { BTN, setTickRate, TICK_MS, TICK_HZ } from '../src/sim.js';
import { Client } from '../src/client.js';
import { MSG, encodeInputs, encodePing, decodeMessage } from '../src/wire.js';
import { draw } from './draw.js';

const $ = (id) => document.getElementById(id);
const MODES = [
  ['delay', 'input delay: everyone in the present'],
  ['none', 'server state, smoothed (adaptive jitter buffer)'],
  ['raw', 'server state only, no smoothing'],
  ['hybrid', 'hybrid: own player instant, others in the past'],
];
$('mode').innerHTML = MODES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
const status = (t) => ($('status').textContent = t);

// ---------- input ----------
const keys = new Set();
const KEYS = { ArrowLeft: BTN.LEFT, KeyA: BTN.LEFT, ArrowRight: BTN.RIGHT, KeyD: BTN.RIGHT, ArrowUp: BTN.JUMP, KeyW: BTN.JUMP, Space: BTN.JUMP };
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT') return;
  if (KEYS[e.code] !== undefined) e.preventDefault();
  if (keys.has(e.code)) return; // auto-repeat
  keys.add(e.code);
  pump(); // send the change now instead of on the next display frame
  notePress(e);
});
addEventListener('keyup', (e) => {
  keys.delete(e.code);
  pump();
  notePress(e);
});

// ---------- measured input latency ----------
// For each key change: when the server applied it (seen in a snapshot) and when this
// page first drew a frame that includes it. The display's own lag is not included.
const presses = [];
const pressStats = { server: [], screen: [] };
function notePress(e) {
  if (!client) return;
  const at = e.timeStamp > 0 ? e.timeStamp : performance.now(); // when the browser got the key
  const delay = client.mode === 'delay';
  presses.push({ at, tag: delay ? (client.own.at(-1)?.tag ?? null) : null, seq: client.seq, serverAt: null, screenAt: null });
  if (presses.length > 64) presses.shift();
}
function pressApplied(snap) {
  for (const q of presses) {
    if (q.serverAt !== null) continue;
    const done = q.tag !== null ? snap.tick >= q.tag : (snap.ack?.[myId] ?? 0) >= q.seq;
    if (done) {
      q.serverAt = performance.now();
      pressStats.server.push(q.serverAt - q.at);
    }
  }
}
function pressShown(now) {
  const c = client;
  for (const q of presses) {
    if (q.screenAt !== null) continue;
    let shown;
    if (q.tag !== null) shown = localTick - c.bufferTicks >= q.tag; // delay: the drawn present reached the input's tick
    else if (c.mode === 'raw' || c.mode === 'none') shown = q.serverAt !== null; // server state: drawn once the server applied it
    else shown = true; // predicting modes draw the own input at once
    if (shown) {
      q.screenAt = now;
      pressStats.screen.push(now - q.at);
    }
  }
  for (const k of ['server', 'screen']) if (pressStats[k].length > 200) pressStats[k].splice(0, pressStats[k].length - 200);
}
addEventListener('blur', () => keys.clear());
const bits = () => [...keys].reduce((b, k) => b | (KEYS[k] ?? 0), 0);

// ---------- connection ----------
const net = { transport: 'tcp' }; // shared with the Client's links: decides UDP redundancy
let ws = null;
let pc = null;
let dc = null;
let cfg = null;
let sizes = null;
let myId = null;
let client = null;
const inbox = []; // decoded snapshots waiting for the next client tick
// Inputs are batched once per display frame (all ticks run in this frame, one message).
const outInputs = new Map(); // tag or seq -> input
const up = { cfg: net, send: (now, msg) => msg.inputs.forEach((i) => outInputs.set(i.tag ?? i.seq, i)) };
function flushInputs() {
  if (!outInputs.size) return;
  const list = [...outInputs.values()].sort((a, b) => (a.tag ?? a.seq) - (b.tag ?? b.seq)).slice(-255);
  outInputs.clear();
  sendGame(encodeInputs(list));
}
// Snapshots carry their arrival time (snapshot age, and so the input delay, must not
// include the wait for the next display frame), and are handed over on the first tick
// of a frame's batch: an input that arrives before the frame is drawn is not late.
let deliver = true;
const down = { cfg: net, receive: () => (deliver ? inbox.splice(0) : []) };

// Optional extra delay/jitter on both directions, on top of the real network.
// TCP stays in order (a late packet holds back the ones behind it); UDP may reorder.
const lastAt = { out: 0, in: 0 };
function impaired(dir, ordered, fn) {
  const d = Number($('xdelay').value) / 2 + Math.random() * Number($('xjitter').value);
  if (d <= 0 && (!ordered || lastAt[dir] <= performance.now())) return fn();
  let at = performance.now() + d;
  if (ordered) at = Math.max(at, lastAt[dir]);
  lastAt[dir] = Math.max(lastAt[dir], at);
  setTimeout(fn, at - performance.now());
}

const udpOpen = () => dc?.readyState === 'open';
function sendGame(bytes) {
  if (net.transport === 'udp' && udpOpen()) impaired('out', false, () => udpOpen() && dc.send(bytes));
  else impaired('out', true, () => ws?.readyState === 1 && ws.send(bytes));
  traffic.up += bytes.length;
}
const sendJson = (o) => ws?.readyState === 1 && ws.send(JSON.stringify(o));

function onGame(data, channel) {
  traffic.down += data.byteLength;
  impaired('in', channel === 'tcp', () => {
    let m;
    try {
      m = decodeMessage(data, sizes);
    } catch {
      return; // a snapshot of a level that was rebuilt (a player joined) before our sizes were updated
    }
    if (m.type === MSG.SNAPSHOT) {
      if (!sizes || !client) return;
      seen.push(m.snap.tick);
      m.snap.arrivedAt = offset === null ? undefined : serverNow();
      inbox.push(m.snap);
      pressApplied(m.snap);
    } else if (m.type === MSG.PONG) onPong(m);
  });
}

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => status('Connected. Syncing clock…');
  ws.onclose = (e) => {
    status(`Disconnected (${e.reason || e.code}). Reconnecting in 2 s…`);
    client = null;
    pc?.close();
    pc = dc = null;
    setTimeout(connect, 2000);
  };
  ws.onmessage = (e) => (typeof e.data === 'string' ? onControl(JSON.parse(e.data)) : onGame(e.data, 'tcp'));
}

function onControl(m) {
  if (m.type === 'welcome') {
    cfg = m.config;
    setTickRate(cfg.tickHz);
    sizes = m.sizes;
    myId = m.id;
    inbox.length = 0;
    client = makeClient();
    localTick = null;
    prev = cur = null;
    status(`You are player ${myId}. ${m.humans.length} human(s), ${m.players.length - m.humans.length} bot(s). ${m.reason}.`);
    if (!pc) startRtc();
  } else if (m.type === 'rtc-answer') pc?.setRemoteDescription({ type: m.sdpType, sdp: m.sdp });
  else if (m.type === 'rtc-candidate') pc?.addIceCandidate({ candidate: m.candidate.replace(/^a=/, ''), sdpMid: m.mid }).catch(() => {});
  else if (m.type === 'server-stats') serverStats = m;
}

function makeClient() {
  const buf = $('buf').value;
  const d = $('delay').value;
  return new Client({
    ...cfg,
    ...(globalThis.NETCODE_CLIENT_OVERRIDES ?? {}), // headless experiments only
    id: myId,
    up,
    down,
    mode: $('mode').value,
    interpSnapshots: 'auto',
    snapshotEvery: cfg.snapshotEvery,
    inputDelay: d === 'auto' || d === 'min+1' ? d : Number(d),
    delayCapMs: cfg.delayCapMs,
    smoothBuffer: buf === 'auto' ? 'auto' : Number(buf),
  });
}

async function startRtc() {
  pc = new RTCPeerConnection({ iceServers: [] }); // the server has a public address; it learns ours from our packets
  dc = pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 });
  dc.binaryType = 'arraybuffer';
  dc.onmessage = (e) => onGame(e.data, 'udp');
  dc.onopen = () => {
    if ($('transport').value === 'udp') setTransport('udp');
  };
  dc.onclose = () => setTransport('tcp');
  pc.onicecandidate = (e) => e.candidate && sendJson({ type: 'rtc-candidate', candidate: e.candidate.candidate, mid: e.candidate.sdpMid });
  await pc.setLocalDescription(await pc.createOffer());
  sendJson({ type: 'rtc-offer', sdp: pc.localDescription.sdp });
}

function setTransport(value) {
  net.transport = value === 'udp' && udpOpen() ? 'udp' : 'tcp';
  sendJson({ type: 'transport', value: net.transport });
}

// ---------- clock sync ----------
// Server time = performance.now() + offset. Estimated from the ping with the lowest
// round trip in a recent window (least queuing), then slewed so ticks never jump.
let offset = null;
let target = null;
const samples = [];
function onPong({ clientT, serverT }) {
  const now = performance.now();
  const rtt = now - clientT;
  samples.push({ rtt, offset: serverT + rtt / 2 - now, at: now });
  while (samples.length > 50) samples.shift();
  target = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
  offset ??= target;
}
setInterval(() => {
  if (ws?.readyState !== 1) return;
  const bytes = encodePing(performance.now());
  if (net.transport === 'udp' && udpOpen()) impaired('out', false, () => udpOpen() && dc.send(bytes));
  else impaired('out', true, () => ws.readyState === 1 && ws.send(bytes));
}, 100);
const serverNow = () => performance.now() + offset;

// ---------- loop ----------
let localTick = null;
let prev = null;
let cur = null;
function lerpBodies(a, b, f) {
  if (!a || !$('tween').checked) return b;
  const byId = new Map(a.map((x) => [x.id, x]));
  return b.map((nb) => {
    const ob = byId.get(nb.id);
    if (!ob || Math.abs(nb.x - ob.x) > 32 * 256 || Math.abs(nb.y - ob.y) > 32 * 256) return nb;
    return { ...nb, x: ob.x + (nb.x - ob.x) * f, y: ob.y + (nb.y - ob.y) * f };
  });
}

// Run every tick that is due, then send the inputs. Called once per display frame and
// on every key change, so a press leaves as soon as the tick it belongs to starts.
function pump() {
  if (!client || offset === null || samples.length < 5) return null;
  const now = serverNow();
  const want = Math.floor(now / TICK_MS);
  const resync = Math.round(250 / TICK_MS);
  if (localTick === null || want - localTick > resync || want < localTick - resync) localTick = want - 1;
  const b = bits();
  let first = true;
  while (localTick < want) {
    localTick++;
    deliver = first;
    first = false;
    client.update(localTick * TICK_MS, b);
    prev = cur;
    cur = client.view(localTick * TICK_MS);
  }
  flushInputs();
  return now;
}

function frame() {
  requestAnimationFrame(frame);
  if (!client || offset === null || samples.length < 5) return;
  const diff = target - offset;
  offset += Math.abs(diff) > 50 ? diff : Math.max(-0.3, Math.min(0.3, diff)); // slew ≤ 0.3 ms per frame
  const now = pump();
  if (!cur) return;
  const f = Math.max(0, Math.min(1, (now - localTick * TICK_MS) / TICK_MS));
  pressShown(performance.now());
  draw($('c'), lerpBodies(prev, cur, f), { me: myId, ghost: $('ghost').checked ? client.last?.bodies : null });
}
requestAnimationFrame(frame);

// ---------- stats ----------
let serverStats = null;
const traffic = { up: 0, down: 0, at: performance.now() };
const seen = []; // snapshot ticks received (loss estimate)
const p = (arr, q) => (arr.length ? [...arr].sort((x, y) => x - y)[Math.min(arr.length - 1, Math.floor(arr.length * q))] : 0);
setInterval(() => {
  if (!client) return;
  const secs = (performance.now() - traffic.at) / 1000;
  const rtts = samples.map((s) => s.rtt);
  // Loss: snapshot ticks missing in the last second (snapshots come every snapshotEvery ticks).
  const recent = seen.splice(0).sort((a, b) => a - b);
  const expected = recent.length ? Math.floor((recent[recent.length - 1] - recent[0]) / cfg.snapshotEvery) + 1 : 0;
  const lossPct = expected ? Math.max(0, 100 * (1 - new Set(recent).size / expected)) : 0;
  const c = client;
  const s = serverStats;
  $('stats').textContent =
    `player ${myId} · ${TICK_HZ} Hz, snapshots every ${cfg.snapshotEvery} tick(s) · transport ${net.transport === 'udp' ? 'WebRTC (UDP)' : 'WebSocket (TCP)'} (UDP channel ${udpOpen() ? 'open' : pc ? 'connecting…' : 'off'})\n` +
    `round trip: median ${p(rtts, 0.5).toFixed(1)} / min ${Math.min(...rtts).toFixed(1)} / p95 ${p(rtts, 0.95).toFixed(1)} ms · snapshot loss last second ${lossPct.toFixed(1)}%\n` +
    `mode ${c.mode}` +
    (c.mode === 'delay' ? ` · input delay ${c.effDelay} ticks = ${Math.round(c.effDelay * TICK_MS)} ms · smoothing buffer ${Math.round(c.bufferTicks * TICK_MS)} ms` : '') +
    (c.mode === 'none' || c.mode === 'hybrid' ? ` · jitter buffer ${Math.round(c.jitterBufferMs)} ms` : '') +
    `\nmeasured key press → server confirmation received: median ${p(pressStats.server, 0.5).toFixed(0)} / p95 ${p(pressStats.server, 0.95).toFixed(0)} ms · → on screen: median ${p(pressStats.screen, 0.5).toFixed(0)} / p95 ${p(pressStats.screen, 0.95).toFixed(0)} ms (${pressStats.screen.length} presses; plus the display's own lag)` +
    `\ncorrections: own ${c.stats.local.count} (max ${c.stats.local.max.toFixed(1)} px) · others ${c.stats.remote.count} (max ${c.stats.remote.max.toFixed(1)} px) · snapshot gaps p99 ${p(c.gaps.slice(-300), 0.99).toFixed(0)} ms` +
    `\ntraffic: down ${(traffic.down / secs / 1000).toFixed(1)} kB/s, up ${(traffic.up / secs / 1000).toFixed(1)} kB/s` +
    (s ? `\nserver: process CPU ${(s.cpuPct ?? 0).toFixed(1)}% of a core, memory ${(s.rssMb ?? 0).toFixed(0)} MB · tick ${s.tickUsMean.toFixed(0)} µs, timer lateness p50 ${s.lateP50.toFixed(2)} / p99 ${s.lateP99.toFixed(2)} / max ${s.lateMax.toFixed(1)} ms · players ${s.players.map((x) => `${x.id}:${x.transport}`).join(' ')} · bots ${s.bots}` : '');
  traffic.up = traffic.down = 0;
  traffic.at = performance.now();
}, 1000);

// ---------- settings ----------
$('transport').onchange = (e) => setTransport(e.target.value);
$('mode').onchange = (e) => {
  sendJson({ type: 'mode', value: e.target.value });
  if (client) client = makeClient();
  localTick = null;
  prev = cur = null;
};
$('delay').onchange = () => client && (client.inputDelay = $('delay').value === 'auto' || $('delay').value === 'min+1' ? $('delay').value : Number($('delay').value));
$('buf').onchange = () => client && (client.cfg.smoothBuffer = $('buf').value === 'auto' ? 'auto' : Number($('buf').value));
$('bots').onchange = (e) => sendJson({ type: 'bots', value: Number(e.target.value) });
$('restart').onclick = () => sendJson({ type: 'restart' });

connect();
