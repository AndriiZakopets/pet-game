// The server shell on fake timers: ticks on the timeline, snapshots, clock pongs and the bounds
// on what a client may send.
import {
  DELTA_HISTORY,
  DEFAULT_REALTIME_CONFIG,
  type SnapshotMessage,
  emptyClient,
  receiveSnapshot,
  decodeGameMessage,
  encodeGameMessage,
  type GameMessage,
} from "@pet-game/sync-realtime";
import { walkDeltaGame, walkGame, walkRestartGame } from "@pet-game/sync-realtime/fixtures/walk-game";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type GameConnection, MAX_CLIENT_MESSAGE_BYTES, startRealtimeRoom } from "./index.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A spectator's acknowledgement of `tick` on game channel 2. */
const ack = (tick: number) => encodeGameMessage({ type: "inputs", firstTick: 0, buttons: [], ack: tick }, 2);

/** A protocol 1 connection: the game channel as it was before #69. */
const V1: GameConnection = { id: 1, version: 1 };

function start(
  onSkip?: (ticks: number) => void,
  resume?: Parameters<typeof startRealtimeRoom>[0]["resume"],
  game = walkGame,
) {
  const sent: GameMessage[] = [];
  const room = startRealtimeRoom({
    game,
    config: DEFAULT_REALTIME_CONFIG,
    sendEach: (encode) => {
      const bytes = encode(V1);
      const message = bytes === null ? null : decodeGameMessage(bytes);
      if (message !== null) sent.push(message);
    },
    now: () => Date.now(),
    ...(onSkip === undefined ? {} : { onSkip }),
    ...(resume === undefined ? {} : { resume }),
  });
  return { room, sent };
}

