// The kit's wire-size test (#69; engineering.md → Netcode: at most 0.5 GB per 8-player room-hour,
// counted on the wire, transport headers included). Eight scripted clients play 60 s against the
// real server shell on game channel 2 with a 50 ms round trip. Every display frame each client
// sends its inputs for the input delay ahead and acknowledges the latest snapshot it got. The
// server sends each one a delta against that acknowledgement. Everything around the game's state
// is counted as it goes on the wire: the kit's framing (tick, base, each seat's applied input and
// relayed inputs), the clock pongs, and an estimate of the transport's per-packet headers.
//
// The game's own payload is a stand-in of fixed size: the first game's measured delta (32.11 B at
// a 14-tick base, PR #291) and keyframe (131 B). Its real codecs and the room total on the wire are
// #74's measurement; the baseline compared in CI is #102's. The test asserts what the kit controls
// (its framing per snapshot, keyframes only until the first acknowledgement) and prints the total
// against the budget. At 128 Hz with 8 players that total is about 0.635 GB, over the budget (the
// second test pins it): an accepted MVP exception (orchestrator, 2026-12-26, #300), free up to
// about 315 room-hours a month. #74 measures the room total with the first game's real codecs.
import { appendFileSync } from "node:fs";
import {
  DEFAULT_REALTIME_CONFIG,
  type RealtimeGame,
  decodeGameMessage,
  encodeGameMessage,
  inputDelayTicks,
} from "@pet-game/sync-realtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type GameConnection, startRealtimeRoom } from "./index.ts";

const SECONDS = 60;
const TICK_HZ = 256;
const SNAPSHOT_EVERY = 2;
const PLAYERS = 8;
const DISPLAY_HZ = 60;
const RTT_MS = 50;
/** The budget: bytes per 8-player room-hour (engineering.md → Netcode). */
const BUDGET = 0.5e9;
/** A WebRTC DataChannel packet's headers: IP, UDP, DTLS, SCTP, AES-GCM (research 001). */
const HEADER_BYTES = 93;
/** The first game's payload (PR #291): a delta against a base about a round trip back, a keyframe. */
const DELTA_BYTES = 32;
const KEYFRAME_BYTES = 131;
/** The kit's framing bound per snapshot: type, tick, base, counts (8 B), and per seat its index, applied input, span and runs (6 B). */
const MAX_FRAME_BYTES = 8 + 6 * PLAYERS;

/** A stand-in game: the state is the tick; its keyframe and delta are the first game's sizes. */
const budgetGame: RealtimeGame<number> = {
  tickHz: TICK_HZ,
  simVersion: 1,
  maxPlayers: PLAYERS,
  inputMask: 0x0f,
  snapshotEvery: SNAPSHOT_EVERY,
  initialState: () => 0,
  addPlayer: (state) => state,
  removePlayer: (state) => state,
  step: (state) => state + 1,
  encodeState: () => new Uint8Array(KEYFRAME_BYTES),
  decodeState: () => 0,
  hashState: (state) => state,
  isSafePoint: () => false,
  delta: { encode: () => new Uint8Array(DELTA_BYTES), decode: (base) => base },
};

