// Client: sends inputs, predicts, reconciles with server snapshots, renders.
//
// Modes (how the client predicts / what it draws):
//   none   — no prediction: everything (including yourself) is drawn from
//            interpolated snapshots. Input delay = RTT + interpolation delay.
//   local  — predict only your own player; other bodies are frozen at the last
//            snapshot during prediction and drawn interpolated in the past.
//   all    — predict the whole world from the last snapshot (other players are
//            assumed to keep their last input) and draw the predicted world.
//   hybrid — predict the whole world (so your own physics against others is
//            right), but DRAW other players where they really were
//            (interpolated, smooth, never guessed). Bodies in contact are glued:
//            if you stand on someone you are drawn on their drawn position; if
//            someone stands on you or pushes with you they are drawn relative
//            to you. Source switches are blended so nothing pops.
//   delay  — input delay instead of interpolation ("delay-based"): your input
//            is scheduled D ticks into the future, the server relays everyone's
//            scheduled inputs early, and every client simulates the whole world
//            at the present tick with (mostly) known inputs. Nothing is drawn in
//            the past; if D covers the input's trip through the server, nothing
//            is guessed either. The price: your own input lag is D.
//            Smoothing: when other players' inputs arrive late anyway (jitter,
//            loss), the picture is drawn K ticks behind the present ('auto'
//            buffer) so the late input is already known when its tick is shown.
//   raw    — the newest server state exactly as it arrives (no smoothing).
//
// Interpolation modes with interpSnapshots 'auto' use a smooth render clock and
// an adaptive jitter buffer: the picture plays back at an even pace, just far
// enough behind the server to cover the measured jitter, and interpolates across
// lost snapshots instead of jumping.

import { step, KIND, SUB, TICK_MS } from './sim.js';
import { DEFAULTS } from './config.js';

// Per-tick factors are tuned at 60 Hz; scale them so behaviour per second is the same at any tick rate.
const perTick = (factorAt60) => factorAt60 ** (TICK_MS / (1000 / 60));
const ticksFor = (ms) => Math.max(1, Math.round(ms / TICK_MS));

const SNAP_PX = 64 * SUB; // corrections bigger than this snap instead of smoothing

export class Client {
  constructor({ id, up, down, mode = 'hybrid', interpSnapshots = 3, snapshotEvery = 1, smoothing = true, inputDelay = 'auto', delayCapMs = 100, ...rest }) {
    this.cfg = { ...DEFAULTS, ...rest };
    this.id = id;
    this.up = up;
    this.down = down;
    this.mode = mode;
    this.interpSnapshots = interpSnapshots;
    this.snapshotEvery = snapshotEvery;
    this.smoothing = smoothing;
    this.seq = 0;
    this.pending = [];
    this.snaps = [];
    this.last = null; // newest authoritative snapshot
    this.lastAt = 0;
    this.predicted = null;
    this.offsets = new Map(); // prediction-correction smoothing per body
    this.blend = new Map(); // render-source switch smoothing per body
    this.srcOf = new Map();
    this.drawn = new Map();
    this.gaps = []; // ms between consecutive fresh snapshots
    this.rideLock = null; // id of the body whose timeline I am drawn in
    this.riderLocks = new Map(); // rider id -> id of the glued body it rides
    this.lastBits = 0;
    // delay mode
    this.inputDelay = inputDelay; // ticks, 'min+1', or 'auto' (enough for remote inputs to arrive in time)
    this.delayCapMs = delayCapMs; // 'auto' never exceeds this; the rest is predicted
    this.effDelay = 0;
    this.ageMs = 0; // estimated one-way server->client delay
    this.own = []; // [{tag, bits, t}] scheduled own inputs
    this.remote = new Map(); // id -> Map(tag -> bits) scheduled inputs of others
    this.lowSince = null; // D hysteresis: when the wanted D first dropped below the current one
    this.late = []; // [{at, ticks}] how far behind their tick remote inputs arrived
    this.bufferTicks = 0; // smoothing buffer (float, slews toward its target)
    this.hist = new Map(); // tick -> simulated state (latest re-simulation)
    // interpolation modes, 'auto': smooth render clock + adaptive jitter buffer
    this.arrivals = []; // [{at, off}] off = snapshot tick time - arrival time
    this.renderTick = null;
    this.renderAt = 0;
    this.jitterBufferMs = 0;
    this.stats = newStats();
  }

