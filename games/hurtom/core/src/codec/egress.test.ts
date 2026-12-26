// The egress test (#69; engineering.md → Netcode: at most 0.5 GB per 8-player room-hour). Eight
// scripted bots play 60 s on a test level at the 256 Hz tick; every second tick (128 Hz, the
// owner's decision of 2026-12-13 on #69) each client gets a snapshot (a delta against the snapshot it
// acknowledged), every display frame each client sends its inputs. Bytes are counted per channel,
// projected to a room-hour with the estimated transport headers, printed (and written to the CI job
// summary), checked against the budget (wire bytes, headers included) and compared
// with `egress-baseline.json`: a change that moves them by more than 5% either way fails until the
// baseline is updated in the same PR, which states the change.
//
// The run plays plates and gates (#70): test-steps has a plate by the spawn points whose gate hangs
// over the steps, so the snapshots carry objects that change.
//
// Counted: the game's own payload (state codec and input codec) and an estimate of the transport's
// per-packet headers (research 001). Not here: the sync-realtime framing around the payload (tick,
// acks, relayed inputs); the room's total on the wire with it is games/hurtom/definition's
// wire-total test.
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { INPUT } from "../input.ts";
import type { Level } from "../level.ts";
import { levelById } from "../levels/index.ts";
import { type HurtomState, TICK_HZ, initState, step } from "../sim.ts";
import { MAX_SEATS } from "../world.ts";
import { encodeInputs } from "./input.ts";
import { encodeKeyframe, encodeSnapshot } from "./snapshot.ts";

const SECONDS = 60;
const TICKS = SECONDS * TICK_HZ;
const DISPLAY_HZ = 60;
/** The budget: bytes per 8-player room-hour (engineering.md → Netcode). */
const BUDGET = 0.5e9;
/** A WebRTC DataChannel packet's headers: IP, UDP, DTLS, SCTP, AES-GCM (research 001 → per-packet header overhead). */
const HEADER_BYTES = 93;
/** A snapshot every this many ticks: 128 Hz (owner, 2026-12-13; ADR-0005 → Snapshots allows it). */
const SNAPSHOT_EVERY = 2;
const SNAPSHOT_HZ = TICK_HZ / SNAPSHOT_EVERY;
/**
 * Snapshot deltas, in ticks back: against the previous snapshot (a reliable transport) and against
 * the one acknowledged a round trip earlier (≈ 50 ms; 14 ticks, the nearest snapshot at or past it).
 */
const ACK_LAGS = [SNAPSHOT_EVERY, 14] as const;
/** How far a channel may drift from the baseline, either way, before the baseline must be updated. */
const DRIFT_ALLOWED = 0.05;
const BASELINE = resolve(import.meta.dirname, "../../egress-baseline.json");

interface Baseline {
  /** Mean snapshot payload bytes per client per tick, by ack lag in ticks. */
  readonly snapshotBytesPerTick: Readonly<Record<string, number>>;
  /** Mean input payload bytes per client per display frame. */
  readonly inputBytesPerFrame: number;
}

/** A small seeded generator (an LCG), so the run is the same on every machine. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
    return s / 2 ** 32;
  };
}

/** One bot's input for every tick: it runs, jumps, taps jump, stands or turns around, keeping each choice for 1/8 to 1/2 s. */
function botInputs(seed: number, ticks: number): number[] {
  const behaviours = [INPUT.right, INPUT.right | INPUT.jump, INPUT.left, INPUT.left | INPUT.jump, INPUT.jump, 0];
  const random = lcg(seed);
  const out: number[] = [];
  while (out.length < ticks) {
    const held = behaviours[Math.floor(random() * behaviours.length)] ?? 0;
    const hold = 32 + Math.floor(random() * 96);
    for (let i = 0; i < hold && out.length < ticks; i++) out.push(held);
  }
  return out;
}

function testSteps(): Level {
  const level = levelById("test-steps");
  if (level === undefined) throw new Error("test-steps level missing");
  return level;
}

/** The item at `i`; throws when there is none (a broken test). */
function nth<T>(list: readonly T[], i: number): T {
  const item = list[i];
  if (item === undefined) throw new Error(`no item ${i}`);
  return item;
}

function measure(): {
  snapshot: Record<string, number>;
  snapshotMax: Record<string, number>;
  input: number;
  keyframe: number;
  objects: { kinds: string[]; rose: boolean[]; fell: boolean[] };
} {
  const level = testSteps();
  const bots = Array.from({ length: MAX_SEATS }, (_, seat) => botInputs(seat + 1, TICKS));
  let state = initState(level, MAX_SEATS);
  const states: HurtomState[] = [state];
  for (let t = 0; t < TICKS; t++) {
    state = step(
      level,
      state,
      bots.map((bot) => bot[t] ?? 0),
    );
    states.push(state);
  }
  // Which objects' values rose and fell during the run (a plate on and off, a gate opening and closing).
  const kinds = level.objects.map((o) => o.kind);
  const rose = kinds.map((_, i) =>
    states.some((s, t) => t > 0 && (s.objects[i] ?? 0) > (nth(states, t - 1).objects[i] ?? 0)),
  );
  const fell = kinds.map((_, i) =>
    states.some((s, t) => t > 0 && (s.objects[i] ?? 0) < (nth(states, t - 1).objects[i] ?? 0)),
  );

  const snapshot: Record<string, number> = {};
  const snapshotMax: Record<string, number> = {};
  for (const lag of ACK_LAGS) {
    let total = 0;
    let largest = 0;
    let count = 0;
    for (let t = SNAPSHOT_EVERY; t <= TICKS; t += SNAPSHOT_EVERY) {
      const bytes = encodeSnapshot(nth(states, t), nth(states, Math.max(0, t - lag))).length;
      total += bytes;
      largest = Math.max(largest, bytes);
      count++;
    }
    snapshot[lag] = total / count;
    snapshotMax[lag] = largest;
  }

  // One input message per display frame per client, with the ticks since the frame before.
  let inputBytes = 0;
  let frames = 0;
  for (let f = 0, first = 1; first <= TICKS; f++) {
    const last = Math.min(TICKS, Math.floor(((f + 1) * TICK_HZ) / DISPLAY_HZ));
    if (last < first) continue;
    for (let seat = 0; seat < MAX_SEATS; seat++) {
      const held = nth(bots, seat).slice(first - 1, last);
      inputBytes += encodeInputs({ firstTick: first, inputs: held }).length;
    }
    frames++;
    first = last + 1;
  }
  return {
    snapshot,
    snapshotMax,
    input: inputBytes / (frames * MAX_SEATS),
    keyframe: encodeKeyframe(state).length,
    objects: { kinds, rose, fell },
  };
}

