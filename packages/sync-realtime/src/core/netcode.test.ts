import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { emptyClient, receiveSnapshot, scheduleInputs, simulateTo } from "./client.ts";
import { EMPTY_CLOCK, addClockSample, bestSample, inputDelayTicks, serverTickAt } from "./clock.ts";
import { DEFAULT_REALTIME_CONFIG, effectiveConfig, msToTicks } from "./config.ts";
import { walkGame as game, walkDeltaGame, walkRestartGame } from "./fixtures/walk-game.ts";
import { DELTA_HISTORY } from "./delta.ts";
import {
  acknowledge,
  advance,
  createServerRoom,
  receiveInputs,
  restartServerRoom,
  resumeServerRoom,
  setSeats,
  snapshotOf,
} from "./server.ts";
import { decodeGameMessage, encodeGameMessage } from "./wire.ts";

const room0 = setSeats(game, createServerRoom(game), [0, 1]);

describe("server room", () => {
  it("adds and removes players as seats change", () => {
    expect(room0.state).toEqual([0, 100, null, null]);
    const later = setSeats(game, room0, [1, 3, 9, -1, 0.5]);
    expect(later.state).toEqual([null, 100, null, 300]);
    expect([...later.seats.keys()].toSorted((a, b) => a - b)).toEqual([1, 3]);
    expect(setSeats(game, later, [3, 1])).toBe(later);
  });

  it("resumes a moved room at its tick and state, its players already in it", () => {
    const moved = resumeServerRoom(700, [5, null, null, 9], [0, 3]);
    expect(moved.tick).toBe(700);
    expect(setSeats(game, moved, [3, 0])).toBe(moved); // the seats it came with: nobody added twice
    expect(advance(game, moved, 10)).toMatchObject({ tick: 701, state: [5, null, null, 9] });
  });

  it("restarts between two ticks: the game's restart of the state, the tick, seats and held inputs kept", () => {
    const played = advance(walkRestartGame, receiveInputs(walkRestartGame, room0, 0, 1, [1, 1, 1], 10), 10);
    expect(played).toMatchObject({ tick: 1, state: [1, 100, null, null] });
    const restarted = restartServerRoom(walkRestartGame, played);
    expect(restarted).toEqual({ ...played, state: [0, 100, null, null] });
    // The inputs it held still play at their ticks, from the restarted state.
    expect(advance(walkRestartGame, restarted, 10)).toMatchObject({ tick: 2, state: [1, 100, null, null] });
    // A game without a restart: the room as it was.
    expect(restartServerRoom(game, played)).toBe(played);
  });

  it("keeps inputs for future ticks within reach, masked, never replacing one", () => {
    let room = advance(game, room0, 10); // tick 1
    room = receiveInputs(game, room, 0, 0, [1, 1, 7, 1], 3); // ticks 0–3: 0 and 1 are past
    expect([...(room.seats.get(0)?.pending ?? [])]).toEqual([
      [2, 3],
      [3, 1],
    ]);
    room = receiveInputs(game, room, 0, 2, [2, 2, 2], 3); // tick 2 and 3 already held, 5 too far
    expect([...(room.seats.get(0)?.pending ?? [])]).toEqual([
      [2, 3],
      [3, 1],
      [4, 2],
    ]);
    expect(receiveInputs(game, room, 2, 2, [1], 3)).toBe(room); // not seated
    expect(receiveInputs(game, room, 0, 2, [1], 3)).toBe(room); // nothing new
  });

  it("applies inputs at their tick, repeats the last one for the idle time, then idles", () => {
    let room = receiveInputs(game, room0, 0, 1, [1, 1], 10);
    for (let t = 0; t < 2; t++) room = advance(game, room, 3);
    expect(room.state[0]).toBe(2);
    expect(room.seats.get(0)?.pending.size).toBe(0);
    for (let t = 0; t < 5; t++) room = advance(game, room, 3);
    expect(room.state[0]).toBe(5); // 3 repeats after tick 2, then idle
    expect(room.seats.get(0)?.applied).toBe(0);
    expect(room.state[1]).toBe(100);
  });

  it("relays the inputs it holds right after the snapshot's tick", () => {
    let room = receiveInputs(game, room0, 0, 1, [1, 2], 10);
    room = receiveInputs(game, room, 1, 2, [1], 10); // tick 1 missing: a gap, then tick 2
    const snapshot = snapshotOf(game, room);
    expect(snapshot.tick).toBe(0);
    expect(snapshot.seats).toEqual([
      { seat: 0, applied: 0, relayed: [1, 2] },
      { seat: 1, applied: 0, relayed: [null, 1] },
    ]);
    expect(game.decodeState(snapshot.state)).toEqual(room.state);
  });
});