  get frozen() {
    return this.last !== null && this.nowSeen - this.lastAt > this.cfg.freezeMs;
  }

  reconnect(up, down, seqFloor = 0) {
    this.up = up;
    this.down = down;
    this.pending = [];
    this.seq = Math.max(this.seq, seqFloor);
  }

  inputsFor(bits) {
    const inputs = {};
    if ((this.mode === 'all' || this.mode === 'hybrid') && this.last) Object.assign(inputs, this.last.bits);
    inputs[this.id] = bits;
    return inputs;
  }

  stepOpts() {
    return this.mode === 'local' ? { only: new Set([this.id]) } : {};
  }

  update(now, bits) {
    this.nowSeen = now;
    let fresh = null;
    const got = this.down.receive(now);
    for (const m of got) {
      if (this.snaps.some((s) => s.tick === m.tick)) continue;
      let i = this.snaps.length;
      while (i > 0 && this.snaps[i - 1].tick > m.tick) i--;
      this.snaps.splice(i, 0, m);
      if (!this.last || m.tick > this.last.tick) fresh = m;
    }
    if (this.snaps.length > 256) this.snaps.splice(0, this.snaps.length - 256);
    for (const m of got) {
      const at = m.arrivedAt ?? now; // a real client stamps arrival; the simulated rooms deliver on arrival
      this.arrivals.push({ at, off: m.tick * TICK_MS - at });
    }
    while (this.arrivals.length && this.arrivals[0].at < now - 3000) this.arrivals.shift();
    if (fresh) {
      if (this.lastAt > 0) this.gaps.push(now - this.lastAt);
      if (this.gaps.length > 4000) this.gaps.shift();
      this.lastAt = now;
      this.last = fresh;
    }

    if (this.mode === 'delay') {
      this.updateDelay(now, bits, got, fresh);
      this.decay();
      return;
    }

    this.seq++;
    this.lastBits = bits;
    this.pending.push({ seq: this.seq, bits, t: now });
    const udp = this.up.cfg.transport === 'udp';
    const inputs = udp ? this.pending.slice(-ticksFor(this.cfg.redundantMs)) : this.pending.slice(-1);
    this.up.send(now, { inputs }, 5 + inputs.length); // type, seq u32, one byte per input

    if (this.mode === 'none' || this.mode === 'raw' || !this.last) return;
    if (this.frozen) return; // reconnecting: keep the last picture, don't run ahead

    const opts = this.stepOpts();
    if (fresh) {
      const myAck = fresh.ack[this.id] ?? 0;
      this.pending = this.pending.filter((p) => p.seq > myAck);
      let s = { tick: fresh.tick, bodies: fresh.bodies };
      for (const p of this.pending) s = step(s, this.inputsFor(p.bits), opts);
      if (this.predicted) this.measure(step(this.predicted, this.inputsFor(bits), opts), s);
      this.predicted = s;
    } else if (this.predicted) {
      this.predicted = step(this.predicted, this.inputsFor(bits), opts);
    }

    this.decay();
  }

  decay() {
    for (const m of [this.offsets, this.blend]) {
      const k = m === this.offsets ? Math.exp(-TICK_MS / this.cfg.smoothCorrectionsMs) : perTick(0.85);
      for (const [id, o] of m) {
        o.x *= k;
        o.y *= k;
        if (Math.abs(o.x) < 8 && Math.abs(o.y) < 8) m.delete(id);
      }
    }
  }

