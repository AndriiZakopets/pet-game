// Integration tests of the drain loop and the record's expected-epoch precondition (ADR-0007 →
// Drain by pull, `RoomHandoff`): processes of two builds share one store and read a manifest the
// test changes, the way a release moves staging from one build to the next.
import type { GameManifest } from "@pet-game/game-contract";
import { EMPTY_CLOSE_MS } from "@pet-game/room-core";
import type { Release, ReleaseManifest } from "@pet-game/release-manifest";
import type { ServerMessage } from "@pet-game/room-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { type GameRuntime, type RoomSnapshot, type RoomStore, memoryRoomStore } from "../src/index.ts";
import { hashToken } from "../src/identity.ts";
import { Client, GAME, type Harness, createRoom, identity, startServer } from "./harness.ts";

const SHA = "0123456789abcdef0123456789abcdef01234567";

const REALTIME_GAME: GameManifest = {
  id: "probe-realtime",
  players: { min: 1, max: 4 },
  hosting: { pool: "realtime" },
  catalog: { hidden: true },
};

const WELCOME = {
  type: "realtime",
  tickHz: 256,
  simVersion: 1,
  config: {
    snapshotEvery: 1,
    inputDelayCapMs: 100,
    idleAfterMs: 100,
    freezeMs: 250,
    redundantMs: 133,
    maxAheadMs: 250,
    pingEveryMs: 1_000,
  },
} as const;

/**
 * A realtime runtime whose games freeze at a safe point the test releases (`safePoint`, or `null`:
 * no snapshot), and resume a snapshot of `simVersion` 1. A stop settles a pending freeze with
 * `null`, like the kit. `starts` records each start's snapshot.
 */
function freezingRuntime() {
  const { promise: atSafePoint, resolve: settle } = Promise.withResolvers<RoomSnapshot | null>();
  const starts: (RoomSnapshot | undefined)[] = [];
  const counts = { froze: 0, thawed: 0, stopped: 0 };
  const runtime: GameRuntime = {
    start: (_gameId, _output, from) => {
      starts.push(from);
      return {
        welcome: WELCOME,
        setSeats: () => {},
        receive: () => null,
        freezeAtSafePoint: () => {
          counts.froze += 1;
          return atSafePoint;
        },
        thaw: () => {
          counts.thawed += 1;
        },
        resumed: from?.simVersion === 1,
        stop: () => {
          counts.stopped += 1;
          settle(null);
        },
      };
    },
  };
  return { runtime, starts, counts, safePoint: (snapshot: RoomSnapshot | null) => settle(snapshot) };
}

const SNAPSHOT: RoomSnapshot = { simVersion: 1, tick: 1_280, seats: [0], state: "AQID" };

/** A realtime release that names the probe's simVersion, so rooms in a game may move to it. */
const realtimeRelease = (build: string, url: string, simVersion = 1) => ({
  build,
  url,
  simVersions: { [REALTIME_GAME.id]: simVersion },
});

/**
 * One member playing a room on realtime build r1 (handed off from the standard pool), with the
 * stores, manifest and runtime the test then drives. `store` defaults to a memory store.
 */
async function inGame(options: { store?: RoomStore; inGameMoves?: boolean } = {}) {
  const store = options.store ?? memoryRoomStore();
  const m = manifest({ build: "1", url: "http://unused" }, { build: "r1", url: "http://unused" });
  const one = freezingRuntime();
  const realtime = await start(store, "r1", m.option, {
    pool: {
      pool: "realtime",
      games: [REALTIME_GAME],
      createsRooms: false,
      runtime: one.runtime,
      inGameMoves: options.inGameMoves ?? true,
    },
    tickMs: 20, // room timers run, so an emptied room closes once the clock passes EMPTY_CLOSE_MS
  });
  const standard = await start(store, "1", m.option, {
    pool: {
      pool: "standard",
      games: [GAME, REALTIME_GAME],
      handOff: { realtimeUrl: "http://127.0.0.1:9", timeoutMs: 1_000 },
    },
  });
  // The hand-off target comes from the manifest, not from the configured URL.
  m.name("room-server-realtime", realtimeRelease("r1", realtime.url));
  await standard.server.pollManifest();
  await realtime.server.pollManifest();
  const code = await createRoom(standard, REALTIME_GAME.id);
  const who = identity();
  const host = await ready(standard);
  await host.join(code, who);
  host.send({ type: "start" });
  expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
  const player = await ready(realtime);
  expect((await player.join(code, who)).message).toMatchObject({ room: { status: "inGame" } });
  return { store, m, one, realtime, code, who, player };
}

