// Authoritative room server (imperative shell around sim.step).
// Each tick it consumes one buffered input per player, steps the world and,
// every `snapshotEvery` ticks, broadcasts a snapshot with per-player input acks.

import { step, createState, TICK_MS } from './sim.js';
import { DEFAULTS } from './config.js';
import { encodeFull, decodeFull, encodeDelta, jsonSize, sizesOf, INPUT_BYTES } from './codec.js';

export class Server {
  constructor({ playerIds, snapshotEvery = 1, inputBuffer = 1, state = null, acks = {}, idleAfterMs = DEFAULTS.idleAfterMs, shedAfterMs = DEFAULTS.shedAfterMs }) {
    this.idleAfterMs = idleAfterMs; // a player with no inputs repeats the last one this long, then idles
    this.shedAfterMs = shedAfterMs; // queued modes: input queue above target this long -> drop the oldest
    this.state = state ?? createState(playerIds);
    this.sizes = sizesOf(this.state.bodies);
    this.snapshotEvery = snapshotEvery;
    this.inputBuffer = inputBuffer;
    this.clients = new Map();
    this.initialAcks = acks;
    this.tickTimes = [];
  }

  attach(id, up, down) {
    this.clients.set(id, {
      id,
      up,
      down,
      queue: [],
      byTag: new Map(), // delay mode: tick -> scheduled input
      started: false,
      ack: this.initialAcks[id] ?? 0,
      lastBits: 0,
      lastSent: null,
      starved: 0,
      starvedRun: 0,
      dropped: 0,
      inputDelays: [], // ms from the client creating an input to the server applying it
      bytes: { json: 0, full: 0, delta: 0, up: 0 },
      snapshots: 0,
    });
  }

  detach(id) {
    this.clients.delete(id);
  }

  update(now) {
    const inputs = {};
    for (const c of this.clients.values()) {
      for (const m of c.up.receive(now)) {
        c.bytes.up += INPUT_BYTES + (m.inputs.length - 1);
        if (m.inputs[0]?.tag !== undefined) {
          // Delay mode: inputs are scheduled for a tick ("tag"), not queued.
          c.tickMode = true;
          for (const inp of m.inputs) if (inp.tag > (c.appliedTag ?? 0) && !c.byTag.has(inp.tag)) c.byTag.set(inp.tag, inp);
          continue;
        }
        // Messages may repeat recent inputs (redundancy over UDP) and arrive out of order.
        for (const inp of m.inputs) {
          if (inp.seq <= c.ack || c.queue.some((q) => q.seq === inp.seq)) continue;
          let i = c.queue.length;
          while (i > 0 && c.queue[i - 1].seq > inp.seq) i--;
          c.queue.splice(i, 0, inp);
        }
      }
      if (c.tickMode) {
        const T = this.state.tick + 1;
        const inp = c.byTag.get(T);
        if (inp) {
          c.lastBits = inp.bits;
          c.starvedRun = 0;
          c.inputDelays.push(now - inp.t);
          if (c.inputDelays.length > 4000) c.inputDelays.shift();
        } else {
          c.starved++; // arrived too late (or never): repeat the last input
          c.starvedRun++;
          if (c.starvedRun > Math.round(this.idleAfterMs / TICK_MS)) c.lastBits = 0;
        }
        for (const tag of c.byTag.keys()) if (tag <= T) c.byTag.delete(tag);
        c.appliedTag = T;
        c.ack = T;
        inputs[c.id] = c.lastBits;
        continue;
      }
      if (!c.started && c.queue.length >= this.inputBuffer) c.started = true;
      if (c.started && c.queue.length > 0) {
        // Keep input delay from ratcheting up after stalls or losses: if the
        // queue stays above target for 0.5 s (or bursts far above it), drop the oldest.
        c.overRun = c.queue.length > this.inputBuffer + 1 ? (c.overRun ?? 0) + 1 : 0;
        while (c.queue.length > this.inputBuffer + 4 || (c.overRun > Math.round(this.shedAfterMs / TICK_MS) && c.queue.length > this.inputBuffer)) {
          c.queue.shift();
          c.dropped++;
          c.overRun = 0;
        }
        const inp = c.queue.shift();
        c.lastBits = inp.bits;
        c.ack = inp.seq;
        c.starvedRun = 0;
        c.inputDelays.push(now - inp.t);
        if (c.inputDelays.length > 4000) c.inputDelays.shift();
      } else if (c.started) {
        // No input in time: repeat the last one briefly, then stand still
        // (a disconnected player must not keep running).
        c.starved++;
        c.starvedRun++;
        if (c.starvedRun > Math.round(this.idleAfterMs / TICK_MS)) c.lastBits = 0;
      }
      inputs[c.id] = c.lastBits;
    }

    const t0 = performance.now();
    this.state = step(this.state, inputs);
    this.tickTimes.push(performance.now() - t0);
    if (this.tickTimes.length > 600) this.tickTimes.shift();

    if (this.state.tick % this.snapshotEvery === 0) this.broadcast(now);
  }

  broadcast(now) {
    const ack = {};
    const bits = {};
    for (const c of this.clients.values()) {
      ack[c.id] = c.ack;
      bits[c.id] = c.lastBits;
    }
    const msg = { tick: this.state.tick, bodies: this.state.bodies, ack, bits };
    const full = encodeFull(msg);
    // Delay mode: relay everyone's already-received future inputs with each snapshot.
    const future = {};
    let futureBytes = 0;
    for (const c of this.clients.values()) {
      if (!c.tickMode || c.byTag.size === 0) continue;
      future[c.id] = [...c.byTag.values()].sort((a, b) => a.tag - b.tag).map((i) => [i.tag, i.bits]);
      futureBytes += 5 + future[c.id].length; // id + first tag + one byte per input
    }
    for (const c of this.clients.values()) {
      const delta = c.lastSent ? encodeDelta(c.lastSent, msg) : full;
      c.bytes.full += full.length;
      c.bytes.delta += delta.length;
      c.bytes.json += jsonSize(msg);
      c.snapshots++;
      c.lastSent = msg;
      // TCP: delta against the previous snapshot is safe (reliable, in order).
      // UDP: packets can be lost, so send full snapshots (a real codec would
      // delta against the last snapshot the client acknowledged).
      const udp = c.down.cfg.transport === 'udp';
      // The client receives exactly what the binary wire carries.
      const wire = decodeFull(full, this.sizes);
      wire.future = future;
      c.down.send(now, wire, (udp ? full.length : delta.length) + futureBytes);
    }
  }

  /** Room snapshot for reconnect / moving the room to another server version. */
  exportBytes() {
    const ack = {};
    const bits = {};
    for (const c of this.clients.values()) {
      ack[c.id] = c.ack;
      bits[c.id] = c.lastBits;
    }
    return encodeFull({ tick: this.state.tick, bodies: this.state.bodies, ack, bits });
  }

  static fromBytes(bytes, sizes, opts) {
    const msg = decodeFull(bytes, sizes);
    const state = { tick: msg.tick, bodies: msg.bodies };
    return new Server({ ...opts, state, acks: msg.ack });
  }
}