  /** Delay mode: schedule own input D ticks ahead, simulate the present with known inputs. */
  updateDelay(now, bits, got, fresh) {
    const P = Math.round(now / TICK_MS); // present tick (shared timeline with the server)
    for (const m of got) {
      for (const [id, list] of Object.entries(m.future ?? {})) {
        if (Number(id) === this.id) continue;
        const map = this.remote.get(Number(id)) ?? new Map();
        this.firstSnapAt ??= now;
        for (const [tag, b] of list.sort((x, y) => x[0] - y[0])) {
          // Arrived after its tick was already simulated, and the guess (repeat the
          // previous input) was wrong: that is a visible correction the buffer could
          // have hidden. A late input equal to the guess costs nothing and is ignored.
          // (Also ignored for the first 2 s while everyone's D settles.)
          const guess = map.get(tag - 1) ?? this.last?.bits?.[id];
          if (!map.has(tag) && tag <= P && b !== guess && now - this.firstSnapAt > 2000) this.late.push({ at: now, ticks: P - tag + 1 });
          map.set(tag, b);
        }
        this.remote.set(Number(id), map);
      }
    }
    while (this.late.length && this.late[0].at < now - 3000) this.late.shift();
    if (fresh) {
      const age = (fresh.arrivedAt ?? now) - fresh.tick * TICK_MS; // one-way server->client (+ jitter)
      this.ageMs = Math.max(age, this.ageMs * perTick(0.99));
    }
    // Own input must reach the server before its tick (assume up ≈ down).
    const minD = Math.ceil(this.ageMs / TICK_MS);
    // Others' inputs must travel to the server and on to me before their tick.
    const autoD = Math.ceil((2 * this.ageMs + this.cfg.delayMarginMs) / TICK_MS);
    const want = Math.max(
      minD,
      this.inputDelay === 'auto'
        ? Math.min(autoD, Math.floor(this.delayCapMs / TICK_MS + 1e-9))
        : this.inputDelay === 'min+1'
          ? minD + 1
          : this.inputDelay,
    );
    // Hysteresis: a jitter spike raises D at once; D comes back down one tick at a
    // time once the lower value has held for a while. Every change of D shifts your
    // own timeline by a tick, so flapping D would make your own player stutter.
    if (want >= this.effDelay || this.inputDelay !== 'auto' || this.cfg.delayDownAfterMs <= 0) {
      this.effDelay = want;
      this.lowSince = null;
    } else if (this.lowSince === null) this.lowSince = now;
    else if (now - this.lowSince >= this.cfg.delayDownAfterMs) {
      this.effDelay--;
      this.lowSince = now;
    }

    // Smoothing buffer: draw far enough behind the present that late remote inputs
    // are already known when their tick is shown. Grows at once, shrinks slowly.
    const maxBuf = Math.floor(this.cfg.smoothBufferMaxMs / TICK_MS + 1e-9);
    const target =
      this.cfg.smoothBuffer === 'auto'
        ? Math.min(maxBuf, this.late.reduce((a, l) => Math.max(a, l.ticks), 0))
        : Number(this.cfg.smoothBuffer) || 0;
    // Change gently: grow by playing 25% slower, shrink by playing 5% faster.
    if (target > this.bufferTicks) this.bufferTicks = Math.min(target, this.bufferTicks + 0.25);
    else this.bufferTicks = Math.max(target, this.bufferTicks - 0.05);

    this.lastBits = bits;
    const tag = P + this.effDelay;
    while (this.own.length && this.own[this.own.length - 1].tag >= tag) this.own.pop();
    this.own.push({ tag, bits, t: now });
    if (this.own.length > 512) this.own.splice(0, this.own.length - 512);
    const udp = this.up.cfg.transport === 'udp';
    const inputs = udp ? this.own.slice(-ticksFor(this.cfg.redundantMs)) : this.own.slice(-1);
    this.up.send(now, { inputs }, 5 + inputs.length);

    if (!this.last || this.frozen) return;
    const ownByTag = new Map(this.own.map((i) => [i.tag, i.bits]));
    const known = { ...this.last.bits };
    let s = { tick: this.last.tick, bodies: this.last.bodies };
    // History for the smoothing buffer: ticks before the newest snapshot come from
    // the server itself where we have them, otherwise from the previous simulation.
    const hist = new Map();
    const oldest = P - Math.ceil(this.cfg.smoothBufferMaxMs / TICK_MS) - 2;
    for (const [k, st] of this.hist) if (k >= oldest && k < s.tick) hist.set(k, st);
    for (const snap of this.snaps) if (snap.tick >= oldest && snap.tick < s.tick) hist.set(snap.tick, { tick: snap.tick, bodies: snap.bodies });
    hist.set(s.tick, s);
    const inputsAt = new Map();
    for (let k = s.tick + 1; k <= P; k++) {
      for (const id of Object.keys(known)) {
        const n = Number(id);
        const b = n === this.id ? ownByTag.get(k) : this.remote.get(n)?.get(k);
        if (b !== undefined) known[id] = b;
      }
      inputsAt.set(k, { ...known });
      s = step(s, inputsAt.get(k));
      hist.set(k, s);
    }
    // Shown moment: the present minus the smoothing buffer (never older than the
    // snapshot), between two ticks when the buffer is changing.
    let shownT = P - this.bufferTicks;
    while (!hist.has(Math.floor(shownT))) shownT = Math.floor(shownT) + 1; // no history that far back
    const T0 = Math.floor(shownT);
    const T1 = Math.min(P, T0 + 1);
    const shown = lerpState(hist.get(T0), hist.get(T1), shownT - T0);
    // Corrections: what we would have had for T1 without the new information.
    const before = this.hist.get(T1) ?? (this.hist.get(T1 - 1) && inputsAt.has(T1) ? step(this.hist.get(T1 - 1), inputsAt.get(T1)) : null);
    if (before && this.predicted) this.measure(before, hist.get(T1));
    this.hist = hist;
    this.shownTick = shownT;
    this.predicted = shown;
    for (const map of this.remote.values()) for (const t of map.keys()) if (t < this.last.tick - ticksFor(500)) map.delete(t);
  }

