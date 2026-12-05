// Simulated network link with artificial latency, jitter and packet loss.
//
// transport 'tcp' — WebSocket: reliable and in order. A lost packet is
//   retransmitted (modelled as fast retransmit: one RTT plus three send
//   intervals later) and everything behind it waits: head-of-line blocking.
// transport 'udp' — WebRTC DataChannel (unordered, no retransmits) or
//   WebTransport datagrams: a lost packet is gone, jitter may reorder,
//   nothing waits for anything else.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Per-message header overhead estimates (bytes).
// TCP: IPv4 20 + TCP 32 + TLS record 22 + WebSocket 2 (down) / 6 (up, masked).
// UDP: IPv4 20 + UDP 8 + DTLS/QUIC header+tag ≈ 30 + SCTP/DATAGRAM framing ≈ 12–28. Estimates.
export const OVERHEAD = { tcp: { down: 76, up: 80 }, udp: { down: 75, up: 75 } };

export class Link {
  /**
   * @param cfg mutable {rttMs, jitterMs, lossPct, transport}; one direction gets rttMs/2
   * @param dir 'up' | 'down'
   */
  constructor(cfg, rng, dir) {
    this.cfg = cfg;
    this.rng = rng;
    this.dir = dir;
    this.queue = [];
    this.lastAt = 0;
    this.lastSendAt = 0;
    this.sendInterval = 16.7;
    this.bytes = 0;
    this.messages = 0;
    this.lost = 0;
  }

  send(now, msg, payloadBytes) {
    const cfg = this.cfg;
    const transport = cfg.transport ?? 'tcp';
    if (now > this.lastSendAt) {
      this.sendInterval = this.sendInterval * 0.9 + (now - this.lastSendAt) * 0.1;
      this.lastSendAt = now;
    }
    this.bytes += payloadBytes + OVERHEAD[transport][this.dir];
    this.messages++;
    let at = now + cfg.rttMs / 2 + this.rng() * (cfg.jitterMs ?? 0);
    const lost = this.rng() * 100 < (cfg.lossPct ?? 0);
    if (lost) this.lost++;
    if (transport === 'udp') {
      if (lost) return;
      this.insert({ at, msg });
      return;
    }
    if (lost) at += Math.max(cfg.rttMs, 10) + 3 * this.sendInterval; // retransmission
    at = Math.max(at, this.lastAt); // in order: wait for everything sent before
    this.lastAt = at;
    this.insert({ at, msg });
  }

  insert(item) {
    let i = this.queue.length;
    while (i > 0 && this.queue[i - 1].at > item.at) i--;
    this.queue.splice(i, 0, item);
  }

  receive(now) {
    const out = [];
    while (this.queue.length && this.queue[0].at <= now + 1e-9) {
      const { msg, at } = this.queue.shift();
      out.push(msg);
      this.onDeliver?.(msg, at);
    }
    return out;
  }
}
