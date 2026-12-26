import { createProbeRealtimeGame, probeRealtimeGame } from "@pet-game/probe-definition";
import { DEFAULT_REALTIME_CONFIG, decodeGameMessage, encodeGameMessage } from "@pet-game/sync-realtime";
import type { GameClient, GameOutput } from "@pet-game/room-server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gameRuntime, realtimeGame, simVersionsOf } from "./runtime.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("simVersionsOf", () => {
  it("names each game's simVersion by its id, for the release manifest", () => {
    expect(simVersionsOf(new Map([["probe-realtime", probeRealtimeGame]]))).toEqual({
      "probe-realtime": probeRealtimeGame.simVersion,
    });
  });
});

/** A room server's output to one protocol 1 connection and one protocol 2 connection. */
const V1: GameClient = { id: 1, protocol: 1 };
const V2: GameClient = { id: 2, protocol: 2 };
function outputTo(sent: (bytes: Uint8Array, to: GameClient) => void = () => {}): GameOutput {
  return {
    sendEach: (encode) => {
      for (const to of [V1, V2]) {
        const bytes = encode(to);
        if (bytes !== null) sent(bytes, to);
      }
    },
  };
}
const QUIET = outputTo();

describe("gameRuntime", () => {
  const runtime = gameRuntime(
    new Map([["probe-realtime", realtimeGame(probeRealtimeGame, { config: DEFAULT_REALTIME_CONFIG })]]),
  );

  it("runs no game it does not know", () => {
    expect(runtime.start("chess", QUIET)).toBeNull();
  });

  it("welcomes with the game's tick rate and the tunables, and runs the kit's loop", () => {
    const broadcast = vi.fn<(bytes: Uint8Array, to: GameClient) => void>();
    const game = runtime.start("probe-realtime", outputTo(broadcast));
    expect(game?.welcome).toEqual({
      type: "realtime",
      tickHz: probeRealtimeGame.tickHz,
      simVersion: probeRealtimeGame.simVersion,
      config: DEFAULT_REALTIME_CONFIG,
    });
    game?.setSeats([0, 1]);
    vi.advanceTimersByTime(100);
    expect(broadcast.mock.calls.length).toBeGreaterThan(20);
    // Each connection gets the snapshot in its own protocol version: type 4 in 1, type 6 in 2.
    expect(broadcast.mock.calls.slice(0, 2).map(([bytes, to]) => [to.id, bytes[0]])).toEqual([
      [1, 4],
      [2, 6],
    ]);
    const replies: unknown[] = [];
    game?.receive(V1, 0, encodeGameMessage({ type: "ping", clientTime: 1 }), (bytes) =>
      replies.push(decodeGameMessage(bytes)),
    );
    expect(replies).toMatchObject([{ type: "pong", clientTime: 1 }]);
    // A protocol 2 connection's acknowledgement reaches the room, and leaving drops it.
    const ack = encodeGameMessage({ type: "inputs", firstTick: 0, buttons: [], ack: 3 }, 2);
    expect(game?.receive(V2, null, ack, () => {})).toBeNull();
    expect(game?.receive(V1, null, ack, () => {})).toBe("invalid");
    game?.disconnect?.(V2.id);
    game?.stop();
    const calls = broadcast.mock.calls.length;
    vi.advanceTimersByTime(100);
    expect(broadcast.mock.calls.length).toBe(calls);
  });

  it("welcomes with the game's own snapshot rate and sends snapshots at it", () => {
    const every = gameRuntime(
      new Map([
        [
          "probe-realtime",
          realtimeGame({ ...probeRealtimeGame, snapshotEvery: 4 }, { config: DEFAULT_REALTIME_CONFIG }),
        ],
      ]),
    );
    const sent = vi.fn<(bytes: Uint8Array, to: GameClient) => void>();
    const game = every.start(
      "probe-realtime",
      outputTo((bytes, to) => to === V1 && sent(bytes, to)),
    );
    expect(game?.welcome).toMatchObject({ config: { ...DEFAULT_REALTIME_CONFIG, snapshotEvery: 4 } });
    vi.advanceTimersByTime(1_000);
    expect(sent.mock.calls).toHaveLength(probeRealtimeGame.tickHz / 4);
    game?.stop();
  });

  it("hands the room server each tick's duration once, for the metrics line", () => {
    const game = runtime.start("probe-realtime", QUIET);
    vi.advanceTimersByTime(1_000);
    const first = game?.drainTickDurations?.() ?? [];
    expect(first).toHaveLength(probeRealtimeGame.tickHz);
    expect(first.every((ms) => ms >= 0)).toBe(true);
    expect(game?.drainTickDurations?.()).toEqual([]);
    game?.stop();
  });

  it("freezes at the next safe point with a snapshot another process resumes at that tick", async () => {
    const quick = gameRuntime(
      new Map([
        [
          "probe-realtime",
          realtimeGame(createProbeRealtimeGame({ safePointEveryMs: 1_000 }), { config: DEFAULT_REALTIME_CONFIG }),
        ],
      ]),
    );
    const first = quick.start("probe-realtime", QUIET);
    first?.setSeats([0, 2]);
    vi.advanceTimersByTime(300);
    const frozen = first?.freezeAtSafePoint?.();
    vi.advanceTimersByTime(1_000);
    const snapshot = await frozen;
    expect(snapshot).toMatchObject({
      simVersion: probeRealtimeGame.simVersion,
      tick: probeRealtimeGame.tickHz,
      seats: [0, 2],
    });
    first?.stop();
    if (snapshot === undefined || snapshot === null) throw new Error("no snapshot");

    const snapshots: unknown[] = [];
    const second = quick.start(
      "probe-realtime",
      outputTo((bytes, to) => {
        if (to === V1) snapshots.push(decodeGameMessage(bytes));
      }),
      snapshot,
    );
    expect(second?.resumed).toBe(true);
    second?.setSeats([0, 2]);
    vi.advanceTimersByTime(10);
    expect(snapshots[0]).toMatchObject({ type: "snapshot", tick: probeRealtimeGame.tickHz + 1 });
    second?.stop();

    // The snapshot carries the hash of its state, and a resume checks it.
    const decoded = probeRealtimeGame.decodeState(new Uint8Array(Buffer.from(snapshot.state, "base64")));
    if (decoded === null) throw new Error("snapshot state does not decode");
    expect(snapshot.hash).toBe(probeRealtimeGame.hashState(decoded));

    // Another simVersion, bytes that are no state, or a state that is not the one hashed: the game begins again.
    for (const unreadable of [
      { ...snapshot, simVersion: 99 },
      { ...snapshot, state: "/w==" },
      { ...snapshot, hash: ((snapshot.hash ?? 0) + 1) >>> 0 },
    ]) {
      const again = quick.start("probe-realtime", QUIET, unreadable);
      expect(again?.resumed).toBe(false);
      again?.stop();
    }
  });

  it("gives no snapshot when the state is over the cap, and the game runs on", async () => {
    const capped = gameRuntime(
      new Map([
        [
          "probe-realtime",
          realtimeGame(createProbeRealtimeGame({ safePointEveryMs: 100 }), {
            config: DEFAULT_REALTIME_CONFIG,
            maxSnapshotBytes: 1,
          }),
        ],
      ]),
    );
    const broadcast = vi.fn<(bytes: Uint8Array, to: GameClient) => void>();
    const game = capped.start("probe-realtime", outputTo(broadcast));
    game?.setSeats([0]);
    const frozen = game?.freezeAtSafePoint?.();
    vi.advanceTimersByTime(200);
    await expect(frozen).resolves.toBeNull();
    const calls = broadcast.mock.calls.length;
    vi.advanceTimersByTime(100);
    expect(broadcast.mock.calls.length).toBeGreaterThan(calls); // thawed: still ticking
    game?.stop();
  });
});
