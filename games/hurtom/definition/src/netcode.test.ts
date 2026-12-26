// Hurtom's whole delta path through the `sync-realtime` kit (#74; hurtom is the first game with a
// delta codec): the real server shell and real clients, joined in memory with a 50 ms round trip,
// on fake timers. Two channels: the WebSocket (reliable and ordered) and the WebRTC DataChannel
// (unreliable and unordered: here a fifth of the snapshots are lost and the rest arrive up to
// 30 ms late, out of order). On each, players join, a spectator watches, a player reconnects and a
// corrupted delta is recovered from with a keyframe; every client's latest snapshot must decode to
// the server's state at that tick, hash for hash. The e2e (`apps/web/e2e/hurtom.spec.ts`) runs the
// same path in browsers, over a real DataChannel in Chromium.
import { type HurtomState, INPUT, hashState, inPlay } from "@pet-game/hurtom-core";
import {
  DEFAULT_REALTIME_CONFIG,
  type RealtimeGame,
  decodeGameMessage,
  encodeGameMessage,
} from "@pet-game/sync-realtime";
import { RealtimeClient } from "@pet-game/sync-realtime/client";
import { type GameConnection, type RealtimeRoom, startRealtimeRoom } from "@pet-game/sync-realtime/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hurtomGame } from "./index.ts";

const ONE_WAY_MS = 25;
const FRAME_MS = 1_000 / 60;

interface Channel {
  readonly name: string;
  /** Whether a snapshot is lost on the way. */
  readonly lost: (next: () => number) => boolean;
  /** Extra delay of a snapshot, in ms. */
  readonly jitter: (next: () => number) => number;
}

const CHANNELS: readonly Channel[] = [
  { name: "the WebSocket (reliable, ordered)", lost: () => false, jitter: () => 0 },
  { name: "the WebRTC DataChannel (lossy, unordered)", lost: (next) => next() < 0.2, jitter: (next) => next() * 30 },
];

interface Peer {
  readonly connection: GameConnection;
  readonly seat: number | null;
  readonly client: RealtimeClient<HurtomState>;
  buttons: number;
  connected: boolean;
  /** Replace the next delta's bytes with garbage (a corrupted packet). */
  corruptNext: boolean;
  /** Ticks of the snapshots sent to this peer, keyframes and deltas. */
  readonly keyframes: number[];
  readonly deltas: number[];
}

