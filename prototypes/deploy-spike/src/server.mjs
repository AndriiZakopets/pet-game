// Spike room server: one fake game per room, a safe point every few seconds, drain by
// pulling the release manifest, and RoomHandoff through the room record (ADR-0007, ADR-0017).
// The same image runs on both pools: Cloud Run (standard) and the VM (realtime).
//
//   GET  /health             build, pool, instance, rooms, draining, idleSec
//   POST /api/rooms          create a room here -> { code, hostUrl, build }   (409 { redirect } while draining)
//   GET  /api/rooms/:code    the room record's location (any process can answer)
//   WS   /ws                 { t:'join', code, lastSeq } -> joined / state / migrate / retry / error
//
// Paths may carry a /b/<build> prefix (the VM's proxy routes by it); it is ignored.
// Env: BUILD, POOL (standard|realtime), SELF_URL (this build's own URL), PORT (8080), LINEAGE (spike),
// STORE (file|firestore), STORE_DIR, GCP_PROJECT, MANIFEST (gs://… or a file), MANIFEST_POLL_S (30),
// TICK_HZ (10), SAFE_POINT_S (5), ROOM_IDLE_S (120).
// Throwaway: part of prototypes/deploy-spike (task-20). Not product code.

import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { claimed, decideJoin, drainTarget, handingOff, newRecord } from './decide.mjs';
import { Conflict, createStore, readManifest } from './io.mjs';

const env = process.env;
const POOL = env.POOL ?? 'standard';
const BUILD = env.BUILD ?? 'dev';
const PORT = Number(env.PORT ?? 8080);
const me = { build: BUILD, instance: randomUUID().slice(0, 8), hostUrl: env.SELF_URL ?? `http://localhost:${PORT}` };
const TICK_HZ = Number(env.TICK_HZ ?? 10);
const SAFE_EVERY = Math.max(1, Math.round(Number(env.SAFE_POINT_S ?? 5) * TICK_HZ));
const POLL_MS = Number(env.MANIFEST_POLL_S ?? 30) * 1000;
const ROOM_IDLE_MS = Number(env.ROOM_IDLE_S ?? 120) * 1000;
const store = createStore(env);
const startedAt = Date.now();
let lastActiveAt = Date.now();
let target = null; // drain target { build, hostUrl } or null

const log = (ev, fields = {}) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), severity: 'INFO', ev, build: BUILD, pool: POOL, instance: me.instance, ...fields }));

/** code -> { code, seq, version, rec, clients:Set, migratedTo, emptySince } */
const rooms = new Map();
const claiming = new Map(); // code -> Promise (one claim per code per process)

// ---------- manifest (drain by pull) ----------
async function pollManifest() {
  try {
    const t = drainTarget(await readManifest(env.MANIFEST), POOL, BUILD);
    if (JSON.stringify(t) !== JSON.stringify(target)) log(t ? 'drain-start' : 'drain-cleared', { target: t });
    target = t;
  } catch (e) {
    log('manifest-error', { error: String(e.message ?? e) });
  }
}

// ---------- rooms ----------
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const broadcast = (room, msg) => room.clients.forEach((ws) => send(ws, msg));
const live = () => [...rooms.values()].filter((r) => !r.migratedTo);

function addRoom(code, rec, version) {
  const room = { code, seq: rec.snapshot?.seq ?? 0, version, rec, clients: new Set(), migratedTo: null, emptySince: Date.now() };
  rooms.set(code, room);
  return room;
}

async function handoff(room) {
  const t = target;
  const next = handingOff(room.rec, room, t);
  try {
    room.version = await store.update(room.code, next, room.version);
    room.rec = next;
  } catch (e) {
    log('handoff-conflict', { code: room.code, error: String(e.message) });
    rooms.delete(room.code); // someone else owns the record now
    room.clients.forEach((ws) => ws.close(4001, 'lost room'));
    return;
  }
  room.migratedTo = t.hostUrl;
  log('handoff', { code: room.code, seq: room.seq, toBuild: t.build, clients: room.clients.size });
  broadcast(room, { t: 'migrate', hostUrl: t.hostUrl, toBuild: t.build });
  setTimeout(() => {
    room.clients.forEach((ws) => ws.close(4000, 'migrated'));
    setTimeout(() => rooms.delete(room.code), 60_000); // late joiners still get 'migrate' for a minute
  }, 2000);
}

async function closeRoom(room) {
  rooms.delete(room.code);
  const rec = { ...room.rec, state: 'closed', snapshot: { seq: room.seq }, expireAt: new Date(Date.now() + 24 * 3600_000).toISOString() };
  try {
    await store.update(room.code, rec, room.version);
  } catch (e) {
    log('close-conflict', { code: room.code, error: String(e.message) });
  }
  log('room-closed', { code: room.code, seq: room.seq });
}

let tickBusy = false;
setInterval(async () => {
  if (tickBusy) return;
  tickBusy = true;
  try {
    for (const room of live()) {
      room.seq++;
      broadcast(room, { t: 'state', seq: room.seq, build: BUILD, instance: me.instance });
      if (room.clients.size) lastActiveAt = Date.now();
      if (room.seq % SAFE_EVERY === 0) {
        if (target) await handoff(room);
        else if (!room.clients.size && Date.now() - room.emptySince > ROOM_IDLE_MS) await closeRoom(room);
      }
    }
  } finally {
    tickBusy = false;
  }
}, 1000 / TICK_HZ);