describe("acknowledgements", () => {
  it("keeps a client's latest snapshot tick, only forward and never ahead of the room", () => {
    const none: ReadonlyMap<number, number> = new Map();
    const one = acknowledge(none, 7, 4, 10);
    expect([...one]).toEqual([[7, 4]]);
    expect(none.size).toBe(0);
    expect(acknowledge(one, 7, 4, 10)).toBe(one); // not forward
    expect(acknowledge(one, 7, 3, 10)).toBe(one); // backwards
    expect(acknowledge(one, 7, 11, 10)).toBe(one); // ahead of the room
    expect(acknowledge(one, 7, 4.5, 10)).toBe(one);
    expect(acknowledge(none, 7, -1, 10)).toBe(none);
    expect([...acknowledge(one, 7, 10, 10)]).toEqual([[7, 10]]);
    expect([...acknowledge(one, 8, 0, 10)]).toEqual([
      [7, 4],
      [8, 0],
    ]);
  });
});

describe("client model", () => {
  it("draws nothing before the first snapshot", () => {
    expect(simulateTo(game, emptyClient(), 5, 100)).toBeNull();
  });

  it("ignores old and undecodable snapshots", () => {
    const snapshot = snapshotOf(game, advance(game, room0, 10));
    const model = receiveSnapshot(game, emptyClient(), snapshot);
    expect(receiveSnapshot(game, model, snapshot)).toBe(model);
    expect(receiveSnapshot(game, model, { ...snapshot, tick: 0 })).toBe(model);
    expect(receiveSnapshot(game, model, { ...snapshot, tick: 9, state: new Uint8Array(3) })).toBe(model);
  });

  it("re-simulates with known inputs and repeats a seat's last known input", () => {
    let model = receiveSnapshot(game, emptyClient(), snapshotOf(game, room0));
    model = scheduleInputs(model, 0, 1, [1, 1, 0]);
    model = scheduleInputs(model, 1, 1, [2]); // then unknown: seat 1 keeps going down
    const at4 = simulateTo(game, model, 4, 100);
    expect(at4?.tick).toBe(4);
    expect(at4?.current).toEqual([2, 96, null, null]);
    expect(at4?.previous).toEqual([2, 97, null, null]);
  });

  it("keeps a scheduled input once known, but takes the server's relayed one", () => {
    let model = receiveSnapshot(game, emptyClient(), snapshotOf(game, room0));
    model = scheduleInputs(model, 0, 1, [1]);
    model = scheduleInputs(model, 0, 1, [2]);
    expect(simulateTo(game, model, 1, 100)?.current[0]).toBe(1);
    const relayed = receiveInputs(game, advance(game, room0, 10), 0, 2, [2], 10);
    model = receiveSnapshot(game, scheduleInputs(model, 0, 2, [1]), snapshotOf(game, relayed));
    expect(simulateTo(game, model, 2, 100)?.current[0]).toBe(-1);
    expect(scheduleInputs(model, 0, 1, [1]).known.get(0)?.has(1)).toBe(false); // before the snapshot
  });

  // Regression (review of #148): a gap before held inputs used to hide them from the snapshot.
  it("hears inputs the server holds after a gap", () => {
    let room = room0;
    for (let t = 0; t < 9; t++) room = advance(game, room, 0);
    room = receiveInputs(game, room, 1, 11, [1, 1], 10); // nothing for tick 10
    const snapshot = decodeGameMessage(encodeGameMessage(snapshotOf(game, room)));
    if (snapshot?.type !== "snapshot") throw new Error("snapshot lost");
    const model = receiveSnapshot(game, emptyClient(), snapshot);
    for (let t = 0; t < 3; t++) room = advance(game, room, 0);
    expect(simulateTo(game, model, 12, 100)?.current).toEqual(room.state);
    expect(room.state[1]).toBe(102);
  });

  it("stops at maxTicks and draws the snapshot for a target before it", () => {
    let model = receiveSnapshot(game, emptyClient(), snapshotOf(game, room0));
    model = scheduleInputs(model, 0, 1, [1]);
    expect(simulateTo(game, model, 50, 10)).toMatchObject({ tick: 10, current: [10, 100, null, null] });
    const later = receiveSnapshot(game, model, snapshotOf(game, advance(game, advance(game, room0, 0), 0)));
    expect(simulateTo(game, later, 1, 10)).toEqual({
      tick: 2,
      previous: [0, 100, null, null],
      current: [0, 100, null, null],
    });
  });

  // The heart of ADR-0005 option 5: a client draws exactly the server's state at the same tick,
  // from whichever snapshot reached it last: no corrections, nothing guessed. The client schedules
  // only seat 0 and hears seat 1 from the relays alone; snapshots are dropped at random, so it
  // re-simulates many ticks. A snapshot at tick L relays what arrived before it: seat 1 up to
  // L - 1 + delay.
  test.prop([
    fc.array(
      fc.record({
        inputs: fc.array(fc.integer({ min: 0, max: 3 }), { minLength: 2, maxLength: 2 }),
        delivered: fc.boolean(),
      }),
      { minLength: 1, maxLength: 80 },
    ),
    fc.integer({ min: 1, max: 8 }),
  ])("a client that hears the other seat through relays draws the server's state", (ticks, delay) => {
    const idle = msToTicks(DEFAULT_REALTIME_CONFIG.idleAfterMs, game.tickHz);
    let room = room0;
    const states = [room0.state];
    let client = receiveSnapshot(game, emptyClient<typeof room0.state>(), snapshotOf(game, room0));
    let lastDelivered = 0;
    for (const { inputs, delivered } of ticks) {
      inputs.forEach((bits, seat) => {
        room = receiveInputs(game, room, seat, room.tick + delay, [bits], 64);
        if (seat === 0) client = scheduleInputs(client, seat, room.tick + delay, [bits]);
      });
      room = advance(game, room, idle);
      states.push(room.state);
      if (!delivered) continue;
      const snapshot = decodeGameMessage(encodeGameMessage(snapshotOf(game, room)));
      if (snapshot?.type !== "snapshot") throw new Error("snapshot lost");
      client = receiveSnapshot(game, client, snapshot);
      lastDelivered = room.tick;
    }
    // Inputs already held carry the server past the last delivered snapshot's relay horizon.
    for (let i = 0; i < delay; i++) {
      room = advance(game, room, idle);
      states.push(room.state);
    }
    const target = lastDelivered + delay - 1;
    expect(simulateTo(game, client, target, 1_000)?.current).toEqual(states[target]);
  });
});

