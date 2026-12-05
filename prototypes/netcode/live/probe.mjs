// Headless player(s) against a live server: runs web/live.js in Node with a DOM stub,
// presses random keys, then prints the page's stats. Joining restarts the room's level.
//   node live/probe.mjs <host[:port]> [client=web/live.js] [udp|tcp] [seconds=15] [extraDelayMs=0] [extraJitterMs=0] [seed=1]
//   OVR='{"delayMarginMs":4}' node live/probe.mjs ...   # client config overrides (experiments)
// Run two at once to measure input delay, smoothing buffer and corrections with active players.
import { RTCPeerConnection } from 'node-datachannel/polyfill';
const [, , url, file = 'web/live.js', transport = 'udp', seconds = '15', xdelay = '0', xjitter = '0', seed = '1'] = process.argv;
const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
const vals = { transport, xdelay, xjitter, mode: 'delay', delay: 'auto', buf: 'auto', bots: '0' };
const els = {};
const el = (id) => (els[id] ??= { id, value: vals[id] ?? '', checked: id === 'tween', width: 960, height: 400, innerHTML: '', textContent: '', getContext: () => ctx });
globalThis.document = { getElementById: el };
globalThis.location = { protocol: 'http:', host: url };
globalThis.RTCPeerConnection = RTCPeerConnection;
const handlers = {};
globalThis.addEventListener = (n, f) => (handlers[n] = f);
globalThis.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16.7);
globalThis.NETCODE_CLIENT_OVERRIDES = JSON.parse(process.env.OVR ?? '{}');
await import(new URL('../' + file, import.meta.url).href);
let s = Number(seed), down = null;
const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp'];
setInterval(() => {
  if (down) handlers.keyup({ code: down, target: {} });
  down = keys[Math.floor(rnd() * 3)];
  handlers.keydown({ code: down, target: {}, preventDefault() {} });
}, 150 + 200 * rnd());
setTimeout(() => {
  console.log(`--- ${file} ${transport}`);
  console.log(els.stats.textContent.split('\n').slice(1, 4).join('\n'));
  process.exit(0);
}, Number(seconds) * 1000);
