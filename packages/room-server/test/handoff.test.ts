// Integration tests of the start hand-off (ADR-0017 → Room runtime; ADR-0007 → `RoomHandoff`):
// a standard and a realtime room server sharing one store, with a fake game runtime that echoes.
import type { GameManifest } from "@pet-game/game-contract";
import { EMPTY_CLOSE_MS } from "@pet-game/room-core";
import type { ServerMessage } from "@pet-game/room-protocol";
import { type Server, createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { type GameRuntime, type RoomStore, memoryRoomStore } from "../src/index.ts";
import { Client, GAME, type Harness, ORIGIN, createRoom, identity, logLines, startServer } from "./harness.ts";

const REALTIME_GAME: GameManifest = {
  id: "probe-realtime",
  players: { min: 1, max: 4 },
  hosting: { pool: "realtime" },
  catalog: { hidden: true },
};

const WELCOME: ServerMessage = {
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
};

/** A runtime whose game broadcasts the seats when they change and answers [seat, ...bytes]. */
function echoRuntime() {
  const events: string[] = [];
  const runtime: GameRuntime = {
    start: (gameId, output) => {
      if (gameId !== REALTIME_GAME.id) return null;
      events.push(`start ${gameId}`);
      return {
        welcome: WELCOME,
        setSeats: (seats) => output.broadcast(Uint8Array.from([0xff, ...seats])),
        receive: (seat, bytes, reply) => {
          if (bytes[0] === 0xde) return "invalid";
          reply(Uint8Array.from([seat ?? 0xee, ...bytes]));
          return null;
        },
        // Two ticks a call: what the metrics line's tick p99 reads.
        drainTickDurations: () => [0.25, 1.5],
        stop: () => events.push("stop"),
      };
    },
  };
  return { runtime, events };
}

const harnesses: Harness[] = [];
const clients: Client[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  for (const h of harnesses.splice(0)) await h.close();
});

async function pools(
  options: { realtimeUrl?: string; store?: RoomStore; clock?: { now: number }; tickMs?: number } = {},
) {
  const store = options.store ?? memoryRoomStore();
  const echo = echoRuntime();
  const realtime = await startServer({
    store,
    ...(options.clock === undefined ? {} : { clock: options.clock }),
    ...(options.tickMs === undefined ? {} : { tickMs: options.tickMs }),
    pool: { pool: "realtime", games: [REALTIME_GAME], createsRooms: false, runtime: echo.runtime },
  });
  harnesses.push(realtime);
  const standard = await startServer({
    store,
    ...(options.clock === undefined ? {} : { clock: options.clock }),
    ...(options.tickMs === undefined ? {} : { tickMs: options.tickMs }),
    pool: {
      pool: "standard",
      games: [GAME, REALTIME_GAME],
      handOff: { realtimeUrl: options.realtimeUrl ?? realtime.url, timeoutMs: 1_000 },
    },
  });
  harnesses.push(standard);
  return { store, standard, realtime, events: echo.events };
}

async function ready(h: Harness): Promise<Client> {
  const client = await Client.ready(h);
  clients.push(client);
  return client;
}

const isMigrate = (m: ServerMessage): m is Extract<ServerMessage, { type: "migrate" }> => m.type === "migrate";

async function waitFor(check: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100 && !(await check()); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  expect(await check()).toBe(true);
}