describe("startRealtimeRoom", () => {
  it("simulates one tick per 1/tickHz and sends a snapshot of each", () => {
    const { room, sent } = start();
    room.setSeats([0]);
    vi.advanceTimersByTime(1_000);
    expect(room.current().tick).toBe(walkGame.tickHz);
    expect(sent).toHaveLength(walkGame.tickHz);
    expect(sent.at(-1)).toMatchObject({ type: "snapshot", tick: walkGame.tickHz });
    room.stop();
    vi.advanceTimersByTime(1_000);
    expect(room.current().tick).toBe(walkGame.tickHz);
  });

  it("applies a seated player's inputs at their tick, repeats the last one, and ignores a spectator's", () => {
    const { room } = start();
    room.setSeats([0, 1]);
    const inputs = encodeGameMessage({ type: "inputs", firstTick: 5, buttons: [1, 1, 1] });
    room.receive(V1, 0, inputs, () => {});
    room.receive(V1, null, encodeGameMessage({ type: "inputs", firstTick: 5, buttons: [2, 2, 2] }), () => {});
    vi.advanceTimersByTime(70);
    expect(room.current().state).toEqual([3, 100, null, null]);
    // Then the last input repeats for idleAfterMs (10 ticks at 100 Hz), and the seat idles.
    vi.advanceTimersByTime(500);
    expect(room.current().state).toEqual([13, 100, null, null]);
    room.stop();
  });

  it("answers a ping with the server's fractional tick", () => {
    const { room } = start();
    vi.advanceTimersByTime(25);
    const replies: GameMessage[] = [];
    room.receive(V1, null, encodeGameMessage({ type: "ping", clientTime: 42 }), (bytes) => {
      const message = decodeGameMessage(bytes);
      if (message !== null) replies.push(message);
    });
    expect(replies).toEqual([{ type: "pong", clientTime: 42, serverTick: 2.5 }]);
    room.stop();
  });

  it("drops oversized, undecodable and server-only messages, and says why", () => {
    const { room } = start();
    const reply = vi.fn<(bytes: Uint8Array) => void>();
    expect(room.receive(V1, 0, new Uint8Array(MAX_CLIENT_MESSAGE_BYTES + 1).fill(2), reply)).toBe("too-large");
    expect(room.receive(V1, 0, Uint8Array.from([9, 9, 9]), reply)).toBe("invalid");
    const pong = encodeGameMessage({ type: "pong", clientTime: 1, serverTick: 1 });
    expect(room.receive(V1, 0, pong, reply)).toBe("invalid");
    expect(reply).not.toHaveBeenCalled();
    expect(room.receive(V1, 0, encodeGameMessage({ type: "ping", clientTime: 1 }), reply)).toBeNull();
    room.stop();
  });

  it("tells onTick how long each tick took to simulate and send, on its clock", () => {
    let extra = 0;
    const durations: number[] = [];
    const room = startRealtimeRoom({
      game: walkGame,
      config: DEFAULT_REALTIME_CONFIG,
      // Sending a snapshot "takes" 0.5 ms on the room's clock.
      sendEach: () => {
        extra += 0.5;
      },
      now: () => Date.now() + extra,
      onTick: (ms) => durations.push(ms),
    });
    vi.advanceTimersByTime(100);
    expect(durations).toHaveLength(walkGame.tickHz / 10);
    expect(new Set(durations)).toEqual(new Set([0.5]));
    room.stop();
  });

  it("skips ahead instead of replaying a long stall", () => {
    const onSkip = vi.fn<(ticks: number) => void>();
    const { room } = start(onSkip);
    vi.setSystemTime(Date.now() + 10_000);
    vi.advanceTimersByTime(10);
    expect(onSkip).toHaveBeenCalledOnce();
    expect(room.current().tick).toBe(1_001);
    room.stop();
  });

  it("freezes at the next safe point and hands back that tick's state", async () => {
    const { room, sent } = start();
    room.setSeats([0]);
    room.receive(V1, 0, encodeGameMessage({ type: "inputs", firstTick: 1, buttons: [1, 1, 1] }), () => {});
    vi.advanceTimersByTime(250); // tick 25; walkGame's safe points are every 100 ticks
    const frozen = room.freezeAtSafePoint();
    vi.advanceTimersByTime(1_000);
    await expect(frozen).resolves.toMatchObject({ tick: 100, state: [13, null, null, null] });
    expect(room.current().tick).toBe(100); // the loop stopped there
    expect(sent.at(-1)).toMatchObject({ tick: 100 });
    // A failed move thaws it: the game goes on from the frozen tick, on a new timeline.
    room.thaw();
    vi.advanceTimersByTime(100);
    expect(room.current().tick).toBe(110);
    room.stop();
  });

  it("resumes a moved game at its tick, state and seats", () => {
    const { room, sent } = start(undefined, { tick: 500, state: [42, null, 7, null], seats: [0, 2] });
    expect(room.current()).toMatchObject({ tick: 500, state: [42, null, 7, null] });
    // The seats came with the state: setting them again adds no one and keeps the positions.
    room.setSeats([0, 2]);
    vi.advanceTimersByTime(30);
    expect(room.current()).toMatchObject({ tick: 503, state: [42, null, 7, null] });
    expect(sent[0]).toMatchObject({ type: "snapshot", tick: 501 });
    room.stop();
  });

  it("restarts between two ticks, so the next snapshot carries it; refuses while frozen or stopped", async () => {
    const { room, sent } = start(undefined, undefined, walkRestartGame);
    room.setSeats([0, 1]);
    room.receive(V1, 0, encodeGameMessage({ type: "inputs", firstTick: 1, buttons: [1, 1, 1, 1, 1] }), () => {});
    vi.advanceTimersByTime(50); // tick 5
    expect(room.current().state).toEqual([5, 100, null, null]);
    expect(room.restart()).toBe(true);
    expect(room.current()).toMatchObject({ tick: 5, state: [0, 100, null, null] });
    vi.advanceTimersByTime(10);
    expect(sent.at(-1)).toMatchObject({ type: "snapshot", tick: 6 });
    // Tick 6 played from the restarted state: seat 0 repeats its last input, one step from its start.
    const last = sent.at(-1);
    if (last?.type !== "snapshot") throw new Error("no snapshot sent");
    expect(walkRestartGame.decodeState(last.state)).toEqual([1, 100, null, null]);

    // Frozen for a move, the snapshot is taken: a restart now would not move with the room.
    const frozen = room.freezeAtSafePoint();
    vi.advanceTimersByTime(1_000);
    const at = await frozen;
    expect(room.restart()).toBe(false);
    expect(room.current().state).toBe(at?.state);
    room.thaw();
    expect(room.restart()).toBe(true);
    room.stop();
    expect(room.restart()).toBe(false);
  });

  it("refuses a restart for a game without one", () => {
    const { room } = start();
    room.setSeats([0]);
    const before = room.current();
    expect(room.restart()).toBe(false);
    expect(room.current()).toBe(before);
    room.stop();
  });

  it("settles a pending freeze with null when the room stops first", async () => {
    const { room } = start();
    const frozen = room.freezeAtSafePoint();
    room.stop();
    await expect(frozen).resolves.toBeNull();
    await expect(room.freezeAtSafePoint()).resolves.toBeNull();
  });
});

