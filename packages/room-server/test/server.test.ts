// Integration tests of the room server (ADR-0011 level 5): HTTP API, control channel, limits and
// logs against the real server with in-memory adapters.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOST_AWAY_MS, ROOM_CODE_ALPHABET } from "@pet-game/room-core";
import type { RoomView, ServerMessage } from "@pet-game/room-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { RECORD_TTL_MS, type RoomStore, fileRoomStore, memoryRoomStore } from "../src/index.ts";
import { Client, GAME, type Harness, ORIGIN, createRoom, identity, logLines, startServer } from "./harness.ts";

let h: Harness;
const clients: Client[] = [];

async function ready(): Promise<Client> {
  const client = await Client.ready(h);
  clients.push(client);
  return client;
}

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await h?.close();
});

const isRoom = (m: ServerMessage): m is Extract<ServerMessage, { type: "room" }> => m.type === "room";
const names = (room: RoomView) => room.members.map((m) => m.nickname);

/** A code no room has: same alphabet, almost surely free. */
const UNKNOWN_CODE = ROOM_CODE_ALPHABET.slice(-6);

describe("health", () => {
  it("answers 200 at /health", async () => {
    h = await startServer();
    const response = await fetch(`${h.url}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      build: "test",
      pool: "standard",
      draining: false,
      rooms: 0,
      inGameMoves: false,
    });
  });
});

describe("create and join", () => {
  it("creates a room, and two players see each other in the lobby", async () => {
    h = await startServer();
    const code = await createRoom(h);
    expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);

    const host = await ready();
    const first = await host.join(code, identity("Оля"));
    expect(first.message).toMatchObject({
      type: "room",
      you: first.who.playerId,
      room: { code, hostId: first.who.playerId },
    });

    const guest = await ready();
    const second = await guest.join(`${code.slice(0, 3).toLowerCase()}-${code.slice(3)}`, identity("Andrii"));
    expect(second.message.type).toBe("room");
    if (second.message.type !== "room") return;
    expect(names(second.message.room)).toEqual(["Оля", "Andrii"]);
    expect(second.message.room.members.map((m) => m.seat)).toEqual([0, 1]);

    const update = await host.next(
      (m): m is Extract<ServerMessage, { type: "room" }> => isRoom(m) && m.room.members.length === 2,
    );
    expect(names(update.room)).toEqual(["Оля", "Andrii"]);
    expect(update.seq).toBeGreaterThan(first.message.type === "room" ? first.message.seq : 0);
  });

  it("writes the room record on create and on join, with only the token's hash", async () => {
    h = await startServer();
    const code = await createRoom(h);
    expect(await h.store.get(code)).toMatchObject({
      code,
      status: "lobby",
      members: [],
      location: { pool: "standard", build: "test" },
    });
    const who = identity();
    await (await ready()).join(code, who);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const record = await h.store.get(code);
    expect(record?.members).toHaveLength(1);
    expect(record?.hostId).toBe(who.playerId);
    expect(JSON.stringify(record)).not.toContain(who.identityToken);
  });

  it("answers room-not-found for an unknown or malformed code", async () => {
    h = await startServer();
    const client = await ready();
    expect((await client.join(UNKNOWN_CODE)).message).toEqual({ type: "error", reason: "room-not-found" });
    expect((await client.join("nope")).message).toEqual({ type: "error", reason: "room-not-found" });
  });

  it("refuses an invalid nickname", async () => {
    h = await startServer();
    const code = await createRoom(h);
    expect((await (await ready()).join(code, identity("   "))).message).toEqual({
      type: "error",
      reason: "invalid-nickname",
    });
  });

  it("refuses a second join on the same connection", async () => {
    h = await startServer();
    const code = await createRoom(h);
    const client = await ready();
    await client.join(code);
    expect((await client.join(code)).message).toEqual({ type: "error", reason: "invalid-message" });
  });

  it("refuses a join with a known playerId but another token", async () => {
    h = await startServer();
    const code = await createRoom(h);
    const who = identity();
    await (await ready()).join(code, who);
    const impostor = { ...who, identityToken: identity().identityToken };
    expect((await (await ready()).join(code, impostor)).message).toEqual({
      type: "error",
      reason: "identity-mismatch",
    });
  });

  it("refuses unknown games and malformed create requests", async () => {
    h = await startServer();
    const post = (body: string) =>
      fetch(`${h.url}/api/rooms`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body,
      });
    expect((await post(JSON.stringify({ gameId: "chess" }))).status).toBe(400);
    expect(await (await post(JSON.stringify({ gameId: "chess" }))).json()).toEqual({ error: "unknown-game" });
    expect((await post("{")).status).toBe(400);
    expect((await post(JSON.stringify({ gameId: "probe-event", extra: 1 }))).status).toBe(400);
    expect((await post("x".repeat(2_000))).status).toBe(400);
  });

  it("fails room creation for the drill's game once it created the injected count, and only for that game", async () => {
    h = await startServer({
      fault: { gameId: GAME.id, rooms: 1 },
      pool: { pool: "standard", games: [GAME, { ...GAME, id: "probe-other" }] },
    });
    await createRoom(h); // the release's smoke
    const post = (gameId: string) =>
      fetch(`${h.url}/api/rooms`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ gameId }),
      });
    const canary = await post(GAME.id);
    expect(canary.status).toBe(503);
    expect(await canary.json()).toEqual({ error: "fault-injected" });
    expect((await post("probe-other")).status).toBe(201);
    expect(h.logs.some((l) => l.includes("room creation failed by injection"))).toBe(true);
  });
});

describe("handshake and invalid messages", () => {
  it("rejects a client whose protocol range is not supported and closes", async () => {
    h = await startServer();
    const client = await Client.open(h);
    clients.push(client);
    client.send({ type: "hello", protocol: { min: 99, max: 100 }, build: "future" });
    expect(await client.next((m) => m.type === "reject")).toEqual({ type: "reject", reason: "protocol-unsupported" });
    expect(await client.closed).toBe(1008);
  });

  it("drops messages before hello, malformed JSON, schema failures and oversized messages, and keeps the room", async () => {
    h = await startServer();
    const code = await createRoom(h);
    const early = await Client.open(h);
    clients.push(early);
    early.send({ type: "join", code, ...identity() });
    expect(await early.next((m) => m.type === "error")).toEqual({ type: "error", reason: "invalid-message" });

    const host = await ready();
    await host.join(code);
    for (const bad of [
      "{",
      JSON.stringify({ type: "kick", playerId: "not-a-uuid" }),
      JSON.stringify({ type: "nope" }),
      "x".repeat(5_000),
    ]) {
      host.send(bad);
      expect(await host.next((m) => m.type === "error")).toEqual({ type: "error", reason: "invalid-message" });
    }
    const guest = await ready();
    expect((await guest.join(code)).message.type).toBe("room");
    expect(h.logs.some((l) => l.includes("invalid control message dropped"))).toBe(true);
  });

  it("closes a connection that sends a frame over 16 KiB", async () => {
    h = await startServer();
    const client = await ready();
    client.send("x".repeat(17 * 1024));
    expect(await client.closed).toBe(1009);
  });
});

describe("origins", () => {
  it("refuses a WebSocket upgrade from a foreign origin", async () => {
    h = await startServer();
    await expect(Client.open(h, "https://evil.example")).rejects.toThrow(/403/);
  });

  it("refuses API calls from a foreign origin and answers CORS preflights for allowed ones", async () => {
    h = await startServer();
    const foreign = await fetch(`${h.url}/api/rooms`, {
      method: "POST",
      headers: { origin: "https://evil.example" },
      body: "{}",
    });
    expect(foreign.status).toBe(403);
    const preflight = await fetch(`${h.url}/api/rooms`, { method: "OPTIONS", headers: { origin: ORIGIN } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    const bare = await fetch(`${h.url}/api/rooms`, { method: "OPTIONS" });
    expect(bare.headers.get("access-control-allow-origin")).toBeNull();
    const code = await createRoom(h);
    expect(code).toHaveLength(6);
  });
});

describe("rate limits", () => {
  it("refuses the 11th join attempt in a minute from one IP, and allows it again a minute later", async () => {
    h = await startServer();
    const code = await createRoom(h);
    const results: string[] = [];
    for (let i = 0; i < 11; i++) {
      const client = await ready();
      const { message } = await client.join(code, identity(`p${i}`));
      results.push(message.type === "error" ? message.reason : message.type);
    }
    expect(results.slice(0, 10)).toEqual(Array(10).fill("room"));
    expect(results[10]).toBe("rate-limited");

    h.clock.now += 60_000;
    expect((await (await ready()).join(code)).message.type).toBe("room");
    expect(h.logs.some((l) => l.includes('"action":"join"'))).toBe(true);
  });

  it("refuses join attempts past 60 an hour from one IP, even with the minute's limit unspent", async () => {
    h = await startServer();
    const client = await ready();
    const reasons: string[] = [];
    // Ten a minute for six minutes spends the 60; the hour bucket refills one a minute meanwhile.
    for (let minute = 0; minute <= 6; minute++) {
      for (let i = 0; i < 10; i++) {
        const { message } = await client.join(UNKNOWN_CODE);
        reasons.push(message.type === "error" ? message.reason : message.type);
      }
      h.clock.now += 60_000;
    }
    expect(reasons.slice(0, 66)).toEqual(Array(66).fill("room-not-found"));
    expect(reasons.slice(66)).toEqual(Array(4).fill("rate-limited"));
  });

  it("does not charge a member's reconnects to the join limit", async () => {
    h = await startServer();
    const code = await createRoom(h);
    const who = identity();
    for (let i = 0; i < 15; i++) expect((await (await ready()).join(code, who)).message.type).toBe("room");
    expect((await (await ready()).join(code, identity("Sam"))).message.type).toBe("room");
  });

  it("refuses the 6th room created in a minute from one IP with 429", async () => {
    h = await startServer();
    for (let i = 0; i < 5; i++) await createRoom(h);
    const response = await fetch(`${h.url}/api/rooms`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ gameId: "probe-event" }),
    });
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "rate-limited" });
  });

  it("refuses every lookup for the rest of the hour once failed lookups reach the cap", async () => {
    // The real cap is 600 an hour; one test IP cannot get there under its own 60-an-hour join limit.
    h = await startServer({ limits: { failedLookupsPerHour: 3 } });
    const code = await createRoom(h);
    const client = await ready();
    for (let i = 0; i < 3; i++)
      expect((await client.join(UNKNOWN_CODE)).message).toEqual({ type: "error", reason: "room-not-found" });
    expect((await client.join(code)).message).toEqual({ type: "error", reason: "rate-limited" });
    expect(h.logs.some((l) => l.includes('"severity":"ERROR"') && l.includes("hourly cap"))).toBe(true);

    h.clock.now += 3_600_000; // the clock starts on the hour: this is the next hour
    expect((await client.join(code)).message.type).toBe("room");
  });
});

describe("browser identity across connections", () => {
  it("moves the member to a second connection and tells the first it was replaced", async () => {
    h = await startServer();
    const code = await createRoom(h);
    const who = identity();
    const firstTab = await ready();
    await firstTab.join(code, who);
    const secondTab = await ready();
    const { message } = await secondTab.join(code, who);
    expect(message).toMatchObject({ type: "room", room: { members: [{ playerId: who.playerId, connected: true }] } });
    expect(await firstTab.next((m) => m.type === "removed")).toEqual({ type: "removed", reason: "replaced" });
    expect(await firstTab.closed).toBe(1000);
  });

  it("keeps a disconnected member's seat and reconnects it with the same identity", async () => {
    h = await startServer();
    const code = await createRoom(h);
    const host = await ready();
    const hostWho = identity("Host");
    await host.join(code, hostWho);
    const guestWho = identity("Guest");
    const guest = await ready();
    await guest.join(code, guestWho);
    guest.close();
    const away = await host.next(
      (m): m is Extract<ServerMessage, { type: "room" }> =>
        isRoom(m) && m.room.members.some((x) => x.playerId === guestWho.playerId && !x.connected),
    );
    expect(away.room.members[1]?.seat).toBe(1);
    const back = await ready();
    const { message } = await back.join(code, guestWho);
    expect(message).toMatchObject({
      type: "room",
      room: { members: [{}, { playerId: guestWho.playerId, seat: 1, connected: true }] },
    });
  });

  it("drops a member whose connection answers no heartbeat, keeps its seat and logs the room (#315)", async () => {
    h = await startServer({ heartbeatMs: 50 });
    const code = await createRoom(h);
    const host = await ready();
    await host.join(code, identity("Host"));
    const guestWho = identity("Guest");
    const guest = await ready();
    await guest.join(code, guestWho);
    guest.socket.pause(); // reads nothing more, so it answers no ping: a path that died unseen
    const away = await host.next(
      (m): m is Extract<ServerMessage, { type: "room" }> =>
        isRoom(m) && m.room.members.some((x) => x.playerId === guestWho.playerId && !x.connected),
    );
    expect(away.room.members[1]?.seat).toBe(1);
    expect(logLines(h)).toContainEqual(
      expect.objectContaining({
        severity: "WARNING",
        message: "connection dropped: no answer to the heartbeat",
        roomId: code,
        playerId: guestWho.playerId,
      }),
    );
  });

  it("does not seat a connection that closed while its room was read from the store", async () => {
    const shared = memoryRoomStore();
    const first = await startServer({ store: shared });
    const code = await createRoom(first);
    await first.close();
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    const slow: RoomStore = { ...shared, get: async (c) => gate.then(() => shared.get(c)) };
    h = await startServer({ store: slow });
    const gone = await ready();
    gone.send({ type: "join", code, ...identity("Оля") });
    await new Promise((resolve) => setTimeout(resolve, 50)); // the join is waiting on the store
    gone.close();
    await gone.closed;
    await new Promise((resolve) => setTimeout(resolve, 50)); // the server saw the close
    release();
    const { message } = await (await ready()).join(code, identity("Sam"));
    if (!isRoom(message)) throw new Error(`no lobby: ${JSON.stringify(message)}`);
    expect(names(message.room)).toEqual(["Sam"]);
  });

  it("passes the host on after 30 s away", async () => {
    h = await startServer({ tickMs: 20 });
    const code = await createRoom(h);
    const host = await ready();
    const hostWho = identity("Host");
    await host.join(code, hostWho);
    const guest = await ready();
    const guestWho = identity("Guest");
    await guest.join(code, guestWho);
    host.close();
    await guest.next((m) => isRoom(m) && m.room.members.some((x) => !x.connected));
    h.clock.now += HOST_AWAY_MS;
    const update = await guest.next(
      (m): m is Extract<ServerMessage, { type: "room" }> => isRoom(m) && m.room.hostId === guestWho.playerId,
    );
    expect(update.room.hostId).toBe(guestWho.playerId);
  });
});

describe("leave and host actions", () => {
  it("lets the host kick a member and refuses kicks from others", async () => {
    h = await startServer();
    const code = await createRoom(h);
    const host = await ready();
    const hostWho = identity("Host");
    await host.join(code, hostWho);
    const guest = await ready();
    const guestWho = identity("Guest");
    await guest.join(code, guestWho);

    guest.send({ type: "kick", playerId: hostWho.playerId });
    expect(await guest.next((m) => m.type === "error")).toEqual({ type: "error", reason: "not-host" });

    host.send({ type: "kick", playerId: guestWho.playerId });
    expect(await guest.next((m) => m.type === "removed")).toEqual({ type: "removed", reason: "kicked" });
    const update = await host.next(
      (m): m is Extract<ServerMessage, { type: "room" }> => isRoom(m) && m.room.members.length === 1,
    );
    expect(names(update.room)).toEqual(["Host"]);
  });

  it("removes a member who leaves and hands the host role on", async () => {
    h = await startServer();
    const code = await createRoom(h);
    const host = await ready();
    await host.join(code, identity("Host"));
    const guest = await ready();
    const guestWho = identity("Guest");
    await guest.join(code, guestWho);
    host.send({ type: "leave" });
    expect(await host.next((m) => m.type === "removed")).toEqual({ type: "removed", reason: "left" });
    const update = await guest.next(
      (m): m is Extract<ServerMessage, { type: "room" }> => isRoom(m) && m.room.members.length === 1,
    );
    expect(update.room.hostId).toBe(guestWho.playerId);
  });

  it("refuses member actions from a connection that has not joined", async () => {
    h = await startServer();
    const client = await ready();
    client.send({ type: "leave" });
    expect(await client.next((m) => m.type === "error")).toEqual({ type: "error", reason: "not-a-member" });
  });
});

describe("logs", () => {
  it("never contain an identity token or the client's IP address", async () => {
    h = await startServer();
    const code = await createRoom(h);
    const who = identity("Оля");
    const client = await ready();
    await client.join(code, who);
    // Invalid messages that carry the token must not echo it into the logs either.
    client.send(JSON.stringify({ type: "join", code, ...who, extra: true }));
    await client.next((m) => m.type === "error");
    const other = await ready();
    await other.join(code, { ...who, identityToken: identity().identityToken });
    client.close();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(h.logs.length).toBeGreaterThan(3);
    expect(h.logs.some((l) => l.includes(who.playerId))).toBe(true);
    for (const line of h.logs) {
      expect(line).not.toContain(who.identityToken);
      expect(line).not.toContain("127.0.0.1");
      expect(() => JSON.parse(line)).not.toThrow();
    }
  });
});

describe("metrics line", () => {
  it("counts the standard pool's rooms, players and members' messages per game, and nothing for an idle minute", async () => {
    h = await startServer();
    h.server.reportMetrics();
    expect(h.logs.filter((l) => l.includes("room server metrics"))).toEqual([]);

    const code = await createRoom(h);
    const a = await ready();
    await a.join(code, identity("A"));
    const b = await ready();
    await b.join(code, identity("B"));
    b.send({ type: "leave" });
    await b.next((m) => m.type === "removed");
    h.logs.length = 0;
    h.server.reportMetrics();
    const [line, ...rest] = logLines(h);
    expect(rest).toEqual([]);
    expect(line).toEqual({
      severity: "INFO",
      time: expect.any(String),
      message: "room server metrics",
      build: "test",
      game: GAME.id,
      rooms: 1,
      players: 1,
      messages: 1,
      reconnects: 0,
    });
  });
});

const postError = (body: string, headers: Record<string, string> = {}) =>
  fetch(`${h.url}/api/client-errors`, {
    method: "POST",
    headers: { "content-type": "text/plain", origin: ORIGIN, ...headers },
    body,
  });
const errorBody = (message = "TypeError: x is undefined") =>
  JSON.stringify({ message, stack: `${message}\n    at f (https://game.snailz3.com/assets/a.js:1:2)`, page: "/room" });
const errorEvents = () =>
  logLines(h).filter(
    (l) => l["@type"] === "type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent",
  );

describe("client errors", () => {
  it("logs a posted error as an Error Reporting event of the web service, without the IP", async () => {
    h = await startServer();
    const response = await postError(errorBody());
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(errorEvents()).toEqual([
      expect.objectContaining({
        severity: "ERROR",
        message: expect.stringContaining("TypeError: x is undefined\n    at f"),
        component: "web-client",
        serviceContext: { service: "web" },
      }),
    ]);
    for (const line of h.logs) expect(line).not.toContain("127.0.0.1");
  });

  it("samples repeats of one error: logged once a minute, answered 204 each time", async () => {
    h = await startServer();
    expect((await postError(errorBody())).status).toBe(204);
    expect((await postError(errorBody())).status).toBe(204);
    expect((await postError(errorBody("another"))).status).toBe(204);
    expect(errorEvents()).toHaveLength(2);
    h.clock.now += 60_000;
    expect((await postError(errorBody())).status).toBe(204);
    expect(errorEvents()).toHaveLength(3);
  });

  it("refuses bodies over 4 KB, malformed reports and foreign origins", async () => {
    h = await startServer();
    expect((await postError(JSON.stringify({ message: "x", stack: "y".repeat(4_100) }))).status).toBe(400);
    expect((await postError("not json")).status).toBe(400);
    expect((await postError(JSON.stringify({ message: "boom", ip: "1.2.3.4" }))).status).toBe(400);
    expect((await postError(errorBody(), { origin: "https://evil.example" })).status).toBe(403);
    expect(errorEvents()).toEqual([]);
  });

  it("refuses the 11th report in a minute from one IP with 429", async () => {
    h = await startServer();
    for (let i = 0; i < 10; i++) expect((await postError(errorBody(`error ${i}`))).status).toBe(204);
    expect((await postError(errorBody("error 10"))).status).toBe(429);
    h.clock.now += 60_000;
    expect((await postError(errorBody("error 11"))).status).toBe(204);
  });

  it("logs at most 60 reports a minute per process", async () => {
    h = await startServer({ limits: { clientErrorsPerIp: [{ capacity: 1_000, perMs: 60_000 }] } });
    for (let i = 0; i < 61; i++) expect((await postError(errorBody(`error ${i}`))).status).toBe(204);
    expect(errorEvents()).toHaveLength(60);
  });

  it("does not mark an error the process limit refused: it is logged once the limit allows", async () => {
    h = await startServer({
      limits: {
        clientErrorsPerIp: [{ capacity: 1_000, perMs: 60_000 }],
        clientErrorsPerProcess: [{ capacity: 1, perMs: 1_000 }],
      },
    });
    expect((await postError(errorBody("first"))).status).toBe(204);
    expect((await postError(errorBody("second"))).status).toBe(204); // refused by the process limit
    expect(errorEvents()).toHaveLength(1);
    h.clock.now += 1_000;
    expect((await postError(errorBody("second"))).status).toBe(204);
    expect(errorEvents()).toHaveLength(2);
  });

  it("is not served on the realtime pool", async () => {
    h = await startServer({ pool: { pool: "realtime", games: [GAME], createsRooms: false } });
    expect((await postError(errorBody())).status).toBe(404);
  });
});

describe("file RoomStore", () => {
  it("keeps records across a restart and serves the open room again", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rooms-"));
    try {
      const path = join(dir, "rooms");
      const clock = { now: Date.UTC(2026, 11, 8, 12) };
      h = await startServer({ store: fileRoomStore(path), clock });
      const code = await createRoom(h);
      const who = identity("Оля");
      const first = await ready();
      await first.join(code, who);
      first.close();
      for (const c of clients.splice(0)) c.close();
      await h.close();

      h = await startServer({ store: fileRoomStore(path), clock });
      const again = await ready();
      const { message } = await again.join(code, who);
      expect(message).toMatchObject({
        type: "room",
        room: { code, hostId: who.playerId, members: [{ playerId: who.playerId, seat: 0 }] },
      });
    } finally {
      await h.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("answers a join after a store read that takes longer than 2 s (a stalled disk; #266)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rooms-"));
    try {
      const path = join(dir, "rooms");
      const clock = { now: Date.UTC(2026, 11, 8, 12) };
      h = await startServer({ store: fileRoomStore(path), clock });
      const code = await createRoom(h);
      await h.close();

      const files = fileRoomStore(path);
      const stalled: RoomStore = {
        ...files,
        get: async (c) => {
          await new Promise((resolve) => setTimeout(resolve, 2_500));
          return files.get(c);
        },
      };
      h = await startServer({ store: stalled, clock });
      const { message } = await (await ready()).join(code);
      expect(message).toMatchObject({ type: "room", room: { code } });
    } finally {
      await h.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("deletes closed records 24 h after closing and never reissues a held code", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rooms-"));
    try {
      const store = fileRoomStore(join(dir, "rooms"));
      const record = {
        code: "K7MQ4X",
        gameId: "probe-event",
        status: "closed" as const,
        limits: { maxPlayers: 2, seatHoldMs: 60_000 },
        hostId: null,
        members: [],
        location: { pool: "standard" as const, hostUrl: "http://localhost", build: "test" },
        createdAt: 0,
        lastActivityAt: 0,
        closedAt: 1_000,
        epoch: 0,
      };
      expect(await store.create(record)).toBe(true);
      expect(await store.create({ ...record, status: "lobby", closedAt: null })).toBe(false);
      expect(await store.deleteExpired(1_000 + RECORD_TTL_MS - 1)).toBe(0);
      expect(await fileRoomStore(join(dir, "rooms")).get("K7MQ4X")).toMatchObject({ code: "K7MQ4X" });
      expect(await store.deleteExpired(1_000 + RECORD_TTL_MS)).toBe(1);
      expect(await fileRoomStore(join(dir, "rooms")).get("K7MQ4X")).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
