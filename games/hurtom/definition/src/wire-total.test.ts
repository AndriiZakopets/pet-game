// The room's total on the wire (#74, moved from #69; engineering.md → Netcode). Eight scripted bots
// play 60 s of `test-steps` (its plate by the spawn points opens and closes a gate, so the objects
// change) against the real `sync-realtime` server shell with hurtom's own codecs: 256 Hz ticks,
// 128 Hz snapshots, each a delta against the snapshot the client acknowledged a 50 ms round trip
// earlier. Counted as it goes on the wire, server → clients: the game's payload, the kit's framing
// (tick, base, each seat's applied and relayed inputs), the clock pongs and an estimate of the
// transport's per-packet headers (93 B, research 001).
//
// The target is 0.5 GB per 8-player room-hour. At 128 Hz the headers alone take about 0.35 GB of
// it, so the room measures about 0.62 GB: an accepted MVP exception (orchestrator, 2026-12-26,
// #300), free up to about 315 room-hours a month. The test therefore holds the total under
// `CEILING`, just above the measured figure, rather than under 0.5 GB, and compares it with
// `wire-baseline.json`: a change that moves the total or a part by more than 5% either way fails
// until the baseline is updated in the same PR, which states the change. CI prints the table, with
// the change against the baseline, in the job summary.
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { INPUT, MAX_SEATS } from "@pet-game/hurtom-core";
import {
  DEFAULT_REALTIME_CONFIG,
  decodeGameMessage,
  encodeGameMessage,
  inputDelayTicks,
} from "@pet-game/sync-realtime";
import { type GameConnection, startRealtimeRoom } from "@pet-game/sync-realtime/server";
import { describe, expect, it, vi } from "vitest";
import { SNAPSHOT_EVERY, createHurtomGame } from "./index.ts";

const SECONDS = 60;
const DISPLAY_HZ = 60;
const RTT_MS = 50;
/** The target: bytes per 8-player room-hour (engineering.md → Netcode). */
const TARGET = 0.5e9;
/** What the room may reach under the accepted exception (#300): just above its measured total. */
const CEILING = 0.65e9;
/** A WebRTC DataChannel packet's headers: IP, UDP, DTLS, SCTP, AES-GCM (research 001). */
const HEADER_BYTES = 93;
/** How far a part may drift from the baseline, either way, before the baseline must be updated. */
const DRIFT_ALLOWED = 0.05;
const BASELINE = resolve(import.meta.dirname, "../wire-baseline.json");

/** Bytes per 8-player room-hour, by part. */
interface Parts {
  readonly payload: number;
  readonly framing: number;
  readonly pongs: number;
  readonly headers: number;
  readonly total: number;
}

interface Measured extends Parts {
  readonly snapshots: number;
  readonly keyframes: number;
  readonly objectsMoved: boolean;
}

/** A deterministic generator (mulberry32), so the run is the same on every machine. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** One run on fake timers: a minute of the room in well under a second. */
function measure(): Measured {
  vi.useFakeTimers();
  try {
    return run();
  } finally {
    vi.useRealTimers();
  }
}

