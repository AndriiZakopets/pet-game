// Integration tests of the start hand-off (ADR-0017 → Room runtime; ADR-0007 → `RoomHandoff`):
// a standard and a realtime room server sharing one store, with a fake game runtime that echoes.
import { EMPTY_CLOSE_MS } from "@pet-game/room-core";
import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION, type ServerMessage } from "@pet-game/room-protocol";
import { type Server, createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  type GameRuntime,
  type RealtimePool,
  type RoomGame,
  type RoomStore,
  httpRealtimePool,
  memoryRoomStore,
} from "../src/index.ts";
import {
  Client,
  GAME,
  type Harness,
  ORIGIN,
  createRoom,
  fakeRealtimePool,
  identity,
  logLines,
  startServer,
} from "./harness.ts";

const REALTIME_GAME: RoomGame = {
  id: "probe-realtime",
  players: { min: 1, max: 4 },
  hosting: { pool: "realtime" },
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

/**
 * A runtime whose game sends the seats when they change and answers [seat, ...bytes]. Sent 0xbc,
 * it sends every connection its protocol version instead.
 */
function echoRuntime() {
  const events: string[] = [];
  /** What the game's restart answers: `false` stands for a game frozen for a move. */
  const restart = { accepts: true };
  const runtime: GameRuntime = {
    start: (gameId, output) => {
      if (gameId !== REALTIME_GAME.id) return null;
      events.push(`start ${gameId}`);
      return {
        welcome: WELCOME,
        setSeats: (seats) => output.sendEach(() => Uint8Array.from([0xff, ...seats])),
        receive: (_from, seat, bytes, reply) => {
          if (bytes[0] === 0xde) return "invalid";
          if (bytes[0] === 0xbc) {
            output.sendEach((to) => Uint8Array.from([0xbc, to.protocol]));
            return null;
          }
          reply(Uint8Array.from([seat ?? 0xee, ...bytes]));
          return null;
        },
        // Two ticks a call: what the metrics line's tick p99 reads.
        drainTickDurations: () => [0.25, 1.5],
        disconnect: () => events.push("disconnect"),
        restart: () => {
          events.push(restart.accepts ? "restart" : "restart refused");
          return restart.accepts;
        },
        stop: () => events.push("stop"),
      };
    },
  };
  return { runtime, events, restart };
}

const harnesses: Harness[] = [];
const clients: Client[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  for (const h of harnesses.splice(0)) await h.close();
});

async function pools(
  options: {
    realtimeUrl?: string;
    store?: RoomStore;
    clock?: { now: number };
    tickMs?: number;
    realtimePool?: RealtimePool;
    timeoutMs?: number;
  } = {},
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
      handOff: {
        realtimeUrl: options.realtimeUrl ?? realtime.url,
        timeoutMs: options.timeoutMs ?? 1_000,
        pollMs: 10,
        ...(options.realtimePool === undefined ? {} : { pool: options.realtimePool }),
      },
    },
  });
  harnesses.push(standard);
  return { store, standard, realtime, events: echo.events, restart: echo.restart };
}

async function ready(h: Harness, protocol?: number): Promise<Client> {
  const client = await Client.ready(h, protocol);
  clients.push(client);
  return client;
}

