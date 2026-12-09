// Integration tests of the start hand-off (ADR-0017 → Room runtime; ADR-0007 → `RoomHandoff`):
// a standard and a realtime room server sharing one store, with a fake game runtime that echoes.
import type { GameManifest } from "@pet-game/game-contract";
import type { ServerMessage } from "@pet-game/room-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { type GameRuntime, type RoomStore, memoryRoomStore } from "../src/index.ts";
import { Client, GAME, type Harness, ORIGIN, createRoom, identity, startServer } from "./harness.ts";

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
        receive: (seat, bytes, reply) => reply(Uint8Array.from([seat ?? 0xee, ...bytes])),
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

async function pools(options: { realtimeUrl?: string; store?: RoomStore } = {}) {
  const store = options.store ?? memoryRoomStore();
  const echo = echoRuntime();
  const realtime = await startServer({
    store,
    pool: { pool: "realtime", games: [REALTIME_GAME], createsRooms: false, runtime: echo.runtime },
  });
  harnesses.push(realtime);
  const standard = await startServer({
    store,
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

  it("goes back to Lobby and tells the host when the realtime pool does not answer", async () => {
    const { standard } = await pools({ realtimeUrl: "http://127.0.0.1:9" });
    const code = await createRoom(standard, REALTIME_GAME.id);
    const host = await ready(standard);
    await host.join(code);
    host.send({ type: "start" });
    expect(await host.next((m) => m.type === "error")).toEqual({ type: "error", reason: "start-failed" });
    expect(await host.next((m) => m.type === "room" && m.room.status === "lobby")).toBeDefined();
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