describe("startRealtimeRoom on game channel 2 (room protocol 2)", () => {
  const V2: GameConnection = { id: 2, version: 2 };

  /** A room with a protocol 1 and a protocol 2 connection; each connection's bytes, decoded in its version. */
  function mixed() {
    const sent = new Map<number, GameMessage[]>([
      [V1.id, []],
      [V2.id, []],
    ]);
    const raw: Uint8Array[] = [];
    const room = startRealtimeRoom({
      game: walkGame,
      config: DEFAULT_REALTIME_CONFIG,
      sendEach: (encode) => {
        for (const to of [V1, V2]) {
          const bytes = encode(to);
          if (bytes === null) continue;
          raw.push(bytes);
          const message = decodeGameMessage(bytes, to.version);
          if (message !== null) sent.get(to.id)?.push(message);
        }
      },
      now: () => Date.now(),
    });
    return { room, sent, raw };
  }

  it("sends each connection the snapshot in its own version", () => {
    const { room, sent, raw } = mixed();
    room.setSeats([0]);
    vi.advanceTimersByTime(10);
    expect(sent.get(V1.id)).toHaveLength(1);
    expect(sent.get(V2.id)).toEqual(sent.get(V1.id));
    // Version 1 starts with type 4, version 2 with type 6.
    expect(raw.map((b) => b[0])).toEqual([4, 6]);
    room.stop();
  });

  it("takes inputs and the acknowledgement from a protocol 2 connection", () => {
    const { room } = mixed();
    room.setSeats([0]);
    vi.advanceTimersByTime(30); // tick 3
    expect(room.acknowledged(V2.id)).toBeNull();
    const inputs = encodeGameMessage({ type: "inputs", firstTick: 5, buttons: [1, 1, 1], ack: 2 }, 2);
    expect(room.receive(V2, 0, inputs, () => {})).toBeNull();
    expect(room.acknowledged(V2.id)).toBe(2);
    vi.advanceTimersByTime(40); // ticks 4 to 7
    expect(room.current().state).toEqual([3, null, null, null]);
    room.stop();
  });

  it("takes a spectator's acknowledgement alone, never ahead of the room or backwards", () => {
    const { room } = mixed();
    vi.advanceTimersByTime(50); // tick 5
    room.receive(V2, null, ack(4), () => {});
    room.receive(V2, null, ack(3), () => {});
    room.receive(V2, null, ack(9), () => {});
    expect(room.acknowledged(V2.id)).toBe(4);
    room.disconnect(V2.id);
    room.disconnect(V2.id);
    expect(room.acknowledged(V2.id)).toBeNull();
    room.stop();
  });

  it("answers a protocol 2 ping and refuses another version's messages", () => {
    const { room } = mixed();
    const replies: Uint8Array[] = [];
    expect(
      room.receive(V2, null, encodeGameMessage({ type: "ping", clientTime: 1 }, 2), (b) => replies.push(b)),
    ).toBeNull();
    expect(replies.map((b) => decodeGameMessage(b, 2)?.type)).toEqual(["pong"]);
    const v1Inputs = encodeGameMessage({ type: "inputs", firstTick: 5, buttons: [1] });
    expect(room.receive(V2, 0, v1Inputs, () => {})).toBe("invalid");
    const v2Inputs = encodeGameMessage({ type: "inputs", firstTick: 5, buttons: [1] }, 2);
    expect(room.receive(V1, 0, v2Inputs, () => {})).toBe("invalid");
    expect(room.receive({ id: 3, version: 3 }, 0, v2Inputs, () => {})).toBe("invalid");
    room.stop();
  });
});

/** A room of `walkDeltaGame` and its connections; every snapshot each one got, and the encodes. */
function deltaRoom(connections: readonly GameConnection[]) {
  const sent = new Map<number, SnapshotMessage[]>(connections.map((c) => [c.id, []]));
  let bytesBuilt = 0;
  const room = startRealtimeRoom({
    game: walkDeltaGame,
    config: DEFAULT_REALTIME_CONFIG,
    sendEach: (encode) => {
      const seen = new Set<Uint8Array>();
      for (const to of connections) {
        const bytes = encode(to);
        if (bytes === null) continue;
        if (!seen.has(bytes)) bytesBuilt++;
        seen.add(bytes);
        const message = decodeGameMessage(bytes, to.version);
        if (message?.type === "snapshot") sent.get(to.id)?.push(message);
      }
    },
    now: () => Date.now(),
  });
  const acknowledgeAs = (to: GameConnection, tick: number) =>
    room.receive(to, null, encodeGameMessage({ type: "inputs", firstTick: 0, buttons: [], ack: tick }, 2), () => {});
  const last = (to: GameConnection) => sent.get(to.id)?.at(-1);
  return { room, sent, acknowledgeAs, last, built: () => bytesBuilt };
}

