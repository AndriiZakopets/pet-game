// Spike bot: joins a room and logs every disconnect, its duration and the seq gap.
// Resolves the room through the room record (GET /api/rooms/:code) on every reconnect.
//
//   node src/bot.mjs --api <url> [--code ABCDE] [--name bot1] [--seconds 600] [--log bot1.jsonl]
//
// Without --code it creates a room (POST /api/rooms, following a draining server's redirect once).
// Prints one JSON line per event, and a summary at the end. Node 22+ (global WebSocket).
// Throwaway: part of prototypes/deploy-spike (task-20). Not product code.

import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { seqGap } from './decide.mjs';

export function runBot({ api, code = null, name = 'bot', seconds = 600, logFile = null, quiet = false, onEvent = () => {} }) {
  const t0 = Date.now();
  const events = [];
  const stats = { states: 0, gaps: [], disconnects: [], builds: [], instances: [] };
  let lastSeq = null;
  let disc = null; // { at, reason } while away
  let stopped = false;
  let ws = null;
  let retries = 0;

  const emit = (ev, fields = {}) => {
    const e = { time: new Date().toISOString(), sinceStartSec: +((Date.now() - t0) / 1000).toFixed(1), bot: name, ev, ...fields };
    events.push(e);
    if (!quiet) console.log(JSON.stringify(e));
    if (logFile) appendFileSync(logFile, JSON.stringify(e) + '\n');
    onEvent(e);
  };
  const toWs = (u) => u.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function create() {
    let base = api;
    for (let i = 0; i < 3; i++) {
      const r = await fetch(base.replace(/\/$/, '') + '/api/rooms', { method: 'POST' });
      const j = await r.json();
      if (r.status === 409 && j.redirect) {
        emit('create-redirect', { from: base, to: j.redirect });
        base = j.redirect;
        continue;
      }
      if (!r.ok) throw new Error(`create ${r.status}`);
      emit('created', { code: j.code, hostUrl: j.hostUrl, build: j.build });
      return j;
    }
    throw new Error('create: too many redirects');
  }

  async function resolve() {
    const r = await fetch(`${api.replace(/\/$/, '')}/api/rooms/${code}`);
    if (!r.ok) throw new Error(`resolve ${r.status}`);
    const j = await r.json();
    emit('resolved', { code, location: j.location, handoff: j.handoff, state: j.state });
    if (j.state === 'closed') throw new Error('room closed');
    return j.location.hostUrl;
  }

  function away(reason) {
    if (!disc) {
      disc = { at: Date.now(), reason };
      emit('disconnect', { reason, lastSeq });
    }
  }

  async function reconnect() {
    if (stopped) return;
    for (;;) {
      if (stopped) return;
      try {
        connect(await resolve());
        return;
      } catch (e) {
        emit('resolve-error', { error: String(e.message ?? e) });
        if (String(e.message).includes('closed')) return stop();
        await sleep(Math.min(5000, 500 * 2 ** retries++));
      }
    }
  }

  function connect(hostUrl) {
    const sock = new WebSocket(toWs(hostUrl));
    ws = sock;
    let handled = false; // this socket's end was already handled (migrate / retry)
    sock.onopen = () => sock.send(JSON.stringify({ t: 'join', code, lastSeq, name }));
    sock.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.t === 'joined') {
        retries = 0;
        emit('joined', { hostUrl, build: msg.build, instance: msg.instance, seq: msg.seq });
        if (stats.builds.at(-1) !== msg.build) stats.builds.push(msg.build);
        if (stats.instances.at(-1) !== msg.instance) stats.instances.push(msg.instance);
      } else if (msg.t === 'state') {
        stats.states++;
        if (disc) {
          const d = { at: new Date(disc.at).toISOString(), durationMs: Date.now() - disc.at, seqGap: seqGap(lastSeq, msg.seq), reason: disc.reason, build: msg.build };
          stats.disconnects.push(d);
          emit('resumed', d);
          disc = null;
        } else if (lastSeq != null && msg.seq !== lastSeq + 1) {
          stats.gaps.push({ from: lastSeq, to: msg.seq });
          emit('gap', { from: lastSeq, to: msg.seq });
        }
        lastSeq = msg.seq;
      } else if (msg.t === 'migrate') {
        handled = true;
        away('migrate');
        emit('migrate', { to: msg.hostUrl, toBuild: msg.toBuild });
        sock.close();
        connect(msg.hostUrl);
      } else if (msg.t === 'retry') {
        handled = true;
        away('retry');
        emit('retry', { holder: msg.holder });
        sock.close();
        sleep(Math.min(5000, 500 * 2 ** retries++)).then(reconnect);
      } else if (msg.t === 'error') {
        emit('server-error', msg);
        handled = true;
        sock.close();
        stop();
      }
    };
    sock.onclose = (ev) => {
      if (handled || stopped) return;
      away(`close ${ev.code}${ev.reason ? ' ' + ev.reason : ''}`);
      sleep(250).then(reconnect);
    };
    sock.onerror = () => {};
  }

  let done;
  const finished = new Promise((r) => (done = r));
  function stop() {
    if (stopped) return;
    stopped = true;
    ws?.close();
    const summary = { states: stats.states, lastSeq, builds: stats.builds, instances: stats.instances, disconnects: stats.disconnects, gaps: stats.gaps, stillAway: disc };
    emit('summary', summary);
    done({ summary, events });
  }

  (async () => {
    try {
      if (!code) {
        const c = await create();
        code = c.code;
        connect(c.hostUrl);
      } else await reconnect();
    } catch (e) {
      emit('fatal', { error: String(e.message ?? e) });
      stop();
    }
  })();
  const timer = setTimeout(stop, seconds * 1000);
  return { finished: finished.finally(() => clearTimeout(timer)), stop, get code() { return code; }, get lastSeq() { return lastSeq; } };
}

// CLI
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (k, d) => {
    const i = process.argv.indexOf(`--${k}`);
    return i > 0 ? process.argv[i + 1] : d;
  };
  const bot = runBot({ api: arg('api'), code: arg('code', null), name: arg('name', 'bot'), seconds: Number(arg('seconds', 600)), logFile: arg('log', null) });
  process.on('SIGINT', () => bot.stop());
  await bot.finished;
  process.exit(0);
}