const keyframe = (tick: number, state: readonly (number | null)[]) => ({
  type: "snapshot" as const,
  tick,
  seats: [],
  state: game.encodeState(state),
});
const deltaOf = (tick: number, base: number, from: readonly (number | null)[], to: readonly (number | null)[]) => ({
  type: "snapshot" as const,
  tick,
  base,
  seats: [],
  state: walkDeltaGame.delta?.encode(from, to) ?? new Uint8Array(),
});
describe("client model with deltas", () => {
  const A = [0, 100, null, null];
  const B = [3, 100, null, null];
  const C = [5, 98, null, null];

  it("reads a delta against a snapshot it applied, and keeps it as a base for later deltas", () => {
    const first = receiveSnapshot(walkDeltaGame, emptyClient(), keyframe(10, A));
    const second = receiveSnapshot(walkDeltaGame, first, deltaOf(12, 10, A, B));
    expect(second.base).toMatchObject({ tick: 12, state: B });
    // A later delta may still name the older base, when the client's acknowledgement was slow.
    const third = receiveSnapshot(walkDeltaGame, second, deltaOf(14, 10, A, C));
    expect(third.base).toMatchObject({ tick: 14, state: C });
    expect([...third.history.keys()]).toEqual([10, 12, 14]);
  });

  it("leaves the model as it was for a delta it cannot read: no base, bad bytes, or no delta codec", () => {
    const first = receiveSnapshot(walkDeltaGame, emptyClient(), keyframe(10, A));
    expect(receiveSnapshot(walkDeltaGame, emptyClient(), deltaOf(12, 10, A, B))).toBe(emptyClient());
    expect(receiveSnapshot(walkDeltaGame, first, deltaOf(12, 11, A, B))).toBe(first);
    expect(receiveSnapshot(walkDeltaGame, first, { ...deltaOf(12, 10, A, B), state: new Uint8Array(17) })).toBe(first);
    const plain = receiveSnapshot(game, emptyClient(), keyframe(10, A));
    expect(receiveSnapshot(game, plain, deltaOf(12, 10, A, B))).toBe(plain);
  });

  it("keeps the states of the latest DELTA_HISTORY snapshots only", () => {
    let model = receiveSnapshot(walkDeltaGame, emptyClient(), keyframe(0, A));
    for (let tick = 1; tick <= DELTA_HISTORY + 5; tick++)
      model = receiveSnapshot(walkDeltaGame, model, keyframe(tick, A));
    expect(model.history.size).toBe(DELTA_HISTORY);
    expect(model.history.has(5)).toBe(false);
    expect(model.history.has(6)).toBe(true);
  });
});