describe("start hand-off", () => {
  it("hands a started room to the realtime pool, which claims it and runs its game", async () => {
    const { store, standard, realtime, events } = await pools();
    const code = await createRoom(standard, REALTIME_GAME.id);
    const hostWho = identity("Оля");
    const guestWho = identity("Andrii");
    const host = await ready(standard);
    await host.join(code, hostWho);
    const guest = await ready(standard);
    await guest.join(code, guestWho);

    host.send({ type: "start" });
    expect(await host.next((m) => m.type === "room" && m.room.status === "starting")).toBeDefined();
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
    expect(await guest.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
    expect(await host.closed).toBe(1000);
    expect(await store.get(code)).toMatchObject({ status: "starting", epoch: 1, location: { pool: "realtime" } });

    // A member who comes back to the standard pool is sent on.
    const late = await ready(standard);
    late.send({ type: "join", code, ...guestWho });
    expect(await late.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });

    // The first join on the realtime pool claims the room: In game, with the game running.
    const moved = await ready(realtime);
    const joined = await moved.join(code, hostWho);
    expect(joined.message).toMatchObject({ type: "room", room: { status: "inGame" } });
    expect(await moved.next((m) => m.type === "realtime")).toEqual(WELCOME);
    expect(events).toEqual(["start probe-realtime"]);
    await waitFor(() => moved.binary.length > 0);
    // Both seats: the guest's is held for them while they move over, and their square idles.
    expect([...(moved.binary.at(-1) ?? [])]).toEqual([0xff, 0, 1]);
    await waitFor(async () => (await store.get(code))?.location.hostUrl === "http://localhost:0");

    // Game messages travel as binary frames, tagged with the sender's seat.
    moved.binary.length = 0;
    moved.socket.send(Uint8Array.from([7, 8]));
    await waitFor(() => moved.binary.length > 0);
    expect([...(moved.binary[0] ?? [])]).toEqual([0, 7, 8]);

    // The guest takes their seat back and hears the game too.
    const movedGuest = await ready(realtime);
    expect((await movedGuest.join(code, guestWho)).message).toMatchObject({ type: "room", you: guestWho.playerId });
    expect(await movedGuest.next((m) => m.type === "realtime")).toEqual(WELCOME);
    movedGuest.socket.send(Uint8Array.from([9]));
    await waitFor(() => movedGuest.binary.some((b) => b[0] === 1 && b[1] === 9));
  });

  it("starts the realtime VM when a realtime room is created, and a start waits until the pool answers", async () => {
    // A stand-in for the VM: its port is taken now, and it answers /health only once started.
    const vm: Server = createServer((request, response) => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(request.url === "/health" ? { pool: "realtime", build: "rt-1" } : {}));
    });
    const reserved = createServer();
    await new Promise<void>((resolve) => reserved.listen(0, "127.0.0.1", resolve));
    const address = reserved.address();
    if (address === null || typeof address === "string") throw new Error("no TCP address");
    const { port } = address;
    await new Promise((resolve) => reserved.close(resolve));
    const url = `http://127.0.0.1:${port}`;
    let wakes = 0;
    const standard = await startServer({
      pool: {
        pool: "standard",
        games: [GAME, REALTIME_GAME],
        handOff: {
          realtimeUrl: url,
          timeoutMs: 15_000,
          wake: async () => {
            wakes++;
          },
        },
      },
    });
    harnesses.push(standard);

    const code = await createRoom(standard, REALTIME_GAME.id);
    expect(wakes).toBe(1);
    await createRoom(standard, REALTIME_GAME.id);
    expect(wakes).toBe(1); // throttled
    await createRoom(standard, GAME.id);
    expect(wakes).toBe(1); // an event-pool game needs no VM

    const host = await ready(standard);
    await host.join(code);
    host.send({ type: "start" });
    expect(await host.next((m) => m.type === "room" && m.room.status === "starting")).toBeDefined();
    // The VM "boots" while the start waits.
    setTimeout(() => vm.listen(port, "127.0.0.1"), 300); // after the first health check failed
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url });
    await new Promise((resolve) => vm.close(resolve));
  }, 20_000);

  it("goes back to Lobby and tells the host when the realtime pool does not answer", async () => {
    const { standard } = await pools({ realtimeUrl: "http://127.0.0.1:9" });
    const code = await createRoom(standard, REALTIME_GAME.id);
    const host = await ready(standard);
    await host.join(code);
    host.send({ type: "start" });
    expect(await host.next((m) => m.type === "error")).toEqual({ type: "error", reason: "start-failed" });
    expect(await host.next((m) => m.type === "room" && m.room.status === "lobby")).toBeDefined();
    // The dashboard's busy count (ADR-0013 → Signals).
    const busy = logLines(standard).filter((l) => l.message === "lobby busy");
    expect(busy).toEqual([
      expect.objectContaining({ severity: "WARNING", game: REALTIME_GAME.id, reason: "realtime-unavailable" }),
    ]);
  });

  it("logs the realtime pool's metrics line: the game's rooms, players, messages, reconnects and tick p99", async () => {
    const { standard, realtime } = await pools();
    const code = await createRoom(standard, REALTIME_GAME.id);
    const who = identity();
    const host = await ready(standard);
    await host.join(code, who);
    host.send({ type: "start" });
    await host.next(isMigrate);
    const moved = await ready(realtime);
    await moved.join(code, who);
    moved.socket.send(Uint8Array.from([7, 8]));
    await waitFor(() => moved.binary.some((b) => b[1] === 7));
    // The connection drops and comes back: a reconnect.
    moved.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const back = await ready(realtime);
    await back.join(code, who);

    realtime.logs.length = 0;
    realtime.server.reportMetrics();
    const lines = logLines(realtime);
    expect(lines).toEqual([
      expect.objectContaining({
        severity: "INFO",
        message: "room server metrics",
        game: REALTIME_GAME.id,
        rooms: 1,
        players: 1,
        reconnects: 1,
        tickP99Ms: 1.5,
      }),
    ]);
    // hello and join are not a member's; the game message is.
    expect(lines[0]?.messages).toBeGreaterThanOrEqual(1);
    for (const label of ["roomId", "playerId", "ip", "ipHash"]) expect(lines[0]).not.toHaveProperty(label);

    // A new minute starts empty but for the room itself.
    realtime.logs.length = 0;
    realtime.server.reportMetrics();
    expect(logLines(realtime)).toEqual([
      expect.objectContaining({ rooms: 1, players: 1, messages: 0, reconnects: 0, tickP99Ms: 1.5 }),
    ]);
  });

  it("refuses a start from a guest, and of a game the realtime pool does not run", async () => {
    const { standard } = await pools();
    const code = await createRoom(standard, REALTIME_GAME.id);
    await (await ready(standard)).join(code);
    const guest = await ready(standard);
    await guest.join(code);
    guest.send({ type: "start" });
    expect(await guest.next((m) => m.type === "error")).toEqual({ type: "error", reason: "not-host" });

    const eventRoom = await createRoom(standard, GAME.id);
    const host = await ready(standard);
    await host.join(eventRoom);
    host.send({ type: "start" });
    expect(await host.next((m) => m.type === "error")).toEqual({ type: "error", reason: "start-failed" });
  });

  it("creates no rooms on the realtime pool, and ignores game messages from a connection that has not joined", async () => {
    const { realtime } = await pools();
    const response = await fetch(`${realtime.url}/api/rooms`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ gameId: REALTIME_GAME.id }),
    });
    expect(response.status).toBe(404);
    const stranger = await ready(realtime);
    stranger.socket.send(Uint8Array.from([1]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(stranger.binary).toEqual([]);
  });

  it("closes a connection that sends a binary frame to a pool without a game runtime", async () => {
    const { standard } = await pools();
    const client = await ready(standard);
    client.socket.send(Uint8Array.from([1]));
    expect(await client.closed).toBe(1003);
  });
});

