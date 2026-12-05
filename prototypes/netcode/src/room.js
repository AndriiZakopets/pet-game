// Wires a server and its clients over simulated links. Shared by the browser
// demo and the headless bench so both measure the same thing.

import { Server } from './server.js';
import { Client } from './client.js';
import { Link, mulberry32 } from './net.js';
import { BTN, TICK_MS, TICK_HZ } from './sim.js';

export function makeBot(seed) {
  const rng = mulberry32(seed);
  let bits = 0;
  let until = 0;
  return (tick) => {
    if (tick >= until) {
      const r = rng();
      bits = r < 0.4 ? BTN.LEFT : r < 0.8 ? BTN.RIGHT : 0;
      until = tick + Math.round((40 + Math.floor(rng() * 110)) * (TICK_HZ / 60)); // 0.7–2.5 s
    }
    const jump = rng() < 0.6 / TICK_HZ ? BTN.JUMP : 0; // ≈ 0.6 jumps/s
    return bits | jump;
  };
}

export class Room {
  /**
   * @param o.players [{id, rttMs, jitterMs, lossPct, transport, mode}] — net config objects are kept and may be mutated live
   */
  constructor({ players, snapshotEvery = 1, interpSnapshots = 3, smoothing = true, inputBuffer = 1, seed = 1, state = null, clientOpts = {} }) {
    this.rng = mulberry32(seed);
    this.snapshotEvery = snapshotEvery;
    this.inputBuffer = inputBuffer;
    this.now = 0;
    this.server = new Server({ playerIds: players.map((p) => p.id), snapshotEvery, inputBuffer, state });
    this.net = new Map();
    this.clients = new Map();
    for (const p of players) {
      const cfg = { rttMs: p.rttMs ?? 0, jitterMs: p.jitterMs ?? 0, lossPct: p.lossPct ?? 0, transport: p.transport ?? 'tcp' };
      this.net.set(p.id, cfg);
      const { up, down } = this.links(cfg);
      this.server.attach(p.id, up, down);
      this.clients.set(
        p.id,
        new Client({ id: p.id, up, down, mode: p.mode ?? 'hybrid', interpSnapshots, snapshotEvery, smoothing, inputDelay: p.inputDelay ?? 'auto', delayCapMs: p.delayCapMs ?? 100, ...clientOpts, ...p.client }),
      );
    }
    this.pausedUntil = 0;
  }

  links(cfg) {
    return {
      up: new Link(cfg, mulberry32(Math.floor(this.rng() * 2 ** 32)), 'up'),
      down: new Link(cfg, mulberry32(Math.floor(this.rng() * 2 ** 32)), 'down'),
    };
  }

  /** inputsFn(id, tick) -> button bits */
  tick(inputsFn) {
    this.now += TICK_MS;
    const tick = Math.round(this.now / TICK_MS);
    for (const [id, c] of this.clients) {
      const cfg = this.net.get(id);
      if (cfg.dropUntil && this.now >= cfg.dropUntil) {
        // Reconnect: fresh links, server resumes this seat from its last ack.
        cfg.dropUntil = 0;
        const { up, down } = this.links(cfg);
        const seat = this.server.clients.get(id);
        c.reconnect(up, down, seat?.ack ?? 0);
        this.server.detach(id);
        this.server.attach(id, up, down);
        if (seat) {
          const s = this.server.clients.get(id);
          s.ack = seat.ack;
          s.lastBits = 0;
        }
      }
      c.update(this.now, inputsFn(id, tick));
    }
    if (this.now >= this.pausedUntil) this.server.update(this.now);
  }

  /** Simulate a network drop for one player. */
  drop(id, ms) {
    const cfg = this.net.get(id);
    cfg.dropUntil = this.now + ms;
    // Nothing gets through while dropped: replace links with dead ones.
    const dead = { ...cfg, rttMs: 1e12, jitterMs: 0, lossPct: 0 };
    const c = this.clients.get(id);
    const { up, down } = this.links(dead);
    c.up = up;
    c.down = down;
    const seat = this.server.clients.get(id);
    if (seat) {
      seat.up = up;
      seat.down = down;
    }
  }

  /**
   * Move the room to a new server instance ("new version") using a state snapshot.
   * Returns snapshot size in bytes. `gapMs` models the time to hand the room over.
   */
  migrate(gapMs = 300) {
    const bytes = this.server.exportBytes();
    const old = this.server;
    this.server = Server.fromBytes(bytes, old.sizes, {
      playerIds: [...this.clients.keys()],
      snapshotEvery: this.snapshotEvery,
      inputBuffer: this.inputBuffer,
    });
    this.pausedUntil = this.now + gapMs;
    for (const [id, c] of this.clients) {
      const cfg = this.net.get(id);
      const { up, down } = this.links(cfg);
      this.server.attach(id, up, down);
      c.reconnect(up, down, old.clients.get(id)?.ack ?? 0);
    }
    return bytes.length;
  }
}