describe("clock sync", () => {
  it("knows nothing before the first pong", () => {
    expect(bestSample(EMPTY_CLOCK)).toBeNull();
    expect(serverTickAt(EMPTY_CLOCK, 0, 256)).toBeNull();
  });

  it("finds the server's tick from a symmetric round trip", () => {
    // Server tick 1000 at client time 5000 + 20 ms one way; 256 Hz.
    const clock = addClockSample(EMPTY_CLOCK, { sentAt: 4_980, receivedAt: 5_020, serverTick: 1_000 }, 256);
    expect(serverTickAt(clock, 5_020, 256)).toBeCloseTo(1_000 + 0.02 * 256, 9);
    expect(serverTickAt(clock, 6_020, 256)).toBeCloseTo(1_000 + 1.02 * 256, 9);
  });

  it("trusts the sample with the smallest round trip among the latest", () => {
    let clock = EMPTY_CLOCK;
    clock = addClockSample(clock, { sentAt: 0, receivedAt: 10, serverTick: 0 }, 1_000);
    clock = addClockSample(clock, { sentAt: 100, receivedAt: 200, serverTick: 50 }, 1_000);
    expect(bestSample(clock)?.rttMs).toBe(10);
    for (let i = 0; i < 8; i++) clock = addClockSample(clock, { sentAt: 0, receivedAt: 30, serverTick: 0 }, 1_000);
    expect(clock.samples).toHaveLength(8);
    expect(bestSample(clock)?.rttMs).toBe(30);
    expect(addClockSample(EMPTY_CLOCK, { sentAt: 10, receivedAt: 5, serverTick: 0 }, 1_000).samples[0]?.rttMs).toBe(0);
  });

  it.each([
    [0, 1],
    [10, 4], // ceil(2.56) + 1
    [39, 11], // ≈ 43 ms (ADR-0005: measured 39 ms → about 43 ms of input delay)
    [100, 26], // the cap: 100 ms = 26 ticks
    [300, 40], // above the cap, never below the trip to the server: ceil(38.4) + 1
  ])("input delay at %i ms round trip is %i ticks at 256 Hz", (rtt, ticks) => {
    expect(inputDelayTicks(rtt, 256, 100)).toBe(ticks);
  });
});

describe("effectiveConfig", () => {
  it("takes the game's snapshot rate over the server's, and the server's when the game has none", () => {
    const server = { ...DEFAULT_REALTIME_CONFIG, snapshotEvery: 3 };
    expect(effectiveConfig({ snapshotEvery: 2 }, server)).toEqual({ ...server, snapshotEvery: 2 });
    expect(effectiveConfig({}, server)).toBe(server);
  });
});
