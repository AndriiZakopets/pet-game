// The client shell's game channel: the version it speaks, the acknowledgement it sends on
// game channel 2 (#69), and the refusal of a room on another simVersion.
import {
  DEFAULT_REALTIME_CONFIG,
  decodeGameMessage,
  encodeGameMessage,
  type GameMessage,
} from "@pet-game/sync-realtime";
import { walkDeltaGame, walkGame } from "@pet-game/sync-realtime/fixtures/walk-game";
import { describe, expect, it } from "vitest";
import { RealtimeClient, simVersionMismatch } from "./index.ts";

function client(options: { seat: number | null; channelVersion?: number; simVersion?: number }) {
  let time = 1_000;
  const sent: Uint8Array[] = [];
  const c = new RealtimeClient({
    game: walkGame,
    config: DEFAULT_REALTIME_CONFIG,
    sendReliable: (bytes) => sent.push(bytes),
    sendSignal: () => {},
    now: () => time,
    ...options,
  });
  const version = c.channelVersion;
  const snapshot = (tick: number) =>
    c.receive(
      encodeGameMessage(
        { type: "snapshot", tick, seats: [], state: walkGame.encodeState([0, null, null, null]) },
        version,
      ),
    );
  /** A pong that puts the server at `tick` now, with no round trip. */
  const sync = (tick: number) =>
    c.receive(encodeGameMessage({ type: "pong", clientTime: time, serverTick: tick }, version));
  const messages = (): GameMessage[] =>
    sent.splice(0).flatMap((b) => {
      const m = decodeGameMessage(b, version);
      return m === null || m.type === "ping" ? [] : [m];
    });
  const advance = (ms: number) => {
    time += ms;
  };
  return { c, snapshot, sync, messages, advance };
}

describe("RealtimeClient on the game channel", () => {
  it("speaks version 1 when the handshake gave none, and sends no acknowledgement", () => {
    const { c, snapshot, sync, messages } = client({ seat: 0 });
    expect(c.channelVersion).toBe(1);
    sync(10);
    snapshot(10);
    expect(c.frame(1)).not.toBeNull();
    const [inputs] = messages();
    expect(inputs).toMatchObject({ type: "inputs" });
    expect(inputs).not.toHaveProperty("ack");
  });

  it("acknowledges the latest snapshot in every input message on version 2", () => {
    const { c, snapshot, sync, messages, advance } = client({ seat: 0, channelVersion: 2 });
    sync(10);
    snapshot(10);
    c.frame(1);
    expect(messages()).toEqual([expect.objectContaining({ type: "inputs", ack: 10 })]);
    snapshot(12);
    advance(20);
    c.frame(1);
    expect(messages()).toEqual([expect.objectContaining({ type: "inputs", ack: 12 })]);
  });

  it("has a spectator acknowledge each new snapshot once, with no inputs", () => {
    const { c, snapshot, sync, messages, advance } = client({ seat: null, channelVersion: 2 });
    sync(10);
    expect(c.frame(0)).toBeNull(); // no snapshot yet: nothing to acknowledge
    snapshot(10);
    c.frame(0);
    expect(messages()).toEqual([{ type: "inputs", firstTick: 0, buttons: [], ack: 10 }]);
    advance(5);
    c.frame(0);
    expect(messages()).toEqual([]);
    snapshot(11);
    c.frame(0);
    expect(messages()).toEqual([{ type: "inputs", firstTick: 0, buttons: [], ack: 11 }]);
  });

  it("sends a spectator nothing on version 1", () => {
    const { c, snapshot, sync, messages } = client({ seat: null });
    sync(10);
    snapshot(10);
    c.frame(0);
    expect(messages()).toEqual([]);
  });

  it.each([
    ["newer", walkGame.simVersion + 1, "outdated"],
    ["older", walkGame.simVersion - 1, "roomOutdated"],
  ])("refuses the snapshots of a room on a %s simVersion and says which side is behind", (_name, room, status) => {
    const { c, snapshot, sync } = client({ seat: 0, channelVersion: 2, simVersion: room });
    sync(10);
    snapshot(10);
    expect(c.outdated).toBe(true);
    expect(c.status).toBe(status);
    expect(c.snapshotsReceived).toBe(0);
    expect(c.frame(1)).toBeNull();
  });

  it("orders simVersions: the larger is the newer game", () => {
    expect(simVersionMismatch(3, 3)).toBeNull();
    expect(simVersionMismatch(3, 4)).toBe("outdated");
    expect(simVersionMismatch(4, 3)).toBe("roomOutdated");
  });

  it("plays a room on its own simVersion", () => {
    const { c, snapshot, sync } = client({ seat: 0, channelVersion: 2, simVersion: walkGame.simVersion });
    sync(10);
    snapshot(10);
    expect(c.outdated).toBe(false);
    expect(c.status).toBe("playing");
  });

  it("ignores a delta snapshot when its game has no delta codec", () => {
    const { c, snapshot } = client({ seat: 0, channelVersion: 2 });
    snapshot(10);
    c.receive(encodeGameMessage({ type: "snapshot", tick: 12, base: 10, seats: [], state: new Uint8Array() }, 2));
    expect(c.snapshotsReceived).toBe(1);
  });
});