describe("startRealtimeRoom with a game's delta codec", () => {
  const A: GameConnection = { id: 11, version: 2 };
  const B: GameConnection = { id: 12, version: 2 };
  const OLD: GameConnection = { id: 13, version: 1 };

  it("sends a keyframe first, then deltas against the acknowledged snapshot; version 1 gets keyframes", () => {
    const { room, acknowledgeAs, last } = deltaRoom([A, OLD]);
    room.setSeats([0]);
    room.receive(
      A,
      0,
      encodeGameMessage({ type: "inputs", firstTick: 1, buttons: Array<number>(40).fill(1) }, 2),
      () => {},
    );
    vi.advanceTimersByTime(10); // tick 1
    expect(last(A)?.base).toBeUndefined();
    acknowledgeAs(A, 1);
    vi.advanceTimersByTime(30); // ticks 2–4: deltas against tick 1
    expect(last(A)).toMatchObject({ tick: 4, base: 1 });
    expect(last(OLD)).toMatchObject({ tick: 4 });
    expect(last(OLD)?.base).toBeUndefined();
    acknowledgeAs(A, 4);
    vi.advanceTimersByTime(10);
    expect(last(A)).toMatchObject({ tick: 5, base: 4 });
    room.stop();
  });

  it("encodes once per base, whatever the number of connections", () => {
    const { room, acknowledgeAs, built } = deltaRoom([A, B]);
    room.setSeats([0, 1]);
    vi.advanceTimersByTime(10);
    acknowledgeAs(A, 1);
    acknowledgeAs(B, 1);
    const before = built();
    vi.advanceTimersByTime(10);
    expect(built() - before).toBe(1);
    room.stop();
  });

  it("gives a keyframe for an acknowledgement from before the connection's first snapshot (a client from before a move)", () => {
    const { room, acknowledgeAs, last } = deltaRoom([A]);
    vi.advanceTimersByTime(30); // ticks 1–3 to A
    room.disconnect(A.id); // A leaves, and the same id comes back as a new connection
    vi.advanceTimersByTime(10); // tick 4: A's first snapshot again
    acknowledgeAs(A, 2);
    vi.advanceTimersByTime(10);
    expect(last(A)?.base).toBeUndefined();
    acknowledgeAs(A, 4);
    vi.advanceTimersByTime(10);
    expect(last(A)).toMatchObject({ tick: 6, base: 4 });
    room.stop();
  });

  it("sends a keyframe when the delta would be no smaller", () => {
    const { room, acknowledgeAs, last } = deltaRoom([A]);
    room.setSeats([0, 1, 2, 3]);
    vi.advanceTimersByTime(10);
    acknowledgeAs(A, 1);
    room.setSeats([]); // every position changes: the delta is the whole state
    vi.advanceTimersByTime(10);
    expect(last(A)?.base).toBeUndefined();
    room.stop();
  });

  it("sends a keyframe at the next snapshot to a client whose input message carries no acknowledgement", () => {
    const { room, acknowledgeAs, last } = deltaRoom([A, OLD]);
    room.setSeats([0]);
    vi.advanceTimersByTime(10);
    acknowledgeAs(A, 1);
    vi.advanceTimersByTime(10);
    expect(last(A)?.base).toBe(1);
    // The client holds no base (remounted, or a delta it could not read): no acknowledgement.
    room.receive(A, null, encodeGameMessage({ type: "inputs", firstTick: 0, buttons: [] }, 2), () => {});
    expect(room.acknowledged(A.id)).toBeNull();
    vi.advanceTimersByTime(10);
    expect(last(A)?.base).toBeUndefined();
    // Version 1 messages never carry one, and change nothing.
    room.receive(OLD, 0, encodeGameMessage({ type: "inputs", firstTick: 5, buttons: [1] }), () => {});
    room.stop();
  });

  it("brings back a client that cannot read the deltas and cannot say so, within DELTA_HISTORY snapshots", () => {
    const { room, acknowledgeAs, sent } = deltaRoom([A]);
    room.setSeats([0]);
    vi.advanceTimersByTime(10);
    acknowledgeAs(A, 1); // acknowledged by a client whose state the page then lost (a remount, or a bad delta)
    let model = emptyClient<readonly (number | null)[]>();
    let waited = 0;
    while (model.base === null && waited <= DELTA_HISTORY + 1) {
      vi.advanceTimersByTime(10);
      waited++;
      const snapshot = sent.get(A.id)?.at(-1);
      if (snapshot !== undefined) model = receiveSnapshot(walkDeltaGame, model, snapshot);
    }
    expect(model.base).not.toBeNull();
    expect(waited).toBeLessThanOrEqual(DELTA_HISTORY);
    room.stop();
  });
});