/** A store that records every put and holds puts of realtime records until released (then fails them if asked). */
function gatedStore(failRealtime = false) {
  const inner = memoryRoomStore();
  const puts: string[] = [];
  const { promise: gate, resolve: release } = Promise.withResolvers<void>();
  let held = false;
  const store: RoomStore = {
    create: (record) => inner.create(record),
    get: (code) => inner.get(code),
    deleteExpired: (now) => inner.deleteExpired(now),
    put: async (record, expected) => {
      puts.push(`${record.location.pool} ${record.status}`);
      if (record.location.pool === "realtime" && record.status === "starting") {
        held = true;
        await gate;
        if (failRealtime) throw new Error("store unavailable");
      }
      return inner.put(record, expected);
    },
  };
  return { store, puts, release, isHeld: () => held };
}

describe("hand-off records", () => {
  it("writes nothing after the realtime record, even when a member leaves during that write", async () => {
    const gated = gatedStore();
    const { standard, realtime } = await pools({ store: gated.store });
    const code = await createRoom(standard, REALTIME_GAME.id);
    const host = await ready(standard);
    await host.join(code);
    const guest = await ready(standard);
    await guest.join(code);
    host.send({ type: "start" });
    await waitFor(gated.isHeld);
    const before = gated.puts.length;
    guest.send({ type: "leave" }); // persisted during the write before the fix: the last write won
    await new Promise((resolve) => setTimeout(resolve, 50));
    gated.release();
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
    expect(gated.puts.slice(before - 1)).toEqual(["realtime starting"]);
    expect(await gated.store.get(code)).toMatchObject({ location: { pool: "realtime" }, epoch: 1 });
  });

  it("saves the close when everyone leaves during a hand-off write that then fails", async () => {
    const gated = gatedStore(true);
    const clock = { now: Date.UTC(2026, 11, 8, 12) };
    const { standard } = await pools({ store: gated.store, clock, tickMs: 10 });
    const code = await createRoom(standard, REALTIME_GAME.id);
    const host = await ready(standard);
    await host.join(code);
    host.send({ type: "start" });
    await waitFor(gated.isHeld);
    host.send({ type: "leave" });
    await new Promise((resolve) => setTimeout(resolve, 50)); // the leave lands, the room is empty
    clock.now += EMPTY_CLOSE_MS;
    await new Promise((resolve) => setTimeout(resolve, 50)); // a tick closes the empty room in memory
    gated.release(); // the hand-off write fails: before the fix, the close was never saved
    await waitFor(async () => (await gated.store.get(code))?.status === "closed");
    expect(await gated.store.get(code)).toMatchObject({ location: { pool: "standard" }, status: "closed" });
  });

  it("keeps the tick durations of a game whose room closes mid-minute in that minute's line", async () => {
    const clock = { now: Date.UTC(2026, 11, 8, 12) };
    const { standard, realtime } = await pools({ clock, tickMs: 10 });
    const code = await createRoom(standard, REALTIME_GAME.id);
    const who = identity();
    const host = await ready(standard);
    await host.join(code, who);
    host.send({ type: "start" });
    await host.next(isMigrate);
    const moved = await ready(realtime);
    await moved.join(code, who);
    moved.send({ type: "leave" });
    await new Promise((resolve) => setTimeout(resolve, 50)); // the leave lands, the room is empty
    clock.now += EMPTY_CLOSE_MS;
    await waitFor(() => realtime.logs.some((l) => l.includes('"room closed"')));
    realtime.logs.length = 0;
    realtime.server.reportMetrics();
    expect(logLines(realtime)).toEqual([
      expect.objectContaining({ message: "room server metrics", game: REALTIME_GAME.id, rooms: 0, tickP99Ms: 1.5 }),
    ]);
  });

  it("restarts the game of an in-game room read back by a new realtime process", async () => {
    const { store, standard, realtime } = await pools();
    const code = await createRoom(standard, REALTIME_GAME.id);
    const who = identity();
    const host = await ready(standard);
    await host.join(code, who);
    host.send({ type: "start" });
    await host.next(isMigrate);
    await (await ready(realtime)).join(code, who);
    await waitFor(async () => (await store.get(code))?.status === "inGame");

    const echo = echoRuntime();
    const restarted = await startServer({
      store,
      pool: { pool: "realtime", games: [REALTIME_GAME], createsRooms: false, runtime: echo.runtime },
    });
    harnesses.push(restarted);
    const back = await ready(restarted);
    expect((await back.join(code, who)).message).toMatchObject({ room: { status: "inGame" } });
    expect(await back.next((m) => m.type === "realtime")).toEqual(WELCOME);
    expect(echo.events).toEqual(["start probe-realtime"]);
  });

  it("undoes an unfinished start when the standard pool reads a Starting record back", async () => {
    const { store, standard } = await pools();
    const code = await createRoom(standard, REALTIME_GAME.id);
    const who = identity();
    await (await ready(standard)).join(code, who);
    await waitFor(async () => (await store.get(code))?.members.length === 1);
    const record = await store.get(code);
    if (record === null) throw new Error("no record");
    await store.put({ ...record, status: "starting" }, record);

    const restarted = await startServer({ store, pool: { pool: "standard", games: [GAME, REALTIME_GAME] } });
    harnesses.push(restarted);
    const back = await ready(restarted);
    expect((await back.join(code, who)).message).toMatchObject({ room: { status: "lobby" } });
    expect(restarted.logs.some((l) => l.includes("unfinished start hand-off undone"))).toBe(true);
  });

  it("sends a claimed room back to Lobby when the realtime pool cannot run its game", async () => {
    const { store, standard, realtime } = await pools();
    const code = await createRoom(standard, GAME.id);
    const who = identity();
    await (await ready(standard)).join(code, who);
    await waitFor(async () => (await store.get(code))?.members.length === 1);
    const record = await store.get(code);
    if (record === null) throw new Error("no record");
    await store.put(
      {
        ...record,
        status: "starting",
        location: { pool: "realtime", hostUrl: realtime.url, build: "test" },
        epoch: 1,
      },
      record,
    );
    const moved = await ready(realtime);
    expect((await moved.join(code, who)).message).toMatchObject({ room: { status: "lobby" } });
    expect(realtime.logs.some((l) => l.includes("no runtime for the room's game"))).toBe(true);
  });
});

