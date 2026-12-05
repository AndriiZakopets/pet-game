// Binary wire format for snapshots and inputs, used to measure bandwidth and to
// prove the client can resimulate from exactly what crosses the wire.
//
// Snapshot message: { tick, bodies, ack: {id: seq}, bits: {id: buttons} }
//   full  : header + every body with every field (exact integers, no quantization:
//           the client resimulates from it, so it must match the server bit for bit)
//   delta : header + only bodies that changed, each with a field mask
//           (safe against the previous snapshot because WebSocket is reliable+ordered)

import { KIND } from './sim.js';

const T_FULL = 1;
const T_DELTA = 2;
export const INPUT_BYTES = 1 + 4 + 1; // type, seq u32, buttons u8

// Per-message transport overhead estimates live in net.js (OVERHEAD).

const F = { X: 1, Y: 2, VX: 4, VY: 8, GROUND: 16, FLAGS: 32, BITS: 64, ACK: 128, TIMERS: 256 };

function flagsOf(b) {
  return (b.grounded ? 1 : 0) | (b.jumpHeld ? 2 : 0) | (b.kind === KIND.CRATE ? 4 : 0);
}

class Writer {
  constructor(size) {
    this.buf = new ArrayBuffer(size);
    this.v = new DataView(this.buf);
    this.o = 0;
  }
  u8(n) { this.v.setUint8(this.o, n); this.o += 1; }
  u16(n) { this.v.setUint16(this.o, n); this.o += 2; }
  i16(n) { this.v.setInt16(this.o, n); this.o += 2; }
  u32(n) { this.v.setUint32(this.o, n); this.o += 4; }
  i32(n) { this.v.setInt32(this.o, n); this.o += 4; }
  bytes() { return new Uint8Array(this.buf, 0, this.o); }
}

class Reader {
  constructor(bytes) {
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.o = 0;
  }
  u8() { const n = this.v.getUint8(this.o); this.o += 1; return n; }
  u16() { const n = this.v.getUint16(this.o); this.o += 2; return n; }
  i16() { const n = this.v.getInt16(this.o); this.o += 2; return n; }
  u32() { const n = this.v.getUint32(this.o); this.o += 4; return n; }
  i32() { const n = this.v.getInt32(this.o); this.o += 4; return n; }
}

const groundOut = (g) => (g < 0 ? 255 : g);
const groundIn = (g) => (g === 255 ? -1 : g);

export function encodeFull(msg) {
  const w = new Writer(8 + msg.bodies.length * 32);
  w.u8(T_FULL);
  w.u32(msg.tick);
  w.u8(msg.bodies.length);
  for (const b of msg.bodies) {
    w.u8(b.id);
    w.u8(flagsOf(b));
    w.i32(b.x);
    w.i32(b.y);
    w.i16(b.vx);
    w.i16(b.vy);
    w.u8(groundOut(b.ground));
    if (b.kind === KIND.PLAYER) {
      w.u8(msg.bits[b.id] ?? 0);
      w.u32(msg.ack[b.id] ?? 0);
      w.u8(b.coyote);
      w.u8(b.jumpBuf);
    }
  }
  return w.bytes();
}

/** `sizes` gives each body's w/h, which never change and are not sent. */
export function decodeFull(bytes, sizes) {
  const r = new Reader(bytes);
  if (r.u8() !== T_FULL) throw new Error('not a full snapshot');
  const tick = r.u32();
  const n = r.u8();
  const bodies = [];
  const ack = {};
  const bits = {};
  for (let i = 0; i < n; i++) {
    const id = r.u8();
    const flags = r.u8();
    const kind = flags & 4 ? KIND.CRATE : KIND.PLAYER;
    const b = {
      id,
      kind,
      x: r.i32(),
      y: r.i32(),
      w: sizes[id].w,
      h: sizes[id].h,
      vx: r.i16(),
      vy: r.i16(),
      grounded: (flags & 1) !== 0,
      ground: 0,
      jumpHeld: (flags & 2) !== 0,
      coyote: 0,
      jumpBuf: 0,
    };
    b.ground = groundIn(r.u8());
    if (kind === KIND.PLAYER) {
      bits[id] = r.u8();
      ack[id] = r.u32();
      b.coyote = r.u8();
      b.jumpBuf = r.u8();
    }
    bodies.push(b);
  }
  return { tick, bodies, ack, bits };
}

