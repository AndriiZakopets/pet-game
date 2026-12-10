// Integration tests of the drain loop and the record's expected-epoch precondition (ADR-0007 →
// Drain by pull, `RoomHandoff`): processes of two builds share one store and read a manifest the
// test changes, the way a release moves staging from one build to the next.
import type { GameManifest } from "@pet-game/game-contract";
import type { ReleaseManifest } from "@pet-game/release-manifest";
import type { ServerMessage } from "@pet-game/room-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { type GameRuntime, type RoomStore, memoryRoomStore } from "../src/index.ts";
import { Client, GAME, type Harness, createRoom, identity, startServer } from "./harness.ts";

const SHA = "0123456789abcdef0123456789abcdef01234567";

const REALTIME_GAME: GameManifest = {
  id: "probe-realtime",
  players: { min: 1, max: 4 },
  hosting: { pool: "realtime" },
  catalog: { hidden: true },
};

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
    name(deployable: "room-server-standard" | "room-server-realtime", release: { build: string; url: string }) {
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
    expect(await health(old)).toEqual({ status: "ok", build: "1", pool: "standard", draining: false, rooms: 0 });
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
    expect(await health(old)).toEqual({ status: "ok", build: "1", pool: "standard", draining: true, rooms: 0 });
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

  it("keeps an in-game room where it is while its process drains", async () => {
    const store = memoryRoomStore();
    const m = manifest({ build: "1", url: "http://unused" }, { build: "r1", url: "http://unused" });
    const realtime = await start(store, "r1", m.option, {
      pool: { pool: "realtime", games: [REALTIME_GAME], createsRooms: false, runtime },
    });
    const standard = await start(store, "1", m.option, {
      pool: {
        pool: "standard",
        games: [GAME, REALTIME_GAME],
        handOff: { realtimeUrl: "http://127.0.0.1:9", timeoutMs: 1_000 },
      },
    });
    // The hand-off target comes from the manifest, not from the configured URL.
    m.name("room-server-realtime", { build: "r1", url: realtime.url });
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

    m.name("room-server-realtime", { build: "r2", url: "http://127.0.0.1:9" });
    await realtime.server.pollManifest();
    expect(await health(realtime)).toMatchObject({ draining: true, rooms: 1 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(player.received.some(isMigrate)).toBe(false);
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
