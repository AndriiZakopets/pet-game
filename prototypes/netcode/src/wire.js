// Binary messages of the live prototype (real WebSocket / WebRTC). Pure functions,
// shared by the server, the browser and the tests. Every message starts with a type byte.
//
//   SNAPSHOT  server → client  [1][u16 len][full snapshot (codec.js)][u8 players]{[u8 id][u16 n]{[u32 tag][u8 bits]}}
//   INPUTS    client → server  [2][u8 kind: 1 scheduled tag, 0 sequence][u8 n]{[u32 tag|seq][u8 bits][f64 t]}
//   PING      client → server  [3][f64 client time]
//   PONG      server → client  [4][f64 client time][f64 server time]
//
// Snapshots are always full here (simple and loss-proof on both transports). The
// simulated bench measures delta encoding; this prototype measures latency.

import { encodeFull, decodeFull } from './codec.js';

export const MSG = { SNAPSHOT: 1, INPUTS: 2, PING: 3, PONG: 4 };

/** msg: {tick, bodies, ack, bits, future: {id: [[tag, bits], ...]}} */
export function encodeSnapshot(msg) {
  const full = encodeFull(msg);
  const future = Object.entries(msg.future ?? {});
  let size = 1 + 2 + full.length + 1;
  for (const [, list] of future) size += 3 + list.length * 5;
  const v = new DataView(new ArrayBuffer(size));
  const out = new Uint8Array(v.buffer);
  let o = 0;
  v.setUint8(o, MSG.SNAPSHOT);
  v.setUint16(o + 1, full.length);
  o += 3;
  out.set(full, o);
  o += full.length;
  v.setUint8(o++, future.length);
  for (const [id, list] of future) {
    v.setUint8(o, Number(id));
    v.setUint16(o + 1, list.length);
    o += 3;
    for (const [tag, bits] of list) {
      v.setUint32(o, tag);
      v.setUint8(o + 4, bits);
      o += 5;
    }
  }
  return out;
}

/** inputs: [{tag, bits, t}] (input delay mode) or [{seq, bits, t}] */
export function encodeInputs(inputs) {
  const v = new DataView(new ArrayBuffer(3 + inputs.length * 13));
  const scheduled = inputs[0]?.tag !== undefined;
  v.setUint8(0, MSG.INPUTS);
  v.setUint8(1, scheduled ? 1 : 0);
  v.setUint8(2, inputs.length);
  let o = 3;
  for (const i of inputs) {
    v.setUint32(o, scheduled ? i.tag : i.seq);
    v.setUint8(o + 4, i.bits);
    v.setFloat64(o + 5, i.t);
    o += 13;
  }
  return new Uint8Array(v.buffer);
}

export function encodePing(clientT) {
  const v = new DataView(new ArrayBuffer(9));
  v.setUint8(0, MSG.PING);
  v.setFloat64(1, clientT);
  return new Uint8Array(v.buffer);
}

export function encodePong(clientT, serverT) {
  const v = new DataView(new ArrayBuffer(17));
  v.setUint8(0, MSG.PONG);
  v.setFloat64(1, clientT);
  v.setFloat64(9, serverT);
  return new Uint8Array(v.buffer);
}

const view = (bytes) => {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return { u8, v: new DataView(u8.buffer, u8.byteOffset, u8.byteLength) };
};

/** Decode any message. `sizes` (body sizes by id, from the welcome message) is needed for snapshots. */
export function decodeMessage(bytes, sizes) {
  const { u8, v } = view(bytes);
  const type = v.getUint8(0);
  if (type === MSG.SNAPSHOT) {
    const len = v.getUint16(1);
    const snap = decodeFull(u8.subarray(3, 3 + len), sizes);
    let o = 3 + len;
    const n = v.getUint8(o++);
    snap.future = {};
    for (let p = 0; p < n; p++) {
      const id = v.getUint8(o);
      const count = v.getUint16(o + 1);
      o += 3;
      const list = [];
      for (let k = 0; k < count; k++) {
        list.push([v.getUint32(o), v.getUint8(o + 4)]);
        o += 5;
      }
      snap.future[id] = list;
    }
    return { type, snap };
  }
  if (type === MSG.INPUTS) {
    const scheduled = v.getUint8(1) === 1;
    const n = v.getUint8(2);
    const inputs = [];
    for (let k = 0, o = 3; k < n; k++, o += 13) {
      const x = v.getUint32(o);
      inputs.push(scheduled ? { tag: x, bits: v.getUint8(o + 4), t: v.getFloat64(o + 5) } : { seq: x, bits: v.getUint8(o + 4), t: v.getFloat64(o + 5) });
    }
    return { type, inputs };
  }
  if (type === MSG.PING) return { type, clientT: v.getFloat64(1) };
  if (type === MSG.PONG) return { type, clientT: v.getFloat64(1), serverT: v.getFloat64(9) };
  throw new Error(`unknown message type ${type}`);
}