/** Bytes per 8-player room-hour for a per-client figure sent `perSecond` times a second. */
const perRoomHour = (bytes: number, perSecond: number): number => bytes * perSecond * MAX_SEATS * 3_600;
const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(3)} GB`;
const change = (now: number, before: number): string =>
  `${now >= before ? "+" : ""}${(((now - before) / before) * 100).toFixed(1)}%`;

describe("egress: 8 bots, 60 s on test-steps, 256 Hz ticks, 128 Hz snapshots", () => {
  const result = measure();
  const baseline: Baseline = JSON.parse(readFileSync(BASELINE, "utf8"));

  it("projects snapshots with their headers under 0.5 GB per room-hour and prints the figures", () => {
    const lines = [
      `| Channel | Bytes per message (mean, max) | Against egress-baseline.json | Per 8-player room-hour |`,
      `|---|---|---|---|`,
      ...ACK_LAGS.map((lag) => {
        const bytes = result.snapshot[lag] ?? 0;
        const before = baseline.snapshotBytesPerTick[lag] ?? bytes;
        return `| Snapshots, delta ${lag} ticks back (server → client) | ${bytes.toFixed(2)}, ${result.snapshotMax[lag]} | ${change(bytes, before)} | ${gb(perRoomHour(bytes, SNAPSHOT_HZ))} |`;
      }),
      `| Inputs, one message per ${DISPLAY_HZ} Hz frame (client → server) | ${result.input.toFixed(2)} | ${change(result.input, baseline.inputBytesPerFrame)} | ${gb(perRoomHour(result.input, DISPLAY_HZ))} |`,
      `| Keyframe (on connect) | ${result.keyframe} | | |`,
      `| Transport headers, ${HEADER_BYTES} B per snapshot packet (estimate) | ${HEADER_BYTES} | | ${gb(perRoomHour(HEADER_BYTES, SNAPSHOT_HZ))} |`,
      ...ACK_LAGS.map(
        (lag) =>
          `| **Server → clients on the wire**, delta ${lag} ticks back, headers included | | | **${gb(perRoomHour((result.snapshot[lag] ?? 0) + HEADER_BYTES, SNAPSHOT_HZ))}** |`,
      ),
    ];
    const report = [
      `### Hurtom egress (#69)`,
      "",
      ...lines,
      "",
      `Budget: 0.5 GB per 8-player room-hour, server → clients on the wire, headers included; snapshots at ${SNAPSHOT_HZ} Hz. The sync kit's framing is not counted here: games/hurtom/definition's wire-total test counts the room's total on the wire.`,
      "",
    ].join("\n");
    console.log(report);
    const summary = process.env["GITHUB_STEP_SUMMARY"];
    if (summary !== undefined) appendFileSync(summary, `${report}\n`);

    for (const lag of ACK_LAGS)
      expect(perRoomHour((result.snapshot[lag] ?? Infinity) + HEADER_BYTES, SNAPSHOT_HZ)).toBeLessThanOrEqual(BUDGET);
  });

  it("plays plates and gates: the plate by the spawn points turns on and off, its gate opens and closes (#70)", () => {
    const { kinds, rose, fell } = result.objects;
    const moved = kinds.map(
      (kind, i) => `${kind} ${rose[i] === true ? "rose" : "-"} ${fell[i] === true ? "fell" : "-"}`,
    );
    // test-steps: p1, g1 (beyond the gate as high as the view), p2 by the spawn points and its gate g2.
    expect(moved.slice(2)).toEqual(["plate rose fell", "gate rose fell"]);
  });

  it("stays within 5% of the committed baseline on every channel", () => {
    const channels: [string, number | undefined, number | undefined][] = [
      ...ACK_LAGS.map((lag): [string, number | undefined, number | undefined] => [
        `snapshots ${lag} tick(s) back`,
        result.snapshot[lag],
        baseline.snapshotBytesPerTick[lag],
      ]),
      ["inputs", result.input, baseline.inputBytesPerFrame],
    ];
    // Growth fails so a PR states it; a drop fails too, so a stale baseline cannot hide later growth.
    const off = channels
      .filter(
        ([, now, before]) =>
          now === undefined || before === undefined || Math.abs(now - before) > before * DRIFT_ALLOWED,
      )
      .map(([name, now, before]) => `${name}: ${now} bytes, baseline ${before}`);
    expect(off, "update egress-baseline.json and state the change in the PR").toEqual([]);
  });
});