/** Lets in-flight drain work settle, then checks the member got no `migrate`. */
async function staysPut(player: Client): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(player.received.some(isMigrate)).toBe(false);
}

const runtime: GameRuntime = {
  start: () => ({
    welcome: {
      type: "realtime",
      tickHz: 256,
      simVersion: 1,
      config: {
        snapshotEvery: 1,
        inputDelayCapMs: 100,
        idleAfterMs: 100,
        freezeMs: 250,
        redundantMs: 133,
        maxAheadMs: 250,
        pingEveryMs: 1_000,
      },
    },
    setSeats: () => {},
    receive: () => null,
    stop: () => {},
  }),
};

const harnesses: Harness[] = [];
const clients: Client[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  for (const h of harnesses.splice(0)) await h.close();
});

/** A manifest the test edits; the servers read it through `read`. */
function manifest(standard: { build: string; url: string }, realtime?: { build: string; url: string }) {
  const current: { value: ReleaseManifest | null; fail: boolean } = {
    value: {
      version: 1,
      lineage: "ci",
      deployables: {
        "room-server-standard": { commit: SHA, ...standard },
        ...(realtime === undefined ? {} : { "room-server-realtime": { commit: SHA, ...realtime } }),
      },
    },
    fail: false,
  };
  return {
    current,
    name(deployable: "room-server-standard" | "room-server-realtime", release: Omit<Release, "commit">) {
      if (current.value === null) throw new Error("no manifest");
      current.value = {
        ...current.value,
        deployables: { ...current.value.deployables, [deployable]: { commit: SHA, ...release } },
      };
    },
    // A long poll interval: the tests call pollManifest() themselves.
    option: {
      read: async () => {
        if (current.fail) throw new Error("storage unavailable");
        return current.value;
      },
      pollMs: 3_600_000,
    },
  };
}

async function start(
  store: RoomStore,
  build: string,
  read: ReturnType<typeof manifest>["option"],
  pool: Parameters<typeof startServer>[0] = {},
) {
  const h = await startServer({ store, build, publicUrl: true, manifest: read, ...pool });
  harnesses.push(h);
  return h;
}

async function ready(h: Harness): Promise<Client> {
  const client = await Client.ready(h);
  clients.push(client);
  return client;
}

async function health(h: Harness) {
  return (await fetch(`${h.url}/health`)).json();
}

const isMigrate = (m: ServerMessage): m is Extract<ServerMessage, { type: "migrate" }> => m.type === "migrate";

async function waitFor(check: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100 && !(await check()); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  expect(await check()).toBe(true);
}