describe("game channel limits", () => {
  it("drops game messages over the per-connection rate and logs it once", async () => {
    const { standard, realtime } = await pools();
    const code = await createRoom(standard, REALTIME_GAME.id);
    const who = identity();
    const host = await ready(standard);
    await host.join(code, who);
    host.send({ type: "start" });
    await host.next(isMigrate);
    const player = await ready(realtime);
    await player.join(code, who);
    await waitFor(() => player.binary.length > 0); // the seats broadcast
    player.binary.length = 0;
    // The harness clock stands still, so the bucket never refills: 800 pass, the rest drop.
    for (let i = 0; i < 900; i++) player.socket.send(Uint8Array.from([1]));
    await waitFor(() => player.binary.length >= 800);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(player.binary).toHaveLength(800);
    expect(realtime.logs.filter((l) => l.includes("game messages dropped over the rate limit"))).toHaveLength(1);
  });

  it("logs a game message the game drops, without its payload", async () => {
    const { standard, realtime } = await pools();
    const code = await createRoom(standard, REALTIME_GAME.id);
    const who = identity();
    const host = await ready(standard);
    await host.join(code, who);
    host.send({ type: "start" });
    await host.next(isMigrate);
    const player = await ready(realtime);
    await player.join(code, who);
    player.socket.send(Uint8Array.from([0xde, 0xad]));
    player.socket.send(Uint8Array.from([0xde, 0xad]));
    await waitFor(() => realtime.logs.some((l) => l.includes("invalid game message dropped")));
    const lines = realtime.logs.filter((l) => l.includes("invalid game message dropped"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"reason":"invalid"');
  });
});
