// The egress test (#69; engineering.md → Netcode: at most 0.5 GB per 8-player room-hour). Eight
// scripted bots play 60 s on a test level; every tick each client gets a snapshot (a delta against
// the state it acknowledged), every display frame each client sends its inputs. Bytes are counted
// per channel, projected to a room-hour, printed (and written to the CI job summary) and compared
// with `egress-baseline.json`: a change that moves them by more than 5% either way fails until the
// baseline is updated in the same PR, which states the change.
//
// Counted: the game's own payload (state codec and input codec). Not yet: the sync-realtime
// framing around it (tick, acks, relayed inputs), which #69's second PR moves onto these codecs,
// and the transport's per-packet headers, printed beside it as an estimate (research 001).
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
/** Snapshot deltas are taken against the previous tick (a reliable transport) and one round trip back (≈ 50 ms). */
const ACK_LAGS = [1, 13] as const;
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

  const snapshot: Record<string, number> = {};
  const snapshotMax: Record<string, number> = {};
  for (const lag of ACK_LAGS) {
    let total = 0;
    let largest = 0;
    for (let t = 1; t <= TICKS; t++) {
      const bytes = encodeSnapshot(nth(states, t), nth(states, Math.max(0, t - lag))).length;
      total += bytes;
      largest = Math.max(largest, bytes);
    }
    snapshot[lag] = total / TICKS;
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
  };
}

/** Bytes per 8-player room-hour for a per-client figure sent `perSecond` times a second. */
const perRoomHour = (bytes: number, perSecond: number): number => bytes * perSecond * MAX_SEATS * 3_600;
const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(3)} GB`;
const change = (now: number, before: number): string =>
  `${now >= before ? "+" : ""}${(((now - before) / before) * 100).toFixed(1)}%`;

describe("egress: 8 bots, 60 s on test-steps, 256 Hz ticks and snapshots", () => {
  const result = measure();
  const baseline: Baseline = JSON.parse(readFileSync(BASELINE, "utf8"));

  it("projects the game's snapshot payload under 0.5 GB per room-hour and prints the figures", () => {
    const lines = [
      `| Channel | Bytes per message (mean, max) | Against egress-baseline.json | Per 8-player room-hour |`,
      `|---|---|---|---|`,
      ...ACK_LAGS.map((lag) => {
        const bytes = result.snapshot[lag] ?? 0;
        const before = baseline.snapshotBytesPerTick[lag] ?? bytes;
        return `| Snapshots, delta ${lag} tick(s) back (server → client) | ${bytes.toFixed(2)}, ${result.snapshotMax[lag]} | ${change(bytes, before)} | ${gb(perRoomHour(bytes, TICK_HZ))} |`;
      }),
      `| Inputs, one message per ${DISPLAY_HZ} Hz frame (client → server) | ${result.input.toFixed(2)} | ${change(result.input, baseline.inputBytesPerFrame)} | ${gb(perRoomHour(result.input, DISPLAY_HZ))} |`,
      `| Keyframe (on connect) | ${result.keyframe} | | |`,
      `| Transport headers, ${HEADER_BYTES} B per snapshot packet (estimate) | ${HEADER_BYTES} | | ${gb(perRoomHour(HEADER_BYTES, TICK_HZ))} |`,
    ];
    const report = [
      `### Hurtom egress (#69)`,
      "",
      ...lines,
      "",
      "Budget: 0.5 GB per 8-player room-hour, server → clients. The sync kit's framing is not counted yet.",
      "",
    ].join("\n");
    console.log(report);
    const summary = process.env["GITHUB_STEP_SUMMARY"];
    if (summary !== undefined) appendFileSync(summary, `${report}\n`);

    for (const lag of ACK_LAGS)
      expect(perRoomHour(result.snapshot[lag] ?? Infinity, TICK_HZ)).toBeLessThanOrEqual(BUDGET);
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
