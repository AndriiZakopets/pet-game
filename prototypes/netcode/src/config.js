// Every netcode tunable in one place. The browser demo uses these defaults (the UI
// overrides some). The live server reads overrides from the environment as
// NETCODE_<SNAKE_CASE_NAME>, e.g. NETCODE_TICK_HZ=128 NETCODE_SNAPSHOT_EVERY=2, and
// sends the result to every client on connect, so both sides always agree.

export const DEFAULTS = Object.freeze({
  // Simulation
  tickHz: 60, // fixed tick rate (60, 64, 128, 256); physics is defined per second
  snapshotEvery: 1, // server sends a snapshot every N ticks

  // Server input handling
  inputBuffer: 1, // queued modes: inputs buffered per player before applying
  idleAfterMs: 100, // a player without inputs repeats the last one this long, then idles
  shedAfterMs: 500, // queued modes: input queue above target this long -> drop oldest

  // Client: input delay mode
  inputDelay: 'auto', // 'auto' (≈ RTT), 'min+1', or a number of ticks
  delayCapMs: 100, // 'auto' never exceeds this; beyond it the rest is predicted
  delayMarginMs: 0, // added to auto D: a margin for other players' inputs (each ms here can save the smoothing buffer more than it costs)
  delayDownAfterMs: 0, // >0: D goes up at once but down only after the lower value held this long (costs ≈1 tick of lag; off by default)

  // Client: smoothing (client-only, costs a few ticks of display delay when the network is bad)
  smoothBuffer: 'auto', // ticks the picture is drawn behind: 'auto' (adapts to late data), or a number
  smoothBufferMaxMs: 50, // cap for the 'auto' buffer
  smoothCorrectionsMs: -(1000 / 60) / Math.log(0.85), // ≈ 103 ms: a correction fades out with this time constant instead of jumping (= 0.85 per tick at 60 Hz)
  interpSnapshots: 3, // interpolation modes: snapshots behind, or 'auto' (adaptive jitter buffer)

  // Client: misc
  freezeMs: 250, // no snapshots this long -> "reconnecting"
  redundantMs: 133, // over UDP every input message repeats the inputs of the last N ms

  // Live server only
  port: 5190, // 8080 is often taken (Steam); the cloud VM uses 80
  host: '0.0.0.0',
  udpPortMin: 40000, // WebRTC (UDP) port range, must be open in the firewall
  udpPortMax: 40099,
  stunUrl: 'stun:stun.l.google.com:19302', // lets the server learn its public IP behind cloud NAT
  bots: 0, // bot players in the live room
  spinMs: 0, // live server: busy-wait this long before each tick for sub-ms timing. 0 = sleep only (≤ ~1 ms late). Spinning burns CPU: on a shared-core VM (e2-small) it exhausts burst credits and the VM gets throttled (ticks 10–150 ms late)
});

const snake = (k) => k.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase();

/** Pure: defaults overridden by NETCODE_* variables. Numbers stay numbers. */
export function loadConfig(env = {}) {
  const out = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    const raw = env[`NETCODE_${snake(key)}`];
    if (raw === undefined || raw === '') continue;
    out[key] = typeof DEFAULTS[key] === 'number' || /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
    if (Number.isNaN(out[key])) throw new Error(`NETCODE_${snake(key)}: not a number: ${raw}`);
  }
  return out;
}

/** The env variable name for a config key (for docs and error messages). */
export const envName = (key) => `NETCODE_${snake(key)}`;