export function encodeDelta(prev, msg) {
  const w = new Writer(8 + msg.bodies.length * 37);
  w.u8(T_DELTA);
  w.u32(msg.tick);
  const countAt = w.o;
  w.u8(0);
  let count = 0;
  const prevById = new Map(prev.bodies.map((b) => [b.id, b]));
  for (const b of msg.bodies) {
    const p = prevById.get(b.id);
    let mask = 0;
    if (!p || p.x !== b.x) mask |= F.X;
    if (!p || p.y !== b.y) mask |= F.Y;
    if (!p || p.vx !== b.vx) mask |= F.VX;
    if (!p || p.vy !== b.vy) mask |= F.VY;
    if (!p || p.ground !== b.ground) mask |= F.GROUND;
    if (!p || flagsOf(p) !== flagsOf(b)) mask |= F.FLAGS;
    if (!p || p.coyote !== b.coyote || p.jumpBuf !== b.jumpBuf) mask |= F.TIMERS;
    if (b.kind === KIND.PLAYER) {
      if ((prev.bits[b.id] ?? 0) !== (msg.bits[b.id] ?? 0)) mask |= F.BITS;
      if ((prev.ack[b.id] ?? 0) !== (msg.ack[b.id] ?? 0)) mask |= F.ACK;
    }
    if (mask === 0) continue;
    count++;
    w.u8(b.id);
    w.u16(mask);
    if (mask & F.X) w.i32(b.x);
    if (mask & F.Y) w.i32(b.y);
    if (mask & F.VX) w.i16(b.vx);
    if (mask & F.VY) w.i16(b.vy);
    if (mask & F.GROUND) w.u8(groundOut(b.ground));
    if (mask & F.FLAGS) w.u8(flagsOf(b));
    if (mask & F.BITS) w.u8(msg.bits[b.id] ?? 0);
    // ack sent as u16 difference from the previous ack (inputs arrive in order)
    if (mask & F.ACK) w.u16((msg.ack[b.id] ?? 0) - (prev.ack[b.id] ?? 0));
    if (mask & F.TIMERS) (w.u8(b.coyote), w.u8(b.jumpBuf));
  }
  w.v.setUint8(countAt, count);
  return w.bytes();
}

export function decodeDelta(prev, bytes) {
  const r = new Reader(bytes);
  if (r.u8() !== T_DELTA) throw new Error('not a delta snapshot');
  const tick = r.u32();
  const n = r.u8();
  const bodies = prev.bodies.map((b) => ({ ...b }));
  const byId = new Map(bodies.map((b) => [b.id, b]));
  const ack = { ...prev.ack };
  const bits = { ...prev.bits };
  for (let i = 0; i < n; i++) {
    const b = byId.get(r.u8());
    const mask = r.u16();
    if (mask & F.X) b.x = r.i32();
    if (mask & F.Y) b.y = r.i32();
    if (mask & F.VX) b.vx = r.i16();
    if (mask & F.VY) b.vy = r.i16();
    if (mask & F.GROUND) b.ground = groundIn(r.u8());
    if (mask & F.FLAGS) {
      const f = r.u8();
      b.grounded = (f & 1) !== 0;
      b.jumpHeld = (f & 2) !== 0;
    }
    if (mask & F.BITS) bits[b.id] = r.u8();
    if (mask & F.ACK) ack[b.id] = (ack[b.id] ?? 0) + r.u16();
    if (mask & F.TIMERS) (b.coyote = r.u8()), (b.jumpBuf = r.u8());
  }
  return { tick, bodies, ack, bits };
}

export function jsonSize(msg) {
  return new TextEncoder().encode(JSON.stringify({ t: 'snap', ...msg })).length;
}

export function sizesOf(bodies) {
  return Object.fromEntries(bodies.map((b) => [b.id, { w: b.w, h: b.h }]));
}
