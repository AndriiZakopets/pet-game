// The server shell on fake timers: ticks on the timeline, snapshots, clock pongs and the bounds
// on what a client may send.
import {
  DEFAULT_REALTIME_CONFIG,
  decodeGameMessage,
  encodeGameMessage,
  type GameMessage,
} from "@pet-game/sync-realtime";
import { walkGame } from "@pet-game/sync-realtime/fixtures/walk-game";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_CLIENT_MESSAGE_BYTES, startRealtimeRoom } from "./index.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function start(onSkip?: (ticks: number) => void) {
  const sent: GameMessage[] = [];
  const room = startRealtimeRoom({
    game: walkGame,
    config: DEFAULT_REALTIME_CONFIG,
    broadcast: (bytes) => {
      const message = decodeGameMessage(bytes);
      if (message !== null) sent.push(message);
    },
    now: () => Date.now(),
    ...(onSkip === undefined ? {} : { onSkip }),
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
    room.receive(0, inputs, () => {});
    room.receive(null, encodeGameMessage({ type: "inputs", firstTick: 5, buttons: [2, 2, 2] }), () => {});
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
    room.receive(null, encodeGameMessage({ type: "ping", clientTime: 42 }), (bytes) => {
      const message = decodeGameMessage(bytes);
      if (message !== null) replies.push(message);
    });
    expect(replies).toEqual([{ type: "pong", clientTime: 42, serverTick: 2.5 }]);
    room.stop();
  });

  it("drops oversized, undecodable and server-only messages, and says why", () => {
    const { room } = start();
    const reply = vi.fn<(bytes: Uint8Array) => void>();
    expect(room.receive(0, new Uint8Array(MAX_CLIENT_MESSAGE_BYTES + 1).fill(2), reply)).toBe("too-large");
    expect(room.receive(0, Uint8Array.from([9, 9, 9]), reply)).toBe("invalid");
    const pong = encodeGameMessage({ type: "pong", clientTime: 1, serverTick: 1 });
    expect(room.receive(0, pong, reply)).toBe("invalid");
    expect(reply).not.toHaveBeenCalled();
    expect(room.receive(0, encodeGameMessage({ type: "ping", clientTime: 1 }), reply)).toBeNull();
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
});