/** The protocol versions the echo game sent a client in answer to 0xbc. */
const tagged = (c: Client) => c.binary.filter((b) => b[0] === 0xbc).map((b) => b[1]);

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

  it("sends each connection the game's bytes in its own protocol, and tells the game who left", async () => {
    const { standard, realtime, events } = await pools();
    const code = await createRoom(standard, REALTIME_GAME.id);
    const hostWho = identity("Оля");
    const guestWho = identity("Andrii");
    const host = await ready(standard);
    await host.join(code, hostWho);
    const guest = await ready(standard);
    await guest.join(code, guestWho);
    host.send({ type: "start" });
    await host.next(isMigrate);

    const current = await ready(realtime);
    await current.join(code, hostWho);
    const previous = await ready(realtime, MIN_PROTOCOL_VERSION);
    await previous.join(code, guestWho);
    current.socket.send(Uint8Array.from([0xbc]));
    await waitFor(() => tagged(current).length > 0 && tagged(previous).length > 0);
    expect([tagged(current), tagged(previous)]).toEqual([[PROTOCOL_VERSION], [MIN_PROTOCOL_VERSION]]);
    expect(events).not.toContain("disconnect");
    previous.socket.close();
    await waitFor(() => events.includes("disconnect"));
  });

  it("asks the HTTP pool's VM to start on a realtime room's creation, and a start waits until /health answers", async () => {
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
          pool: httpRealtimePool({
            wake: async () => {
              wakes++;
            },
          }),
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

const START_TIMEOUT_MS = 90_000;

/** Both pools on one fake clock, the standard pool waiting for a fake realtime pool (#50). */
async function startingPools(readyAt: number | null = Number.NEGATIVE_INFINITY) {
  const clock = { now: Date.UTC(2026, 11, 8, 12) };
  const fake = fakeRealtimePool(clock, readyAt);
  const both = await pools({ clock, tickMs: 10, realtimePool: fake.pool, timeoutMs: START_TIMEOUT_MS });
  return { ...both, clock, fake };
}

const isError = (m: ServerMessage) => m.type === "error";
const isStatus = (status: string) => (m: ServerMessage) => m.type === "room" && m.room.status === status;

/** A room in game on the realtime pool (#301), its host and its guest joined there. */
async function inGame() {
  const pair = await pools();
  const code = await createRoom(pair.standard, REALTIME_GAME.id);
  const hostWho = identity("Оля");
  const guestWho = identity("Andrii");
  const host = await ready(pair.standard);
  await host.join(code, hostWho);
  const guest = await ready(pair.standard);
  await guest.join(code, guestWho);
  host.send({ type: "start" });
  await host.next(isMigrate);
  const movedHost = await ready(pair.realtime);
  await movedHost.join(code, hostWho);
  const movedGuest = await ready(pair.realtime);
  await movedGuest.join(code, guestWho);
  return { ...pair, code, host: movedHost, guest: movedGuest, guestWho };
}

describe("restart (#301)", () => {
  it("restarts the running game for the host, with no answer and the room as it was", async () => {
    const { realtime, host, events } = await inGame();
    const before = host.received.length;
    host.send({ type: "restart" });
    await waitFor(() => events.includes("restart"));
    // A second press restarts again: each is the host's own request, taken between two ticks.
    host.send({ type: "restart" });
    await waitFor(() => events.filter((e) => e === "restart").length === 2);
    expect(host.received.slice(before).filter((m) => m.type === "error" || m.type === "room")).toEqual([]);
    expect(logLines(realtime).filter((l) => l["message"] === "game restarted")).toHaveLength(2);
  });

  it("refuses a guest's restart and the former host's after a transfer, and leaves the game alone", async () => {
    const { host, guest, guestWho, events } = await inGame();
    guest.send({ type: "restart" });
    expect(await guest.next((m) => m.type === "error")).toEqual({ type: "error", reason: "not-host" });
    host.send({ type: "transferHost", playerId: guestWho.playerId });
    // The restart in flight behind the transfer is checked against the new host.
    host.send({ type: "restart" });
    expect(await host.next((m) => m.type === "error")).toEqual({ type: "error", reason: "not-host" });
    expect(events).not.toContain("restart");
  });

  it("answers invalid-state when the game cannot restart now (frozen for a move), and in a lobby", async () => {
    const { standard, host, events, restart } = await inGame();
    restart.accepts = false;
    host.send({ type: "restart" });
    expect(await host.next((m) => m.type === "error")).toEqual({ type: "error", reason: "invalid-state" });
    expect(events).toContain("restart refused");

    const lobby = await createRoom(standard, REALTIME_GAME.id);
    const lobbyHost = await ready(standard);
    await lobbyHost.join(lobby);
    lobbyHost.send({ type: "restart" });
    expect(await lobbyHost.next((m) => m.type === "error")).toEqual({ type: "error", reason: "invalid-state" });
  });
});

describe("Starting (#50)", () => {
  it("asks for the VM start once when a realtime lobby is created, without waiting for it", async () => {
    const { standard, fake } = await startingPools();
    // The fake's wake never resolves: the create answers anyway.
    await createRoom(standard, REALTIME_GAME.id);
    expect(fake.calls.wakes).toBe(1);
    await createRoom(standard, REALTIME_GAME.id);
    expect(fake.calls.wakes).toBe(1); // the VM is starting already (throttled)
    await createRoom(standard, GAME.id);
    expect(fake.calls.wakes).toBe(1); // a standard-pool game needs no VM
  });

  it("hands off at once when the VM is ready at start: one health check, no wait", async () => {
    const { standard, realtime, fake } = await startingPools();
    const code = await createRoom(standard, REALTIME_GAME.id);
    const who = identity();
    const host = await ready(standard);
    await host.join(code, who);
    const started = performance.now();
    host.send({ type: "start" });
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(fake.calls.checks).toBe(1);
    const moved = await ready(realtime);
    expect((await moved.join(code, who)).message).toMatchObject({ room: { status: "inGame" } });
  });

  it("waits while the VM boots, asking it to start again, and hands off once it is ready", async () => {
    const { standard, realtime, clock, fake } = await startingPools(null);
    const code = await createRoom(standard, REALTIME_GAME.id);
    expect(fake.calls.wakes).toBe(1);
    const host = await ready(standard);
    await host.join(code);
    host.send({ type: "start" });
    expect(await host.next(isStatus("starting"))).toBeDefined();
    await waitFor(() => fake.calls.checks >= 2);
    clock.now += 45_000; // past WAKE_INTERVAL_MS, under the start timeout
    await waitFor(() => fake.calls.wakes === 2);
    fake.state.readyAt = clock.now; // the VM serves rooms now
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
  });

  it("goes back to Lobby after the start timeout with every member and seat, tells the host, and lets them retry", async () => {
    const { store, standard, realtime, clock, fake } = await startingPools(null);
    const code = await createRoom(standard, REALTIME_GAME.id);
    const host = await ready(standard);
    await host.join(code, identity("Оля"));
    const guest = await ready(standard);
    await guest.join(code, identity("Andrii"));
    host.send({ type: "start" });
    const before = await host.next(isStatus("starting"));
    clock.now += START_TIMEOUT_MS - 1;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(standard.logs.some((l) => l.includes("start hand-off failed"))).toBe(false);
    clock.now += 1;
    expect(await host.next(isError)).toEqual({ type: "error", reason: "start-failed" });
    const after = await host.next(isStatus("lobby"));
    if (after.type !== "room" || before.type !== "room") throw new Error("not a room view");
    expect(after.room.members).toEqual(before.room.members);
    expect(after.room.hostId).toBe(before.room.hostId);
    expect(guest.received.filter(isError)).toEqual([]); // only the host hears it
    expect(await store.get(code)).toMatchObject({ status: "lobby", location: { pool: "standard" } });
    // The dashboard's busy count (ADR-0013 → Signals).
    expect(logLines(standard).filter((l) => l.message === "lobby busy")).toEqual([
      expect.objectContaining({ severity: "WARNING", game: REALTIME_GAME.id, reason: "realtime-unavailable" }),
    ]);
    // The readiness wait stopped with the start.
    const checks = fake.calls.checks;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.calls.checks).toBeLessThanOrEqual(checks + 1);

    // Try again, with the VM up this time.
    fake.state.readyAt = clock.now;
    host.send({ type: "start" });
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
  });

  it("lets the host cancel while waiting, with no error, and refuses a guest's cancel", async () => {
    const { standard, fake } = await startingPools(null);
    const code = await createRoom(standard, REALTIME_GAME.id);
    const host = await ready(standard);
    await host.join(code);
    const guest = await ready(standard);
    await guest.join(code);
    host.send({ type: "start" });
    await host.next(isStatus("starting"));
    guest.send({ type: "cancelStart" });
    expect(await guest.next(isError)).toEqual({ type: "error", reason: "not-host" });
    host.send({ type: "cancelStart" });
    expect(await host.next(isStatus("lobby"))).toBeDefined();
    const checks = fake.calls.checks;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.calls.checks).toBeLessThanOrEqual(checks + 1); // the wait stopped
    expect(host.received.filter(isError)).toEqual([]);
    host.send({ type: "cancelStart" }); // nothing to cancel in Lobby
    expect(await host.next(isError)).toEqual({ type: "error", reason: "invalid-state" });
  });

  it("keeps one readiness wait per room when the host cancels and starts again", async () => {
    // A pool whose health checks hang until released: every wait running would have one in flight.
    let checks = 0;
    const { promise: answered, resolve: answer } = Promise.withResolvers<string | null>();
    const held: RealtimePool = {
      wake: () => Promise.resolve(),
      build: () => {
        checks += 1;
        return answered;
      },
    };
    const clock = { now: Date.UTC(2026, 11, 8, 12) };
    const { standard, realtime } = await pools({ clock, tickMs: 10, realtimePool: held, timeoutMs: START_TIMEOUT_MS });
    const code = await createRoom(standard, REALTIME_GAME.id);
    const host = await ready(standard);
    await host.join(code);
    for (let i = 0; i < 5; i++) {
      host.send({ type: "start" });
      await host.next(isStatus("starting"));
      host.send({ type: "cancelStart" });
      await host.next(isStatus("lobby"));
    }
    host.send({ type: "start" });
    await host.next(isStatus("starting"));
    expect(checks).toBe(1);
    answer("test"); // the one wait serves the last start
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
  });

  it("stops waiting for the realtime pool when the process closes", async () => {
    const { standard, fake } = await startingPools(null);
    const code = await createRoom(standard, REALTIME_GAME.id);
    const host = await ready(standard);
    await host.join(code);
    host.send({ type: "start" });
    await host.next(isStatus("starting"));
    await waitFor(() => fake.calls.checks >= 2);
    await standard.close();
    const checks = fake.calls.checks;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.calls.checks).toBeLessThanOrEqual(checks + 1);
  });

  it("refuses a cancel once the hand-off began", async () => {
    const gated = gatedStore();
    const clock = { now: Date.UTC(2026, 11, 8, 12) };
    const { standard, realtime } = await pools({ store: gated.store, clock, tickMs: 10 });
    const code = await createRoom(standard, REALTIME_GAME.id);
    const host = await ready(standard);
    await host.join(code);
    host.send({ type: "start" });
    await waitFor(gated.isHeld);
    host.send({ type: "cancelStart" });
    expect(await host.next(isError)).toEqual({ type: "error", reason: "invalid-state" });
    gated.release();
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
  });

  it("refuses a kick and a host transfer while Starting", async () => {
    const { standard } = await startingPools(null);
    const code = await createRoom(standard, REALTIME_GAME.id);
    const host = await ready(standard);
    await host.join(code);
    const guestWho = identity("Andrii");
    const guest = await ready(standard);
    await guest.join(code, guestWho);
    host.send({ type: "start" });
    await host.next(isStatus("starting"));
    host.send({ type: "kick", playerId: guestWho.playerId });
    expect(await host.next(isError)).toEqual({ type: "error", reason: "invalid-state" });
    host.send({ type: "transferHost", playerId: guestWho.playerId });
    expect(await host.next(isError)).toEqual({ type: "error", reason: "invalid-state" });
  });

  it("sends a member who missed the migrate on to the VM through the room record", async () => {
    const { standard, realtime } = await startingPools();
    const code = await createRoom(standard, REALTIME_GAME.id);
    const guestWho = identity("Andrii");
    const host = await ready(standard);
    await host.join(code, identity("Оля"));
    const guest = await ready(standard);
    await guest.join(code, guestWho);
    guest.close(); // the guest's tab closes before the start
    host.send({ type: "start" });
    expect(await host.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
    const back = await ready(standard);
    back.send({ type: "join", code, ...guestWho });
    expect(await back.next(isMigrate)).toEqual({ type: "migrate", url: realtime.url });
    const resumed = await ready(realtime);
    expect((await resumed.join(code, guestWho)).message).toMatchObject({
      type: "room",
      you: guestWho.playerId,
      room: { status: "inGame" },
    });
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