/** A deterministic generator (mulberry32), so the run is the same every time. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface Measured {
  readonly snapshots: number;
  readonly keyframes: number;
  readonly snapshotBytes: number;
  readonly frameBytes: number;
  readonly pongs: number;
  readonly pongBytes: number;
}

function measure(): Measured {
  const oneWay = RTT_MS / 2;
  const tickMs = 1_000 / TICK_HZ;
  const delay = inputDelayTicks(RTT_MS, TICK_HZ, DEFAULT_REALTIME_CONFIG.inputDelayCapMs);
  const clients: GameConnection[] = Array.from({ length: PLAYERS }, (_, i) => ({ id: i + 1, version: 2 }));
  const latest = new Map<number, number>();
  const t0 = Date.now();
  const clock = () => Date.now() - t0;
  let snapshots = 0;
  let keyframes = 0;
  let snapshotBytes = 0;
  let frameBytes = 0;
  let pongs = 0;
  let pongBytes = 0;
  const room = startRealtimeRoom({
    game: budgetGame,
    config: { ...DEFAULT_REALTIME_CONFIG, snapshotEvery: SNAPSHOT_EVERY },
    sendEach: (encode) => {
      for (const to of clients) {
        const bytes = encode(to);
        if (bytes === null) continue;
        const message = decodeGameMessage(bytes, 2);
        if (message?.type !== "snapshot") continue;
        snapshots++;
        snapshotBytes += bytes.length;
        frameBytes += bytes.length - message.state.length;
        if (message.base === undefined) keyframes++;
        // It reaches the client half a round trip later.
        setTimeout(() => latest.set(to.id, Math.max(latest.get(to.id) ?? 0, message.tick)), oneWay);
      }
    },
    now: clock,
  });
  room.setSeats(clients.map((_, seat) => seat));
  const next = random(69);
  const held = clients.map(() => 0);
  const changeAt = clients.map(() => 0);
  const timers = clients.map((client, seat) =>
    setInterval(() => {
      const t = clock();
      // A bot holds an input for 150–650 ms, then picks another (left, right, jump, none).
      if (t >= (changeAt[seat] ?? 0)) {
        held[seat] = [0, 1, 2, 4, 5, 6][Math.floor(next() * 6)] ?? 0;
        changeAt[seat] = t + 150 + next() * 500;
      }
      const present = Math.floor(t / tickMs);
      const target = present + delay;
      const buttons = Array<number>(Math.min(34, target)).fill(held[seat] ?? 0);
      const ack = latest.get(client.id);
      const message = encodeGameMessage(
        { type: "inputs", firstTick: target - buttons.length + 1, buttons, ...(ack === undefined ? {} : { ack }) },
        2,
      );
      setTimeout(() => room.receive(client, seat, message, () => {}), oneWay);
    }, 1_000 / DISPLAY_HZ),
  );
  const pingTimers = clients.map((client) =>
    setInterval(() => {
      room.receive(client, null, encodeGameMessage({ type: "ping", clientTime: clock() }, 2), (bytes) => {
        pongs++;
        pongBytes += bytes.length;
      });
    }, DEFAULT_REALTIME_CONFIG.pingEveryMs),
  );
  vi.advanceTimersByTime(SECONDS * 1_000);
  for (const timer of [...timers, ...pingTimers]) clearInterval(timer);
  room.stop();
  return { snapshots, keyframes, snapshotBytes, frameBytes, pongs, pongBytes };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(3)} GB`;

describe("wire size: 8 clients, 60 s, 256 Hz ticks, 128 Hz snapshots, 50 ms round trip", () => {
  it("projects server → client bytes on the wire, kit framing and headers included, and prints them", () => {
    const m = measure();
    const hour = 3_600 / SECONDS;
    const perSnapshot = (bytes: number) => (bytes / m.snapshots).toFixed(2);
    const headers = (m.snapshots + m.pongs) * HEADER_BYTES;
    const total = (m.snapshotBytes + m.pongBytes + headers) * hour;
    const lines = [
      `| Part | Bytes per message (mean) | Per 8-player room-hour |`,
      `|---|---|---|`,
      `| Game payload, stand-in (${DELTA_BYTES} B delta, ${KEYFRAME_BYTES} B keyframe) | ${perSnapshot(m.snapshotBytes - m.frameBytes)} | ${gb((m.snapshotBytes - m.frameBytes) * hour)} |`,
      `| Kit framing (tick, base, seats, relayed inputs) | ${perSnapshot(m.frameBytes)} | ${gb(m.frameBytes * hour)} |`,
      `| Clock pongs | ${(m.pongBytes / Math.max(1, m.pongs)).toFixed(2)} | ${gb(m.pongBytes * hour)} |`,
      `| Transport headers, ${HEADER_BYTES} B per packet (estimate) | ${HEADER_BYTES} | ${gb(headers * hour)} |`,
      `| **Server → clients on the wire** | | **${gb(total)}** |`,
    ];
    const report = [
      `### sync-realtime wire size (#69)`,
      "",
      ...lines,
      "",
      `${m.snapshots} snapshots, ${m.keyframes} of them keyframes. Budget: 0.5 GB per 8-player room-hour.`,
      "",
    ].join("\n");
    console.log(report);
    const summary = process.env["GITHUB_STEP_SUMMARY"];
    if (summary !== undefined) appendFileSync(summary, `${report}\n`);
    // A keyframe to each client until its first acknowledgement arrives, a round trip in.
    expect(m.keyframes).toBeLessThanOrEqual(PLAYERS * 16);
    // What the kit controls: its framing stays within 8 B a snapshot plus 6 B a seat.
    expect(m.frameBytes / m.snapshots).toBeLessThanOrEqual(MAX_FRAME_BYTES);
  });

  it("states the room total against the budget: about 0.635 GB at 128 Hz with 8 players, the accepted exception", () => {
    // Pinned, not held to the budget (accepted MVP exception, #300): the transport headers alone take
    // 0.346 GB at 128 Hz, which leaves 42 B a snapshot for the game's payload and the kit's framing.
    const m = measure();
    const total = (m.snapshotBytes + m.pongBytes + (m.snapshots + m.pongs) * HEADER_BYTES) * (3_600 / SECONDS);
    expect(total).toBeGreaterThan(BUDGET);
    expect(total).toBeLessThan(0.7e9);
  });
});