function run(): Measured {
  const game = createHurtomGame("test-steps");
  const oneWay = RTT_MS / 2;
  const tickMs = 1_000 / game.tickHz;
  const delay = inputDelayTicks(RTT_MS, game.tickHz, DEFAULT_REALTIME_CONFIG.inputDelayCapMs);
  const clients: GameConnection[] = Array.from({ length: MAX_SEATS }, (_, i) => ({ id: i + 1, version: 2 }));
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
    game,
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
        setTimeout(() => latest.set(to.id, Math.max(latest.get(to.id) ?? 0, message.tick)), oneWay);
      }
    },
    now: clock,
  });
  room.setSeats(clients.map((_, seat) => seat));
  const objectsAtStart = room.current().state.objects;
  let objectsMoved = false;
  const next = random(74);
  const held = clients.map(() => 0);
  const changeAt = clients.map(() => 0);
  // A bot holds an input for 150–650 ms, then picks another: run, run and jump, jump, stand.
  const behaviours = [INPUT.right, INPUT.right | INPUT.jump, INPUT.left, INPUT.left | INPUT.jump, INPUT.jump, 0];
  const timers = clients.map((client, seat) =>
    setInterval(() => {
      const t = clock();
      if (t >= (changeAt[seat] ?? 0)) {
        held[seat] = behaviours[Math.floor(next() * behaviours.length)] ?? 0;
        changeAt[seat] = t + 150 + next() * 500;
      }
      const target = Math.floor(t / tickMs) + delay;
      const buttons = Array<number>(Math.min(34, target)).fill(held[seat] ?? 0);
      const ack = latest.get(client.id);
      const message = encodeGameMessage(
        { type: "inputs", firstTick: target - buttons.length + 1, buttons, ...(ack === undefined ? {} : { ack }) },
        2,
      );
      setTimeout(() => room.receive(client, seat, message, () => {}), oneWay);
      if (room.current().state.objects.some((v, i) => v !== objectsAtStart[i])) objectsMoved = true;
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
  const hour = 3_600 / SECONDS;
  const payload = (snapshotBytes - frameBytes) * hour;
  const framing = frameBytes * hour;
  const pongTotal = pongBytes * hour;
  const headers = (snapshots + pongs) * HEADER_BYTES * hour;
  return {
    snapshots,
    keyframes,
    objectsMoved,
    payload,
    framing,
    pongs: pongTotal,
    headers,
    total: payload + framing + pongTotal + headers,
  };
}

const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(3)} GB`;
const change = (now: number, before: number | undefined): string =>
  before === undefined ? "new" : `${now >= before ? "+" : ""}${(((now - before) / before) * 100).toFixed(1)}%`;
const PARTS = ["payload", "framing", "pongs", "headers", "total"] as const;
const LABELS: Record<(typeof PARTS)[number], string> = {
  payload: "Game payload (hurtom's keyframes and deltas)",
  framing: "Kit framing (tick, base, seats, relayed inputs)",
  pongs: "Clock pongs",
  headers: `Transport headers, ${HEADER_BYTES} B per packet (estimate)`,
  total: "**Server → clients on the wire**",
};

describe("hurtom on the wire: 8 bots, 60 s on test-steps, 256 Hz ticks, 128 Hz snapshots, 50 ms round trip", () => {
  const m = measure();
  const baseline: Partial<Parts> = JSON.parse(readFileSync(BASELINE, "utf8"));

  it("projects the room total per 8-player room-hour, prints it against the baseline and holds it under the ceiling", () => {
    const report = [
      `### Hurtom on the wire (#74)`,
      "",
      `| Part | Per 8-player room-hour | Against wire-baseline.json |`,
      `|---|---|---|`,
      ...PARTS.map((part) => `| ${LABELS[part]} | ${gb(m[part])} | ${change(m[part], baseline[part])} |`),
      "",
      `${m.snapshots} snapshots, ${m.keyframes} of them keyframes. Target: ${gb(TARGET)} per 8-player room-hour; ` +
        `the room may reach ${gb(CEILING)} under the accepted exception for 128 Hz snapshots (#300).`,
      "",
    ].join("\n");
    console.log(report);
    const summary = process.env["GITHUB_STEP_SUMMARY"];
    if (summary !== undefined) appendFileSync(summary, `${report}\n`);
    expect(m.total).toBeLessThanOrEqual(CEILING);
    // Over the target, as accepted (#300): when this fails, the room fits the target again, so
    // assert the target here and drop the ceiling.
    expect(m.total).toBeGreaterThan(TARGET);
  });

  it("plays the gate by the spawn points, so the snapshots carry objects that change", () => {
    expect(m.objectsMoved).toBe(true);
  });

  it("sends keyframes only until each client's first acknowledgement", () => {
    expect(m.keyframes).toBeLessThanOrEqual(MAX_SEATS * 16);
  });

  it("stays within 5% of wire-baseline.json on every part", () => {
    // Growth fails so a PR states it; a drop fails too, so a stale baseline cannot hide later growth.
    const off = PARTS.filter((part) => {
      const before = baseline[part];
      return before === undefined || Math.abs(m[part] - before) > before * DRIFT_ALLOWED;
    }).map((part) => `${part}: ${Math.round(m[part])} bytes, baseline ${baseline[part]}`);
    expect(off, "update wire-baseline.json and state the change in the PR").toEqual([]);
  });
});