describe("RealtimeClient with a game's delta codec", () => {
  it("applies a delta against the snapshot it acknowledged, and acknowledges the delta's tick", () => {
    let time = 1_000;
    const sent: Uint8Array[] = [];
    const c = new RealtimeClient({
      game: walkDeltaGame,
      config: DEFAULT_REALTIME_CONFIG,
      seat: null,
      channelVersion: 2,
      sendReliable: (bytes) => sent.push(bytes),
      sendSignal: () => {},
      now: () => time,
    });
    const a = [0, null, null, null];
    const b = [4, null, null, null];
    c.receive(encodeGameMessage({ type: "pong", clientTime: time, serverTick: 12 }, 2));
    c.receive(encodeGameMessage({ type: "snapshot", tick: 10, seats: [], state: walkDeltaGame.encodeState(a) }, 2));
    const delta = walkDeltaGame.delta?.encode(a, b) ?? new Uint8Array();
    c.receive(encodeGameMessage({ type: "snapshot", tick: 12, base: 10, seats: [], state: delta }, 2));
    expect(c.snapshotsReceived).toBe(2);
    time += 5;
    expect(c.frame(0)?.current).toEqual(b);
    const acks = sent.map((bytes) => decodeGameMessage(bytes, 2)).filter((m) => m?.type === "inputs");
    expect(acks.at(-1)).toMatchObject({ ack: 12 });
  });
});

/** A seated or spectating client of `walkDeltaGame` on game channel 2, its clock synced at tick 12. */
function deltaClient(seat: number | null) {
  let time = 1_000;
  const sent: Uint8Array[] = [];
  const c = new RealtimeClient({
    game: walkDeltaGame,
    config: DEFAULT_REALTIME_CONFIG,
    seat,
    channelVersion: 2,
    sendReliable: (bytes) => sent.push(bytes),
    sendSignal: () => {},
    now: () => time,
  });
  const inputs = () =>
    sent.splice(0).flatMap((bytes) => {
      const m = decodeGameMessage(bytes, 2);
      return m?.type === "inputs" ? [m] : [];
    });
  const step = (ms: number) => {
    time += ms;
  };
  c.receive(encodeGameMessage({ type: "pong", clientTime: time, serverTick: 12 }, 2));
  return { c, inputs, step };
}
describe("RealtimeClient asking for a keyframe", () => {
  const A = [0, null, null, null];
  const B = [4, null, null, null];

  const delta = (tick: number, base: number, bytes = walkDeltaGame.delta?.encode(A, B) ?? new Uint8Array()) =>
    encodeGameMessage({ type: "snapshot", tick, base, seats: [], state: bytes }, 2);
  const keyframe = (tick: number) =>
    encodeGameMessage({ type: "snapshot", tick, seats: [], state: walkDeltaGame.encodeState(A) }, 2);

  it("has a client with no snapshot say so after a delta it cannot read, then acknowledge the keyframe", () => {
    const { c, inputs, step } = deltaClient(null);
    c.frame(0);
    expect(inputs()).toEqual([]); // nothing to say before any snapshot
    c.receive(delta(12, 10)); // against an acknowledgement this client never sent
    c.frame(0);
    expect(inputs()).toEqual([{ type: "inputs", firstTick: 0, buttons: [] }]);
    c.receive(keyframe(14));
    step(5);
    c.frame(0);
    expect(inputs()).toEqual([{ type: "inputs", firstTick: 0, buttons: [], ack: 14 }]);
  });

  it("drops the acknowledgement from a seated client's inputs after a delta it cannot read", () => {
    const { c, inputs, step } = deltaClient(0);
    c.receive(keyframe(10));
    c.frame(1);
    expect(inputs().at(-1)).toMatchObject({ ack: 10 });
    c.receive(delta(12, 10, new Uint8Array(17))); // bad bytes
    step(20);
    c.frame(1);
    expect(inputs().at(-1)).not.toHaveProperty("ack");
    c.receive(keyframe(14));
    step(20);
    c.frame(1);
    expect(inputs().at(-1)).toMatchObject({ ack: 14 });
  });
});