// ---------- join ----------
async function claim(code) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const got = await store.get(code);
    const d = decideJoin(got?.rec, me);
    if (d.action !== 'claim') return d;
    const rec = claimed(got.rec, d, me);
    try {
      const version = await store.update(code, rec, got.version);
      log('claimed', { code, epoch: rec.epoch, seq: rec.snapshot?.seq, from: got.rec.location });
      return { action: 'attach', room: addRoom(code, rec, version) };
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
      log('claim-conflict', { code, attempt });
    }
  }
  return { action: 'retry', holder: 'claim conflicts' };
}

async function join(ws, msg) {
  const code = String(msg.code ?? '').toUpperCase();
  let room = rooms.get(code);
  if (room?.migratedTo) return send(ws, { t: 'migrate', hostUrl: room.migratedTo });
  if (!room) {
    if (!claiming.has(code)) claiming.set(code, claim(code).finally(() => claiming.delete(code)));
    const d = await claiming.get(code);
    if (d.action === 'attach') room = d.room;
    else if (d.action === 'migrate') return send(ws, { t: 'migrate', hostUrl: d.hostUrl });
    else if (d.action === 'retry') {
      log('join-retry', { code, holder: d.holder });
      return send(ws, { t: 'retry', holder: d.holder });
    } else return send(ws, { t: 'error', reason: d.action });
    room = rooms.get(code) ?? room;
    if (room.migratedTo) return send(ws, { t: 'migrate', hostUrl: room.migratedTo });
  }
  room.clients.add(ws);
  ws.room = room;
  log('joined', { code, lastSeq: msg.lastSeq ?? null, seq: room.seq, clients: room.clients.size, name: msg.name });
  send(ws, { t: 'joined', code, build: BUILD, instance: me.instance, seq: room.seq });
}

// ---------- HTTP ----------
const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(body));
};
const route = (url) => new URL(url, 'http://x').pathname.replace(/^\/b\/[^/]+/, '') || '/';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const randomCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

const server = http.createServer(async (req, res) => {
  const p = route(req.url);
  try {
    if (p === '/health' || p === '/healthz') { // Cloud Run's front end answers /healthz itself (404), so clients use /health
      return json(res, 200, {
        build: BUILD,
        pool: POOL,
        instance: me.instance,
        rooms: live().length,
        clients: live().reduce((n, r) => n + r.clients.size, 0),
        draining: !!target,
        idleSec: Math.round((Date.now() - lastActiveAt) / 1000),
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      });
    }
    if (p === '/api/rooms' && req.method === 'POST') {
      if (target) return json(res, 409, { redirect: target.hostUrl, reason: 'draining' });
      for (;;) {
        const code = randomCode();
        const rec = newRecord({ code, lineage: env.LINEAGE ?? 'spike', pool: POOL, me, now: Date.now() });
        try {
          const version = await store.create(code, rec);
          addRoom(code, rec, version);
          log('room-created', { code });
          return json(res, 201, { code, hostUrl: me.hostUrl, build: BUILD });
        } catch (e) {
          if (!(e instanceof Conflict)) throw e;
        }
      }
    }
    const m = p.match(/^\/api\/rooms\/([A-Z]+)$/i);
    if (m && req.method === 'GET') {
      const got = await store.get(m[1].toUpperCase());
      if (!got) return json(res, 404, { error: 'no-room' });
      const { rec } = got;
      return json(res, 200, { code: rec.code, state: rec.state, epoch: rec.epoch, location: rec.location, handoff: rec.handoff && { toBuild: rec.handoff.toBuild } });
    }
    json(res, 404, { error: 'not found' });
  } catch (e) {
    log('http-error', { path: p, error: String(e.message ?? e) });
    json(res, 500, { error: 'internal' });
  }
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (route(req.url) !== '/ws') return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    const openedAt = Date.now();
    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      if (msg.t === 'join') join(ws, msg).catch((e) => log('join-error', { error: String(e.message ?? e) }));
    });
    ws.on('close', (code) => {
      const room = ws.room;
      if (room) {
        room.clients.delete(ws);
        if (!room.clients.size) room.emptySince = Date.now();
        log('left', { code: room.code, wsCode: code, connectedSec: Math.round((Date.now() - openedAt) / 1000) });
      }
    });
  });
});

// SIGTERM (Cloud Run scale-in or a stopped container): log what is lost. Rooms recover through their record.
process.on('SIGTERM', () => {
  log('sigterm', { rooms: live().length, clients: live().reduce((n, r) => n + r.clients.size, 0) });
  setTimeout(() => process.exit(0), 500);
});

await pollManifest();
setInterval(pollManifest, POLL_MS);
server.listen(PORT, () => log('listening', { port: PORT, selfUrl: me.hostUrl, tickHz: TICK_HZ, safePointEvery: SAFE_EVERY, pollMs: POLL_MS }));
