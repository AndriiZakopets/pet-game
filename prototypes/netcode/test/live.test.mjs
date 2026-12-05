// End-to-end: the real live server over a real WebSocket and a real WebRTC DataChannel.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { RTCPeerConnection } from 'node-datachannel/polyfill';
import { MSG, encodeInputs, encodePing, decodeMessage } from '../src/wire.js';
import { BTN } from '../src/sim.js';

let proc;
let port;
before(async () => {
  proc = spawn(process.execPath, ['live/server.mjs'], {
    env: { ...process.env, NETCODE_PORT: '0', NETCODE_HOST: '127.0.0.1', NETCODE_TICK_HZ: '128', NETCODE_SNAPSHOT_EVERY: '2', NETCODE_STUN_URL: '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  port = await new Promise((resolve, reject) => {
    let out = '';
    proc.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/localhost:(\d+)/);
      if (m) resolve(Number(m[1]));
    });
    proc.on('exit', (code) => reject(new Error(`server exited ${code}`)));
  });
});
after(() => proc?.kill());

/** A minimal player: collects snapshots and the welcome, sends inputs over a chosen channel. */
async function join() {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  ws.binaryType = 'arraybuffer';
  const me = { ws, welcome: null, snaps: { tcp: [], udp: [] }, pongs: 0, control: [] };
  ws.onmessage = (e) => {
    if (typeof e.data === 'string') {
      const m = JSON.parse(e.data);
      if (m.type === 'welcome') me.welcome = m;
      me.control.push(m);
      return;
    }
    const m = decodeMessage(e.data, me.welcome?.sizes);
    if (m.type === MSG.SNAPSHOT) me.snaps.tcp.push(m.snap);
    if (m.type === MSG.PONG) me.pongs++;
  };
  await waitFor(() => me.welcome);
  return me;
}

const waitFor = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
  return fn();
};
const myX = (snap, id) => snap.bodies.find((b) => b.id === id).x;

test('WebSocket: welcome carries the env config, snapshots stream, scheduled inputs move the player', async () => {
  const me = await join();
  assert.equal(me.welcome.config.tickHz, 128);
  assert.equal(me.welcome.config.snapshotEvery, 2);
  await waitFor(() => me.snaps.tcp.length > 20);
  const ticks = me.snaps.tcp.map((s) => s.tick);
  assert.ok(ticks.every((t, i) => i === 0 || t > ticks[i - 1]), 'snapshot ticks increase');

  const id = me.welcome.id;
  const start = me.snaps.tcp.at(-1);
  const inputs = [];
  for (let k = 5; k < 100; k++) inputs.push({ tag: start.tick + k, bits: BTN.RIGHT, t: 0 });
  for (let i = 0; i < inputs.length; i += 50) me.ws.send(encodeInputs(inputs.slice(i, i + 50)));
  await waitFor(() => me.snaps.tcp.at(-1).tick > start.tick + 100);
  assert.ok(myX(me.snaps.tcp.at(-1), id) > myX(start, id) + 100 * 256, 'moved right by more than 100 px');

  me.ws.send(encodePing(123));
  await waitFor(() => me.pongs > 0);
  me.ws.close();
});

test('WebRTC DataChannel (UDP): connects, carries snapshots and inputs after switching transport', async () => {
  const me = await join();
  const pc = new RTCPeerConnection({ iceServers: [] });
  const dc = pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 });
  dc.binaryType = 'arraybuffer';
  dc.onmessage = (e) => {
    const m = decodeMessage(e.data, me.welcome.sizes);
    if (m.type === MSG.SNAPSHOT) me.snaps.udp.push(m.snap);
  };
  pc.onicecandidate = (e) => e.candidate && me.ws.send(JSON.stringify({ type: 'rtc-candidate', candidate: e.candidate.candidate, mid: e.candidate.sdpMid }));
  me.ws.addEventListener('message', (e) => {
    if (typeof e.data !== 'string') return;
    const m = JSON.parse(e.data);
    if (m.type === 'rtc-answer') pc.setRemoteDescription({ type: m.sdpType, sdp: m.sdp });
    if (m.type === 'rtc-candidate') pc.addIceCandidate({ candidate: m.candidate.replace(/^a=/, ''), sdpMid: m.mid });
  });
  await pc.setLocalDescription(await pc.createOffer());
  me.ws.send(JSON.stringify({ type: 'rtc-offer', sdp: pc.localDescription.sdp }));
  await waitFor(() => dc.readyState === 'open', 10000);

  me.ws.send(JSON.stringify({ type: 'transport', value: 'udp' }));
  await waitFor(() => me.snaps.udp.length > 20);
  const tcpBefore = me.snaps.tcp.length;
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(me.snaps.tcp.length - tcpBefore <= 1, 'snapshots moved off the WebSocket');

  const id = me.welcome.id;
  const start = me.snaps.udp.at(-1);
  const inputs = [];
  for (let k = 5; k < 100; k++) inputs.push({ tag: start.tick + k, bits: BTN.LEFT, t: 0 });
  for (let i = 0; i < inputs.length; i += 20) dc.send(encodeInputs(inputs.slice(i, i + 20)));
  await waitFor(() => me.snaps.udp.at(-1).tick > start.tick + 100);
  assert.ok(myX(me.snaps.udp.at(-1), id) < myX(start, id) - 50 * 256, 'moved left over UDP');

  dc.close();
  pc.close();
  me.ws.close();
});