  /** Compare what we were about to show with the corrected prediction. */
  measure(oldState, newState) {
    const oldById = new Map(oldState.bodies.map((b) => [b.id, b]));
    for (const b of newState.bodies) {
      const o = oldById.get(b.id);
      if (!o) continue;
      const dx = o.x - b.x;
      const dy = o.y - b.y;
      const err = Math.hypot(dx, dy) / SUB;
      if (err < 0.5) continue;
      const s = b.id === this.id ? this.stats.local : this.stats.remote;
      if (b.id === this.id || this.mode === 'all' || this.mode === 'delay') {
        s.count++;
        s.sum += err;
        s.max = Math.max(s.max, err);
        s.last = err;
      }
      if (this.smoothing && err * SUB < SNAP_PX) {
        const off = this.offsets.get(b.id) ?? { x: 0, y: 0 };
        off.x += dx;
        off.y += dy;
        this.offsets.set(b.id, off);
      } else {
        this.offsets.delete(b.id);
      }
    }
  }

  /** Bodies to draw at time `now` (sub-pixel units). */
  view(now) {
    const interp = this.interpolated(now);
    let out;
    if (this.mode === 'raw') out = (this.last?.bodies ?? []).map((b) => ({ ...b, src: 'interp' })); // newest server state as it arrives
    else if (this.mode === 'none' || !this.predicted) out = interp.map((b) => ({ ...b, src: 'interp' }));
    else if (this.mode === 'all' || this.mode === 'delay') out = this.predicted.bodies.map((b) => ({ ...this.smooth(b), src: 'pred' }));
    else if (this.mode === 'local') {
      const me = this.smooth(this.predicted.bodies.find((b) => b.id === this.id));
      out = interp.map((b) => (b.id === this.id ? { ...me, src: 'pred' } : { ...b, src: 'interp' }));
    } else out = this.hybridView(interp);
    return this.blendSources(out);
  }

