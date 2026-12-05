// End to end on localhost: two builds, a file store and a manifest file stand in for
// Cloud Run revisions, Firestore and the Cloud Storage manifest.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBot } from '../src/bot.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(path.join(tmpdir(), 'deploy-spike-'));
const manifest = path.join(dir, 'manifest.json');
const url = (port) => `http://127.0.0.1:${port}`;
const setManifest = (build, port) => writeFileSync(manifest, JSON.stringify({ lineage: 'spike', entries: { standard: { build, hostUrl: url(port) } } }));
const procs = [];
after(() => procs.forEach((p) => p.kill()));

function start(build, port) {
  const p = spawn(process.execPath, ['src/server.mjs'], {
    cwd: root,
    env: { ...process.env, BUILD: build, PORT: String(port), SELF_URL: url(port), STORE_DIR: path.join(dir, 'store'), MANIFEST: manifest, MANIFEST_POLL_S: '0.3', TICK_HZ: '20', SAFE_POINT_S: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  p.lines = [];
  p.stdout.on('data', (d) => p.lines.push(...String(d).trim().split('\n')));
  procs.push(p);
  return p;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function healthy(port) {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url(port) + '/health')).ok) return;
    } catch {}
    await sleep(50);
  }
  throw new Error('not healthy ' + port);
}
const until = async (f, ms = 8000) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (f()) return;
  throw new Error('timeout');
};

test('a room survives a release: joiners reach the old build, the room migrates at a safe point', async () => {
  setManifest('1', 18181);
  start('1', 18181);
  start('2', 18182);
  const other2 = start('2', 18183); // a second instance of build 2
  await Promise.all([healthy(18181), healthy(18182), healthy(18183)]);

  const bot1 = runBot({ api: url(18181), name: 'bot1', seconds: 30, quiet: true });
  await until(() => bot1.lastSeq > 5);
  // bot2 asks a build-2 process (the "main URL" after N+1 takes the traffic): the record sends it to build 1
  const bot2 = runBot({ api: url(18182), code: bot1.code, name: 'bot2', seconds: 30, quiet: true });
  await until(() => bot2.lastSeq > bot1.lastSeq - 2 && bot2.lastSeq > 5);

  setManifest('2', 18182); // drain signal
  await sleep(600); // more than one manifest poll
  const bot3 = runBot({ api: url(18181), name: 'bot3', seconds: 30, quiet: true }); // new room: redirected to build 2
  await sleep(3000);

  // a second instance of build 2 must not take the room: it answers retry
  const ws = new WebSocket(url(18183).replace('http', 'ws') + '/ws');
  const reply = await new Promise((r) => {
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', code: bot1.code }));
    ws.onmessage = (m) => r(JSON.parse(m.data));
  });
  ws.close();
  assert.equal(reply.t, 'retry');

  bot1.stop();
  bot2.stop();
  bot3.stop();
  const [s1, s2, s3] = (await Promise.all([bot1.finished, bot2.finished, bot3.finished])).map((r) => r.summary);
  for (const s of [s1, s2]) {
    assert.deepEqual(s.builds, ['1', '2']);
    assert.equal(s.disconnects.length, 1);
    assert.equal(s.disconnects[0].reason, 'migrate');
    assert.equal(s.disconnects[0].seqGap, 0);
    assert.ok(s.disconnects[0].durationMs < 1000, `migration took ${s.disconnects[0].durationMs} ms`);
    assert.deepEqual(s.gaps, []);
  }
  assert.deepEqual(s3.builds, ['2']);
  assert.ok(other2.lines.some((l) => l.includes('"join-retry"')));
});