describe("drain", () => {
  it("moves lobby rooms to the build the manifest names, and the new build claims them", async () => {
    const store = memoryRoomStore();
    const m = manifest({ build: "1", url: "http://unused" });
    const old = await start(store, "1", m.option);
    const next = await start(store, "2", m.option);
    m.name("room-server-standard", { build: "1", url: old.url });
    await old.server.pollManifest();
    await next.server.pollManifest();
    expect(await health(old)).toEqual({
      status: "ok",
      build: "1",
      pool: "standard",
      draining: false,
      rooms: 0,
      inGameMoves: false,
    });
    expect(await health(next)).toMatchObject({ build: "2", draining: true });

    const code = await createRoom(old);
    const hostWho = identity("Оля");
    const host = await ready(old);
    await host.join(code, hostWho);
    const guest = await ready(old);
    await guest.join(code);
    await waitFor(async () => (await store.get(code))?.members.length === 2);

    // The release names build 2: build 1 drains and its lobby room moves.
    m.name("room-server-standard", { build: "2", url: next.url });
    await old.server.pollManifest();
    await next.server.pollManifest();
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: next.url });
    expect(await guest.next(isMigrate)).toEqual({ type: "migrate", url: next.url });
    expect(await store.get(code)).toMatchObject({ epoch: 1, location: { build: "2", hostUrl: next.url } });
    expect(await health(old)).toEqual({
      status: "ok",
      build: "1",
      pool: "standard",
      draining: true,
      rooms: 0,
      inGameMoves: false,
    });
    expect(old.logs.some((l) => l.includes("draining: the release manifest names another build"))).toBe(true);

    // The member reconnects to build 2, which claims the room with the next epoch.
    const back = await ready(next);
    expect((await back.join(code, hostWho)).message).toMatchObject({ type: "room", room: { status: "lobby" } });
    expect(await store.get(code)).toMatchObject({ epoch: 2, location: { build: "2", hostUrl: next.url } });
    expect(await health(next)).toMatchObject({ draining: false, rooms: 1 });

    // A member who comes back to build 1 is sent on to build 2.
    const late = await ready(old);
    late.send({ type: "join", code, ...hostWho });
    expect(await late.next(isMigrate)).toEqual({ type: "migrate", url: next.url });
  });

  it("sends a joiner of a lobby room on a draining process to the new build, room and all", async () => {
    const store = memoryRoomStore();
    const m = manifest({ build: "1", url: "http://unused" });
    const old = await start(store, "1", m.option);
    const next = await start(store, "2", m.option);
    const code = await createRoom(old);
    m.name("room-server-standard", { build: "2", url: next.url });
    await old.server.pollManifest();
    const joiner = await ready(old);
    joiner.send({ type: "join", code, ...identity() });
    expect(await joiner.next(isMigrate)).toEqual({ type: "migrate", url: next.url });
    expect(await store.get(code)).toMatchObject({ location: { build: "2" } });
  });

  it("sends a joiner who arrives while the room's move is being written to the new build", async () => {
    // A store that holds the move's write (the record naming build 2) until released.
    const inner = memoryRoomStore();
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    let held = false;
    const store: RoomStore = {
      ...inner,
      put: async (record, expected) => {
        if (record.location.build === "2" && record.epoch === 1) {
          held = true;
          await gate;
        }
        return inner.put(record, expected);
      },
    };
    const m = manifest({ build: "1", url: "http://unused" });
    const old = await start(store, "1", m.option);
    const next = await start(store, "2", m.option);
    const code = await createRoom(old);
    await (await ready(old)).join(code);
    m.name("room-server-standard", { build: "2", url: next.url });
    const polled = old.server.pollManifest();
    await waitFor(() => held);
    const joinerWho = identity("Late");
    const joiner = await ready(old);
    joiner.send({ type: "join", code, ...joinerWho });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(joiner.received.some((message) => message.type === "room")).toBe(false); // not seated in a leaving room
    release();
    await polled;
    expect(await joiner.next(isMigrate)).toEqual({ type: "migrate", url: next.url });
    expect((await store.get(code))?.members.some((member) => member.playerId === joinerWho.playerId)).toBe(false);
  });

  it("keeps its last state when the manifest cannot be read, and logs that once", async () => {
    const store = memoryRoomStore();
    const m = manifest({ build: "1", url: "http://unused" });
    const h = await start(store, "1", m.option);
    m.current.fail = true;
    await h.server.pollManifest();
    await h.server.pollManifest();
    expect(await health(h)).toMatchObject({ draining: false });
    expect(h.logs.filter((l) => l.includes("release manifest read failed"))).toHaveLength(1);
    m.current.fail = false;
    m.current.value = null; // no manifest for the lineage yet: nothing drains
    await h.server.pollManifest();
    expect(await health(h)).toMatchObject({ draining: false });
  });
});