/** A deterministic generator (mulberry32). */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A room of hurtom on the kit's server shell, with in-memory clients on `channel`. */
function harness(channel: Channel) {
  const next = random(74);
  /** The server's state hash after each tick, to check what the clients decode. */
  const serverHashes = new Map<number, number>();
  const recorded: RealtimeGame<HurtomState> = {
    ...hurtomGame,
    step: (state, inputs) => {
      const after = hurtomGame.step(state, inputs);
      serverHashes.set(after.tick, hashState(after));
      return after;
    },
  };
  const peers: Peer[] = [];
  const room: RealtimeRoom<HurtomState> = startRealtimeRoom({
    game: recorded,
    config: DEFAULT_REALTIME_CONFIG,
    now: () => Date.now(),
    sendEach: (encode) => {
      for (const peer of peers) {
        if (!peer.connected) continue;
        let bytes = encode(peer.connection);
        if (bytes === null) continue;
        const message = decodeGameMessage(bytes, 2);
        if (message?.type !== "snapshot") continue;
        if (message.base === undefined) peer.keyframes.push(message.tick);
        else {
          peer.deltas.push(message.tick);
          if (peer.corruptNext) {
            peer.corruptNext = false;
            bytes = encodeGameMessage({ ...message, state: new Uint8Array([0x03, 0xff, 0xff]) }, 2);
          }
        }
        if (channel.lost(next)) continue;
        const delivered = bytes;
        setTimeout(
          () => {
            if (peer.connected) peer.client.receive(delivered);
          },
          ONE_WAY_MS + channel.jitter(next),
        );
      }
    },
  });
  let nextId = 1;

  function join(seat: number | null): Peer {
    const connection = { id: nextId++, version: 2 };
    const peer: Peer = {
      connection,
      seat,
      buttons: 0,
      connected: true,
      corruptNext: false,
      keyframes: [],
      deltas: [],
      client: new RealtimeClient({
        game: hurtomGame,
        config: DEFAULT_REALTIME_CONFIG,
        seat,
        channelVersion: 2,
        now: () => Date.now(),
        sendSignal: () => {},
        sendReliable: (bytes) =>
          setTimeout(() => {
            if (!peer.connected) return;
            room.receive(connection, seat, bytes, (reply) =>
              setTimeout(() => {
                if (peer.connected) peer.client.receive(reply);
              }, ONE_WAY_MS),
            );
          }, ONE_WAY_MS),
      }),
    };
    peers.push(peer);
    return peer;
  }

  function drop(peer: Peer): void {
    peer.connected = false;
    peer.client.stop();
    room.disconnect(peer.connection.id);
  }

  const frames = setInterval(() => {
    for (const peer of peers) if (peer.connected) peer.client.frame(peer.buttons);
  }, FRAME_MS);

  /** Whether the peer's latest snapshot is the server's state at that tick. */
  function inSync(peer: Peer): boolean {
    const latest = peer.client.latest;
    return latest !== null && serverHashes.get(latest.tick) === hashState(latest.state);
  }

  return {
    room,
    join,
    drop,
    inSync,
    run: (ms: number) => vi.advanceTimersByTime(ms),
    stop: () => {
      clearInterval(frames);
      room.stop();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe.each(CHANNELS)("hurtom's delta snapshots over $name", (channel) => {
  it("joins two players and a spectator: a keyframe each, then deltas they decode to the server's state", () => {
    const h = harness(channel);
    const host = h.join(0);
    const guest = h.join(1);
    h.room.setSeats([0, 1]);
    const watcher = h.join(null);
    host.buttons = INPUT.right;
    guest.buttons = INPUT.jump;
    h.run(3_000);
    for (const peer of [host, guest, watcher]) {
      expect(peer.client.status).toBe("playing");
      expect(peer.keyframes.length).toBeGreaterThan(0);
      // Keyframes only until its first acknowledgement, which waits for the clock's first pong:
      // two round trips, about 26 snapshots at 128 Hz; 250 ms of them at most.
      expect(peer.keyframes.length).toBeLessThanOrEqual(32);
      expect(peer.deltas.length).toBeGreaterThan(300);
      expect(h.inSync(peer)).toBe(true);
    }
    // Each player controls its own character: the host ran right, the guest stayed on its spawn column.
    const state = h.room.current().state;
    const start = hurtomGame.addPlayer(hurtomGame.addPlayer(hurtomGame.initialState(), 0), 1);
    expect(state.seats[0]?.x).toBeGreaterThan(start.seats[0]?.x ?? Infinity);
    expect(state.seats[1]?.x).toBe(start.seats[1]?.x);
    h.stop();
  });

  it("gives a reconnecting player a keyframe and the same character, while the other plays on", () => {
    const h = harness(channel);
    const host = h.join(0);
    const guest = h.join(1);
    h.room.setSeats([0, 1]);
    guest.buttons = INPUT.right;
    h.run(1_000);
    h.drop(guest);
    // The seat is held (the room server keeps it seated), so the character waits where it was.
    h.run(500);
    const held = h.room.current().state.seats[1];
    const back = h.join(1);
    back.buttons = INPUT.left;
    h.run(2_000);
    expect(back.keyframes[0]).toBeLessThan(back.deltas[0] ?? 0);
    expect(back.client.status).toBe("playing");
    expect(h.inSync(back)).toBe(true);
    expect(h.inSync(host)).toBe(true);
    const seat = h.room.current().state.seats[1];
    expect(seat !== undefined && inPlay(seat)).toBe(true);
    expect(seat?.respawns).toBe(0);
    // It moves the same body, from where it was held, back to the left.
    expect(seat?.x).toBeLessThan(held?.x ?? -Infinity);
    h.stop();
  });

  it("recovers from a delta it cannot read with a keyframe, by itself", () => {
    const h = harness(channel);
    const host = h.join(0);
    h.join(1);
    h.room.setSeats([0, 1]);
    host.buttons = INPUT.right;
    h.run(1_000);
    const before = host.keyframes.length;
    // Corrupt deltas until one gets through the lossy channel.
    for (let i = 0; i < 20 && host.keyframes.length === before; i++) {
      host.corruptNext = true;
      h.run(100);
    }
    h.run(1_000);
    expect(host.keyframes.length).toBeGreaterThan(before);
    expect(host.client.status).toBe("playing");
    expect(h.inSync(host)).toBe(true);
    expect(host.deltas.at(-1)).toBeGreaterThan(host.keyframes.at(-1) ?? Infinity);
    h.stop();
  });
});
