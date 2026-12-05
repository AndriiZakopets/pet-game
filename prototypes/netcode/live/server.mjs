// Live prototype server: one authoritative room over real sockets.
//   - HTTP: serves the browser client (/ → /web/live.html) and the shared src/ modules.
//   - WebSocket /ws: control (JSON text), signaling, and the TCP game channel (binary).
//   - WebRTC DataChannel (unordered, no retransmits): the UDP game channel.
// Every tunable comes from src/config.js, overridden by NETCODE_* env variables.
// Throwaway: part of prototypes/netcode (task-14). Not product code.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import nodeDataChannel from 'node-datachannel';
import { loadConfig } from '../src/config.js';
import { setTickRate, TICK_MS, createState } from '../src/sim.js';
import { Server } from '../src/server.js';
import { sizesOf } from '../src/codec.js';
import { makeBot } from '../src/room.js';
import { MSG, encodeSnapshot, encodePong, decodeMessage } from '../src/wire.js';

const cfg = loadConfig(process.env);
setTickRate(cfg.tickHz);
const MAX_PLAYERS = 8;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const t0 = performance.now();
const clock = () => performance.now() - t0; // server time: ms since start; tick k happens at k × TICK_MS
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- room ----------
const peers = new Map(); // id -> peer (humans)
let lastHumanAt = Date.now(); // for the idle watchdog
const bots = new Map(); // id -> input fn
let server = null;
let nextTick = Math.floor(clock() / TICK_MS) + 1;

function freeId() {
  for (let id = 1; id <= MAX_PLAYERS; id++) if (!peers.has(id) && !bots.has(id)) return id;
  return null;
}

/** (Re)start the level with everyone currently connected. Joining or leaving restarts it. */
function rebuild(reason) {
  const ids = [...peers.keys(), ...bots.keys()].sort((a, b) => a - b);
  const state = { ...createState(ids), tick: nextTick - 1 };
  server = new Server({
    playerIds: ids,
    state,
    snapshotEvery: cfg.snapshotEvery,
    inputBuffer: cfg.inputBuffer,
    idleAfterMs: cfg.idleAfterMs,
    shedAfterMs: cfg.shedAfterMs,
  });
  for (const [id, p] of peers) {
    p.inbox.length = 0;
    server.attach(id, upLink(p), downLink(p));
  }
  for (const [id] of bots) server.attach(id, botLink(id), { cfg: { transport: 'tcp' }, send() {} });
  const sizes = sizesOf(state.bodies);
  for (const [id, p] of peers) sendJson(p, { type: 'welcome', id, players: ids, humans: [...peers.keys()], sizes, config: cfg, tick: state.tick, reason });
  log(`room: ${reason}; players ${ids.join(',') || '-'} (${peers.size} human)`);
}

const upLink = (p) => ({ cfg: p.net, receive: () => p.inbox.splice(0) });
const downLink = (p) => ({
  cfg: p.net,
  send(now, msg) {
    sendBinary(p, encodeSnapshot(msg));
  },
});
const botInbox = new Map();
const botLink = (id) => ({ cfg: { transport: 'tcp' }, receive: () => botInbox.get(id)?.splice(0) ?? [] });

function setBots(n) {
  for (const id of [...bots.keys()]) bots.delete(id);
  for (let k = 0; k < n; k++) {
    const id = freeId();
    if (id === null) break;
    bots.set(id, makeBot(id * 977));
    botInbox.set(id, []);
  }
}

// ---------- tick loop ----------
const tickTimes = []; // µs per server.update
const lateness = []; // ms a tick ran after its due time (timer + event loop jitter)
function tickOnce(due) {
  const now = clock();
  lateness.push(now - due);
  if (lateness.length > 2000) lateness.shift();
  const T = server.state.tick + 1;
  for (const [id, bot] of bots) botInbox.get(id).push({ inputs: [{ tag: T, bits: bot(T), t: now }] });
  const a = performance.now();
  server.update(now);
  tickTimes.push((performance.now() - a) * 1000);
  if (tickTimes.length > 2000) tickTimes.shift();
}