describe("moves of rooms in a game", () => {
  it("moves a room at its game's next safe point, and the new build runs the game on from it", async () => {
    const { store, m, one, realtime, code, who, player } = await inGame();
    const two = freezingRuntime();
    const next = await start(store, "r2", m.option, {
      pool: { pool: "realtime", games: [REALTIME_GAME], createsRooms: false, runtime: two.runtime, inGameMoves: true },
    });
    expect(one.starts).toEqual([undefined]); // the start hand-off begins the game afresh

    // The release names r2: r1 drains, but the room waits for its game's next safe point.
    m.name("room-server-realtime", realtimeRelease("r2", next.url));
    await realtime.server.pollManifest();
    await staysPut(player);
    one.safePoint(SNAPSHOT);
    expect(await player.next(isMigrate)).toEqual({ type: "migrate", url: next.url });
    expect(await store.get(code)).toMatchObject({
      status: "inGame",
      epoch: 3,
      location: { pool: "realtime", build: "r2", hostUrl: next.url },
      snapshot: SNAPSHOT,
    });
    expect(one.counts).toEqual({ froze: 1, thawed: 0, stopped: 1 });
    expect(await health(realtime)).toMatchObject({ draining: true, rooms: 0, inGameMoves: true });

    // The player follows; r2 claims the room and runs the game on from the snapshot.
    const moved = await ready(next);
    expect((await moved.join(code, who)).message).toMatchObject({ room: { status: "inGame" } });
    expect(await moved.next((message) => message.type === "realtime")).toEqual(WELCOME);
    expect(two.starts).toEqual([SNAPSHOT]);
    expect(next.logs.some((l) => l.includes("game resumed at its safe point"))).toBe(true);
    // The claim keeps the snapshot (a crash restores from it); the next ordinary write clears it.
    moved.send({ type: "leave" });
    await waitFor(async () => (await store.get(code))?.snapshot === null);
  });

  it("keeps the room while in-game moves are off", async () => {
    const { m, one, realtime, player } = await inGame({ inGameMoves: false });
    m.name("room-server-realtime", realtimeRelease("r2", "http://127.0.0.1:9"));
    await realtime.server.pollManifest();
    await staysPut(player);
    expect(one.counts.froze).toBe(0);
    expect(await health(realtime)).toMatchObject({ draining: true, rooms: 1 });
  });

  it.each([
    ["names another simVersion", { simVersions: { "probe-realtime": 2 } }],
    ["names no simVersions (an older pipeline)", {}],
  ])("keeps the room until its game ends when the target %s (live-compatibility rule 1)", async (_, names) => {
    const { m, one, realtime, player } = await inGame();
    m.name("room-server-realtime", { build: "r2", url: "http://127.0.0.1:9", ...names });
    await realtime.server.pollManifest();
    await staysPut(player);
    expect(one.counts.froze).toBe(0);
  });

  it("runs the game on when the manifest goes back to this build before the safe point", async () => {
    const { m, one, realtime, player } = await inGame();
    m.name("room-server-realtime", realtimeRelease("r2", "http://127.0.0.1:9"));
    await realtime.server.pollManifest();
    m.name("room-server-realtime", realtimeRelease("r1", realtime.url)); // the release rolled back
    await realtime.server.pollManifest();
    one.safePoint(SNAPSHOT);
    await waitFor(() => one.counts.thawed === 1);
    await staysPut(player);
    expect(await health(realtime)).toMatchObject({ draining: false, rooms: 1 });
  });

  it("keeps the room, and says so once, when its game gives no snapshot (too large)", async () => {
    const { m, one, realtime, player } = await inGame();
    m.name("room-server-realtime", realtimeRelease("r2", "http://127.0.0.1:9"));
    await realtime.server.pollManifest();
    one.safePoint(null);
    await staysPut(player);
    await realtime.server.pollManifest(); // the next poll does not try again
    expect(one.counts.froze).toBe(1);
    expect(realtime.logs.filter((l) => l.includes("room snapshot too large"))).toHaveLength(1);
  });

  it("tries again for the next release once a drain whose snapshot was too large ends", async () => {
    const { m, one, realtime, player } = await inGame();
    m.name("room-server-realtime", realtimeRelease("r2", "http://127.0.0.1:9"));
    await realtime.server.pollManifest();
    one.safePoint(null);
    await staysPut(player);
    m.name("room-server-realtime", realtimeRelease("r1", realtime.url)); // the drain was cancelled
    await realtime.server.pollManifest();
    m.name("room-server-realtime", realtimeRelease("r2", "http://127.0.0.1:9")); // the release again
    await realtime.server.pollManifest();
    expect(one.counts.froze).toBe(2);
  });

  it("drops the move when the room ends while its game runs to the safe point", async () => {
    const { m, one, realtime, player, store, code } = await inGame();
    m.name("room-server-realtime", realtimeRelease("r2", "http://127.0.0.1:9"));
    await realtime.server.pollManifest();
    player.close(); // the last member drops, and the room closes once it has been empty long enough
    await player.closed;
    await new Promise((resolve) => setTimeout(resolve, 50)); // the server sees the disconnect first
    realtime.clock.now += EMPTY_CLOSE_MS;
    await waitFor(async () => (await store.get(code))?.status === "closed");
    expect(one.counts.stopped).toBe(1);
    expect(player.received.some(isMigrate)).toBe(false);
    expect((await store.get(code))?.location.build).toBe("r1");
  });

  it("stops a frozen game and sends its members on when another process claimed the room meanwhile", async () => {
    const { m, one, realtime, player, store, code } = await inGame();
    m.name("room-server-realtime", realtimeRelease("r2", "http://127.0.0.1:9"));
    await realtime.server.pollManifest();
    // A stray second instance claims the record while the game runs to its safe point.
    const record = await store.get(code);
    if (record === null) throw new Error("no record");
    const elsewhere = { pool: "realtime" as const, hostUrl: "http://127.0.0.1:7", build: "r1" };
    expect(await store.put({ ...record, location: elsewhere, epoch: record.epoch + 1 }, record)).toBe(true);
    one.safePoint(SNAPSHOT);
    expect(await player.next(isMigrate)).toEqual({ type: "migrate", url: elsewhere.hostUrl });
    expect(one.counts.stopped).toBe(1);
    expect(await store.get(code)).toMatchObject({ location: elsewhere, snapshot: null });
  });

  it("runs a frozen game on when the move's record write fails", async () => {
    const inner = memoryRoomStore();
    const store: RoomStore = {
      ...inner,
      put: async (record, expected) => {
        if (record.location.build === "r2") throw new Error("storage unavailable");
        return inner.put(record, expected);
      },
    };
    const { m, one, realtime, player } = await inGame({ store });
    m.name("room-server-realtime", realtimeRelease("r2", "http://127.0.0.1:9"));
    await realtime.server.pollManifest();
    one.safePoint(SNAPSHOT);
    await waitFor(() => one.counts.thawed === 1);
    await staysPut(player);
    expect(await health(realtime)).toMatchObject({ rooms: 1 });
    expect(realtime.logs.some((l) => l.includes("room record write failed"))).toBe(true);
  });

  it("begins the game again, logged as an error, when a moved snapshot does not decode here", async () => {
    const store = memoryRoomStore();
    const m = manifest({ build: "1", url: "http://unused" }, { build: "r2", url: "http://unused" });
    const two = freezingRuntime();
    const next = await start(store, "r2", m.option, {
      pool: { pool: "realtime", games: [REALTIME_GAME], createsRooms: false, runtime: two.runtime, inGameMoves: true },
    });
    const who = identity();
    const code = "ABCDEF";
    const unreadable: RoomSnapshot = { simVersion: 2, tick: 9, seats: [0], state: "" };
    // The record as another build wrote it at the safe point.
    await store.create({
      code,
      gameId: REALTIME_GAME.id,
      status: "inGame",
      limits: { maxPlayers: 4, seatHoldMs: 60_000 },
      hostId: who.playerId,
      members: [
        {
          playerId: who.playerId,
          nickname: who.nickname,
          tokenHash: hashToken(who.identityToken),
          seat: 0,
          lastSeat: 0,
          joinedAt: 0,
          seatedAt: 0,
        },
      ],
      location: { pool: "realtime", hostUrl: next.url, build: "r2" },
      createdAt: 0,
      lastActivityAt: 0,
      closedAt: null,
      epoch: 1,
      snapshot: unreadable,
    });
    const player = await ready(next);
    expect((await player.join(code, who)).message).toMatchObject({ room: { status: "inGame" } });
    expect(two.starts).toEqual([unreadable]);
    const line = next.logs.find((l) => l.includes("room snapshot not readable here; the game began again"));
    expect(line).toContain('"severity":"ERROR"');
  });

  it("keeps a room whose game cannot freeze where it is while its process drains", async () => {
    const store = memoryRoomStore();
    const m = manifest({ build: "1", url: "http://unused" }, { build: "r1", url: "http://unused" });
    const realtime = await start(store, "r1", m.option, {
      pool: { pool: "realtime", games: [REALTIME_GAME], createsRooms: false, runtime, inGameMoves: true },
    });
    const standard = await start(store, "1", m.option, {
      pool: {
        pool: "standard",
        games: [GAME, REALTIME_GAME],
        handOff: { realtimeUrl: "http://127.0.0.1:9", timeoutMs: 1_000 },
      },
    });
    m.name("room-server-realtime", realtimeRelease("r1", realtime.url));
    await standard.server.pollManifest();
    await realtime.server.pollManifest();
    const code = await createRoom(standard, REALTIME_GAME.id);
    const who = identity();
    const host = await ready(standard);
    await host.join(code, who);
    host.send({ type: "start" });
    await host.next(isMigrate);
    const player = await ready(realtime);
    await player.join(code, who);
    m.name("room-server-realtime", realtimeRelease("r2", "http://127.0.0.1:9"));
    await realtime.server.pollManifest();
    expect(await health(realtime)).toMatchObject({ draining: true, rooms: 1 });
    await staysPut(player);
  });
});

describe("expected-epoch precondition", () => {
  it("stops a stale copy when another process claimed its room, and sends its members there", async () => {
    const store = memoryRoomStore();
    const first = await startServer({ store, publicUrl: true });
    harnesses.push(first);
    const code = await createRoom(first);
    const hostWho = identity();
    const host = await ready(first);
    await host.join(code, hostWho);
    const guest = await ready(first);
    const guestWho = identity();
    await guest.join(code, guestWho);
    await waitFor(async () => (await store.get(code))?.members.length === 2);

    // A second process of the same build (Cloud Run's stray second instance, or a restart) claims it.
    const second = await startServer({ store, publicUrl: true });
    harnesses.push(second);
    const moved = await ready(second);
    expect((await moved.join(code, hostWho)).message).toMatchObject({ type: "room" });
    expect(await store.get(code)).toMatchObject({ epoch: 1, location: { hostUrl: second.url } });

    // The first copy's next write is refused: it stops and sends its members to the claimed copy.
    guest.send({ type: "leave" });
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: second.url });
    expect(first.logs.some((l) => l.includes("room record moved on by another process"))).toBe(true);
    expect(await store.get(code)).toMatchObject({ epoch: 1, location: { hostUrl: second.url } });
  });
});