  smooth(b) {
    const o = this.offsets.get(b.id);
    return o ? { ...b, x: b.x + o.x, y: b.y + o.y } : b;
  }

  hybridView(interpList) {
    const pred = new Map(this.predicted.bodies.map((b) => [b.id, b]));
    const interp = new Map(interpList.map((b) => [b.id, b]));
    const pos = new Map(); // id -> {x, y, src}
    const me = pred.get(this.id);
    const rel = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
    const place = (id, base, d, src) => pos.set(id, { x: base.x + d.x, y: base.y + d.y, src });

    // Contact is geometric (not the `ground` flag), so a carrier lifting its
    // rider through a jump still counts as carrying.
    const onTop = (a, b) =>
      Math.abs(a.y + a.h - b.y) <= SUB / 2 && a.x < b.x + b.w && a.x + a.w > b.x;

    // 1. Me: on someone else -> ride their drawn (interpolated) position.
    //    The lock keeps me in the carrier's timeline after it throws me into
    //    the air, until I land somewhere or take control with an input.
    const carrier = [...pred.values()].find((b) => b.id !== this.id && onTop(me, b) && interp.has(b.id));
    if (carrier) this.rideLock = carrier.id;
    else if (this.rideLock !== null && (me.grounded || this.lastBits !== 0 || !interp.has(this.rideLock))) this.rideLock = null;
    if (this.rideLock !== null && pred.has(this.rideLock)) {
      place(this.id, interp.get(this.rideLock), rel(me, pred.get(this.rideLock)), 'ride');
    } else {
      const m = this.smooth(me);
      pos.set(this.id, { x: m.x, y: m.y, src: 'pred' });
    }

    // 2. Bodies pushing with me (side contact chain in the predicted world) use my frame.
    const touching = (a, b) =>
      a.y < b.y + b.h && a.y + a.h > b.y && (a.x + a.w === b.x || b.x + b.w === a.x);
    const queue = [me];
    while (queue.length) {
      const a = queue.shift();
      for (const b of pred.values()) {
        if (pos.has(b.id) || !touching(a, b)) continue;
        place(b.id, pos.get(this.id), rel(b, me), 'group');
        queue.push(b);
      }
    }

    // 3. Everyone else where they really were; riders on glued bodies follow them.
    const rest = interpList
      .filter((b) => !pos.has(b.id))
      .sort((a, b) => b.y + b.h - (a.y + a.h));
    const glued = (id) => pos.has(id) && pos.get(id).src !== 'interp';
    for (const b of rest) {
      let gi = interpList.find((o) => o.id !== b.id && glued(o.id) && onTop(b, o));
      if (gi) this.riderLocks.set(b.id, gi.id);
      else if (this.riderLocks.has(b.id)) {
        // Thrown into the air by a glued body: stay glued until it lands.
        const anchor = this.riderLocks.get(b.id);
        if (!b.grounded && glued(anchor) && interp.has(anchor)) gi = interp.get(anchor);
        else this.riderLocks.delete(b.id);
      }
      if (gi) place(b.id, pos.get(gi.id), rel(b, gi), 'rider');
      else pos.set(b.id, { x: b.x, y: b.y, src: 'interp' });
    }

    return this.predicted.bodies.map((b) => {
      const p = pos.get(b.id) ?? interp.get(b.id) ?? b;
      return { ...b, x: p.x, y: p.y, src: p.src ?? 'interp' };
    });
  }

  /** When a body's draw source changes (e.g. starts riding), blend instead of popping. */
  blendSources(list) {
    return list.map((b) => {
      const prev = this.drawn.get(b.id);
      if (prev && this.srcOf.get(b.id) !== b.src) {
        const o = this.blend.get(b.id) ?? { x: 0, y: 0 };
        const raw = { x: b.x + o.x, y: b.y + o.y };
        if (Math.abs(prev.x - raw.x) < SNAP_PX && Math.abs(prev.y - raw.y) < SNAP_PX) {
          o.x += prev.x - raw.x;
          o.y += prev.y - raw.y;
          this.blend.set(b.id, o);
        }
      }
      this.srcOf.set(b.id, b.src);
      const o = this.blend.get(b.id);
      const d = o ? { ...b, x: b.x + o.x, y: b.y + o.y } : b;
      this.drawn.set(b.id, { x: d.x, y: d.y });
      return d;
    });
  }