function loop() {
  let now = clock();
  let n = 0;
  while (nextTick * TICK_MS <= now && n < 64) {
    tickOnce(nextTick * TICK_MS);
    nextTick++;
    n++;
    now = clock();
  }
  if (nextTick * TICK_MS <= now) {
    log(`tick loop fell behind by ${Math.round(now - nextTick * TICK_MS)} ms, skipping ahead`);
    nextTick = Math.floor(now / TICK_MS) + 1;
    server.state = { ...server.state, tick: nextTick - 1 };
  }
  const wait = nextTick * TICK_MS - clock();
  // setTimeout is ~1 ms accurate. Optionally yield-spin the last cfg.spinMs (costs CPU).
  if (wait > cfg.spinMs) setTimeout(loop, wait - cfg.spinMs);
  else setImmediate(loop);
}

const pct = (arr, q) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
};
// Process CPU (% of one core, over the last second) and memory, for the page and /healthz.
const proc = { cpuPct: 0, rssMb: 0, heapMb: 0 };
let lastCpu = process.cpuUsage();
let lastCpuAt = performance.now();
function sampleProcess() {
  const cpu = process.cpuUsage();
  const at = performance.now();
  proc.cpuPct = ((cpu.user - lastCpu.user + cpu.system - lastCpu.system) / 1000 / (at - lastCpuAt)) * 100;
  [lastCpu, lastCpuAt] = [cpu, at];
  const m = process.memoryUsage();
  proc.rssMb = m.rss / 2 ** 20;
  proc.heapMb = m.heapUsed / 2 ** 20;
}
setInterval(() => {
  sampleProcess();
  const stats = {
    type: 'server-stats',
    ...proc,
    tickHz: cfg.tickHz,
    tickUsMean: tickTimes.reduce((a, b) => a + b, 0) / Math.max(1, tickTimes.length),
    lateP50: pct(lateness, 0.5),
    lateP99: pct(lateness, 0.99),
    lateMax: Math.max(0, ...lateness),
    players: [...peers.values()].map((p) => ({ id: p.id, transport: p.net.transport, rtc: p.dc?.isOpen() ? 'open' : p.pc ? 'connecting' : 'off', mode: p.mode })),
    bots: bots.size,
  };
  for (const p of peers.values()) sendJson(p, stats);
}, 1000);

// ---------- peers ----------
function sendJson(p, obj) {
  if (p.ws.readyState === 1) p.ws.send(JSON.stringify(obj));
}
function sendBinary(p, bytes, channel = p.net.transport) {
  if (channel === 'udp' && p.dc?.isOpen()) {
    p.dc.sendMessageBinary(bytes);
    p.bytesUdp += bytes.length;
  } else if (p.ws.readyState === 1) {
    p.ws.send(bytes);
    p.bytesTcp += bytes.length;
  }
}

function onBinary(p, data, channel) {
  let m;
  try {
    m = decodeMessage(data);
  } catch {
    return;
  }
  if (m.type === MSG.INPUTS) p.inbox.push({ inputs: m.inputs });
  else if (m.type === MSG.PING) sendBinary(p, encodePong(m.clientT, clock()), channel);
}

function startRtc(p, sdp) {
  p.pc?.close();
  const pc = new nodeDataChannel.PeerConnection(`player-${p.id}`, {
    iceServers: cfg.stunUrl ? [cfg.stunUrl] : [],
    enableIceUdpMux: true,
    portRangeBegin: cfg.udpPortMin,
    portRangeEnd: cfg.udpPortMax,
  });
  p.pc = pc;
  pc.onLocalDescription((desc, type) => sendJson(p, { type: 'rtc-answer', sdp: desc, sdpType: type }));
  pc.onLocalCandidate((candidate, mid) => sendJson(p, { type: 'rtc-candidate', candidate, mid }));
  pc.onStateChange((state) => log(`player ${p.id} webrtc ${state}`));
  pc.onDataChannel((dc) => {
    p.dc = dc;
    dc.onMessage((msg) => onBinary(p, typeof msg === 'string' ? Buffer.from(msg) : msg, 'udp'));
    dc.onClosed(() => {
      if (p.dc === dc) p.dc = null;
      if (p.net.transport === 'udp') p.net.transport = 'tcp';
    });
  });
  pc.setRemoteDescription(sdp, 'offer');
}

