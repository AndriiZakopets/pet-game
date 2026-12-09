import type { RoomView } from "@pet-game/room-protocol";
import { DEFAULT_REALTIME_CONFIG } from "@pet-game/sync-realtime";
import { describe, expect, it } from "vitest";
import { INITIAL, type RoomState, backoffMs, dropped, isFinal, receive } from "./state.ts";

const ROOM: RoomView = {
  code: "K7MQ4X",
  gameId: "probe-event",
  status: "lobby",
  hostId: "a",
  maxPlayers: 8,
  members: [],
};
const joined: RoomState = { phase: "joined", room: ROOM, you: "a", seq: 2, realtime: null, error: null };
const WELCOME = { tickHz: 256, simVersion: 1, config: DEFAULT_REALTIME_CONFIG };

describe("receive", () => {
  it("shows the room from the first view on", () => {
    expect(receive(INITIAL, { type: "welcome", protocol: 1, build: "x" })).toBe(INITIAL);
    expect(receive(INITIAL, { type: "room", seq: 1, you: "a", room: ROOM })).toEqual({
      phase: "joined",
      room: ROOM,
      you: "a",
      seq: 1,
      realtime: null,
      error: null,
    });
  });

  it("ignores an older or repeated view", () => {
    expect(receive(joined, { type: "room", seq: 2, you: "a", room: { ...ROOM, hostId: "b" } })).toBe(joined);
    expect(receive(joined, { type: "room", seq: 3, you: "a", room: ROOM })).toMatchObject({ seq: 3 });
  });

  it("fails on an error before the first view, and keeps the lobby on an error after it", () => {
    expect(receive(INITIAL, { type: "error", reason: "room-not-found" })).toEqual({
      phase: "failed",
      reason: "room-not-found",
    });
    const refused = receive(joined, { type: "error", reason: "start-failed" });
    expect(refused).toEqual({ ...joined, error: "start-failed" });
    // The answer stays until the room next changes.
    expect(receive(refused, { type: "room", seq: 3, you: "a", room: ROOM })).toMatchObject({ error: null });
  });

  it("follows a migrate with the view kept, then takes the game's settings from the new pool", () => {
    const moving = receive(joined, { type: "migrate", url: "http://localhost:8788" });
    expect(moving).toEqual({ phase: "reconnecting", room: ROOM, you: "a", realtime: null });
    const inGame = { ...ROOM, status: "inGame" as const };
    const there = receive(moving, { type: "room", seq: 1, you: "a", room: inGame });
    expect(there).toMatchObject({ phase: "joined", seq: 1, realtime: null });
    const playing = receive(there, { type: "realtime", ...WELCOME });
    expect(playing).toMatchObject({ realtime: WELCOME });
    // A later view keeps the game's settings; signals are not the page's.
    expect(receive(playing, { type: "room", seq: 2, you: "a", room: inGame })).toMatchObject({ realtime: WELCOME });
    expect(receive(playing, { type: "rtc", signal: { kind: "answer", sdp: "v=0" } })).toBe(playing);
    expect(receive(INITIAL, { type: "realtime", ...WELCOME })).toBe(INITIAL);
    expect(receive(INITIAL, { type: "migrate", url: "http://x" })).toBe(INITIAL);
  });

  it("fails on reject and ends on removed", () => {
    expect(receive(INITIAL, { type: "reject", reason: "protocol-unsupported" })).toEqual({
      phase: "failed",
      reason: "protocol-unsupported",
    });
    expect(receive(joined, { type: "removed", reason: "replaced" })).toEqual({ phase: "removed", reason: "replaced" });
  });

  it("stays final", () => {
    const failed: RoomState = { phase: "failed", reason: "rate-limited" };
    expect(isFinal(failed)).toBe(true);
    expect(receive(failed, { type: "room", seq: 9, you: "a", room: ROOM })).toBe(failed);
    expect(dropped(failed)).toBe(failed);
  });
});

describe("dropped", () => {
  it("keeps the last view on screen while reconnecting", () => {
    expect(dropped(joined)).toEqual({ phase: "reconnecting", room: ROOM, you: "a", realtime: null });
    expect(dropped(INITIAL)).toEqual({ phase: "reconnecting", room: null, you: null, realtime: null });
    const reconnecting = dropped(joined);
    expect(dropped(reconnecting)).toBe(reconnecting);
  });

  it("keeps a running game's settings through a drop and a reconnect to the same pool", () => {
    const inGame = { ...ROOM, status: "inGame" as const };
    const playing = receive({ ...joined, room: inGame }, { type: "realtime", ...WELCOME });
    if (playing.phase !== "joined") throw new Error("expected the joined room");
    const blip = dropped(playing);
    // The game frame stays mounted (frozen) while the client retries.
    expect(blip).toEqual({ phase: "reconnecting", room: inGame, you: "a", realtime: playing.realtime });
    const back = receive(blip, { type: "room", seq: 1, you: "a", room: inGame });
    expect(back).toMatchObject({ phase: "joined", realtime: WELCOME });
    // The same welcome again keeps the very same settings, so the game client is not remounted.
    const welcomed = receive(back, { type: "realtime", ...WELCOME });
    expect(welcomed).toBe(back);
    if (welcomed.phase !== "joined") throw new Error("expected the joined room");
    expect(welcomed.realtime).toBe(playing.realtime);
    // Different settings replace them.
    const changed = receive(back, { type: "realtime", ...WELCOME, simVersion: WELCOME.simVersion + 1 });
    expect(changed).toMatchObject({ realtime: { simVersion: WELCOME.simVersion + 1 } });
  });

  it("accepts the next view after a reconnect, whatever its seq", () => {
    expect(receive(dropped(joined), { type: "room", seq: 1, you: "a", room: ROOM })).toMatchObject({
      phase: "joined",
      seq: 1,
    });
  });
});

describe("backoffMs", () => {
  it("doubles from 250 ms up to 5 s, with jitter between half and all of it", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((a) => backoffMs(a, 0.999_999))).toEqual([
      250, 500, 1_000, 2_000, 4_000, 5_000, 5_000,
    ]);
    expect(backoffMs(0, 0)).toBe(125);
    expect(backoffMs(9, 0)).toBe(2_500);
  });
});