  /** 'auto' interpolation: an even-paced render clock just far enough behind the server to cover jitter. */
  smoothRenderTick(now) {
    if (this.arrivals.length === 0) return null;
    // Fastest snapshot in the window = least delayed; slower ones are late by (fastest - their offset).
    let fastest = -Infinity;
    const offs = [];
    for (const a of this.arrivals) {
      fastest = Math.max(fastest, a.off);
      offs.push(a.off);
    }
    offs.sort((a, b) => a - b);
    const spread = fastest - offs[Math.floor(offs.length * 0.02)]; // 98% of snapshots arrive within this
    this.jitterBufferMs = Math.min(this.cfg.smoothBufferMaxMs * 4, spread + this.snapshotEvery * TICK_MS + TICK_MS);
    const target = (now + fastest - this.jitterBufferMs) / TICK_MS;
    if (this.renderTick === null || Math.abs(target - this.renderTick) > 500 / TICK_MS) {
      this.renderTick = target;
    } else {
      this.renderTick += (now - this.renderAt) / TICK_MS; // play at an even pace...
      this.renderTick += (target - this.renderTick) * (1 - perTick(0.98)); // ...and drift gently toward the target (same pace at every tick rate)
    }
    this.renderAt = now;
    return this.renderTick;
  }

  interpolated(now) {
    if (this.snaps.length === 0) return [];
    const newest = this.snaps[this.snaps.length - 1];
    const estServerTick = newest.tick + (now - this.lastAt) / TICK_MS;
    const renderTick =
      this.interpSnapshots === 'auto'
        ? this.renderAt === now && this.renderTick !== null
          ? this.renderTick
          : this.smoothRenderTick(now)
        : estServerTick - this.interpSnapshots * this.snapshotEvery;
    let a = this.snaps[0];
    let b = newest;
    for (let i = this.snaps.length - 1; i >= 0; i--) {
      if (this.snaps[i].tick <= renderTick) {
        a = this.snaps[i];
        b = this.snaps[i + 1] ?? this.snaps[i];
        break;
      }
    }
    const span = b.tick - a.tick;
    const t = span > 0 ? Math.min(1, Math.max(0, (renderTick - a.tick) / span)) : 1;
    const bById = new Map(b.bodies.map((x) => [x.id, x]));
    return a.bodies.map((ab) => {
      const bb = bById.get(ab.id) ?? ab;
      const far = Math.abs(bb.x - ab.x) > SNAP_PX || Math.abs(bb.y - ab.y) > SNAP_PX;
      if (far) return t < 0.5 ? ab : bb; // respawn: don't slide across the level
      return { ...ab, x: ab.x + (bb.x - ab.x) * t, y: ab.y + (bb.y - ab.y) * t };
    });
  }
}

/** Positions between two consecutive states (bodies that jumped far, e.g. respawned, are not slid). */
function lerpState(a, b, f) {
  if (!b || f <= 0) return a;
  const byId = new Map(b.bodies.map((x) => [x.id, x]));
  return {
    tick: a.tick,
    bodies: a.bodies.map((ab) => {
      const bb = byId.get(ab.id);
      if (!bb || Math.abs(bb.x - ab.x) > SNAP_PX || Math.abs(bb.y - ab.y) > SNAP_PX) return f < 0.5 ? ab : (bb ?? ab);
      return { ...ab, x: ab.x + (bb.x - ab.x) * f, y: ab.y + (bb.y - ab.y) * f };
    }),
  };
}

function newStats() {
  return {
    local: { count: 0, sum: 0, max: 0, last: 0 },
    remote: { count: 0, sum: 0, max: 0, last: 0 },
  };
}