function onControl(p, text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return;
  }
  if (m.type === 'rtc-offer') startRtc(p, m.sdp);
  else if (m.type === 'rtc-candidate' && p.pc && m.candidate) p.pc.addRemoteCandidate(m.candidate, m.mid ?? '0');
  else if (m.type === 'transport') p.net.transport = m.value === 'udp' && p.dc?.isOpen() ? 'udp' : 'tcp';
  else if (m.type === 'mode') p.mode = String(m.value);
  else if (m.type === 'restart') rebuild(`restarted by player ${p.id}`);
  else if (m.type === 'bots') {
    setBots(Math.max(0, Math.min(MAX_PLAYERS - peers.size, Number(m.value) || 0)));
    rebuild(`player ${p.id} set ${bots.size} bots`);
  }
}

// ---------- HTTP + WebSocket ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css' };
const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/' || url.pathname === '/web' || url.pathname === '/web/') {
    res.writeHead(302, { location: '/web/live.html' }).end();
    return;
  }
  if (url.pathname === '/healthz') {
    // Used by the VM's idle watchdog (deploy/startup.sh) to stop the machine when nobody plays.
    const idleSec = peers.size ? 0 : Math.round((Date.now() - lastHumanAt) / 1000);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, players: peers.size, idleSec, tickHz: cfg.tickHz, cpuPct: Math.round(proc.cpuPct * 10) / 10, rssMb: Math.round(proc.rssMb) }));
    return;
  }
  const file = path.resolve(ROOT, `.${decodeURIComponent(url.pathname)}`);
  const allowed = [path.join(ROOT, 'web'), path.join(ROOT, 'src')].some((d) => file.startsWith(d + path.sep));
  if (!allowed) {
    res.writeHead(404).end('not found');
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
wss.on('connection', (ws, req) => {
  ws.binaryType = 'nodebuffer';
  if (bots.size && !freeId()) {
    const [botId] = bots.keys();
    bots.delete(botId);
  }
  const id = freeId();
  if (id === null) {
    ws.close(1013, 'room full');
    return;
  }
  ws._socket?.setNoDelay?.(true); // no Nagle: send small game messages at once
  const p = { id, ws, pc: null, dc: null, net: { transport: 'tcp' }, inbox: [], mode: 'delay', bytesTcp: 0, bytesUdp: 0 };
  peers.set(id, p);
  log(`player ${id} connected from ${req.socket.remoteAddress}`);
  ws.on('message', (data, isBinary) => (isBinary ? onBinary(p, data, 'tcp') : onControl(p, data.toString())));
  ws.on('close', () => {
    peers.delete(id);
    lastHumanAt = Date.now();
    p.pc?.close();
    log(`player ${id} left`);
    rebuild(`player ${id} left`);
  });
  rebuild(`player ${id} joined`);
});

setBots(cfg.bots);
rebuild('server started');
httpServer.listen(cfg.port, cfg.host, () => {
  const { port } = httpServer.address();
  log(`netcode live prototype on http://localhost:${port}/ — ${cfg.tickHz} Hz, snapshots every ${cfg.snapshotEvery} tick(s), UDP ${cfg.udpPortMin}-${cfg.udpPortMax}`);
});
loop();

function shutdown() {
  log('shutting down');
  for (const p of peers.values()) p.pc?.close();
  nodeDataChannel.cleanup();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
