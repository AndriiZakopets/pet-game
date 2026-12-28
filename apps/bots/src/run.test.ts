// End to end without a browser (ADR-0011 level 5): both room servers in this process sharing a
// store, the real probe squares on the `sync-realtime` kit, and bots over each game channel.
import { createProbeRealtimeGame, probeRealtimeGame } from "@pet-game/probe-definition";
import { createServer as createNetServer } from "node:net";
import { probeEvent, probeRealtime } from "@pet-game/probe-manifest";
import {
  type GameRuntime,
  type RoomServer,
  type RoomServerOptions,
  createRoomServer,
  jsonLogger,
  memoryRoomStore,
} from "@pet-game/room-server";
import type { ReleaseManifest } from "@pet-game/release-manifest";
import { DEFAULT_REALTIME_CONFIG, type RealtimeGame } from "@pet-game/sync-realtime";
import { startRealtimeRoom } from "@pet-game/sync-realtime/server";
import { type DatagramTransport, createWebRtcTransport } from "@pet-game/transport-webrtc";
import { createServer as createHttpServer } from "node:http";
import { attachWebSocketServer } from "@pet-game/transport-ws";
import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, type ServerMessage } from "@pet-game/room-protocol";
import { DEFAULT_ARGS } from "./args.ts";
import { hostCache } from "./lookup.ts";
import { type BotSummary, runBots } from "./run.ts";

/** The realtime app's runtime, inline (an app does not import another app), with its safe-point moves. */
function runtimeOf<S>(game: RealtimeGame<S>): GameRuntime {
  return {
    start: (gameId, output, from) => {
      if (gameId !== probeRealtime.id) return null;
      const state = from === undefined ? null : game.decodeState(new Uint8Array(Buffer.from(from.state, "base64")));
      const room = startRealtimeRoom({
        game,
        config: DEFAULT_REALTIME_CONFIG,
        sendEach: (encode) => output.sendEach((to) => encode({ id: to.id, version: to.protocol })),
        ...(from === undefined || state === null ? {} : { resume: { tick: from.tick, state, seats: from.seats } }),
      });
      return {
        welcome: {
          type: "realtime",
          tickHz: game.tickHz,
          simVersion: game.simVersion,
          config: DEFAULT_REALTIME_CONFIG,
        },
        resumed: state !== null,
        setSeats: (seats) => room.setSeats(seats),
        receive: (client, seat, bytes, reply) =>
          room.receive({ id: client.id, version: client.protocol }, seat, bytes, reply),
        disconnect: (id) => room.disconnect(id),
        freezeAtSafePoint: async () => {
          const at = await room.freezeAtSafePoint();
          if (at === null) return null;
          const encoded = Buffer.from(game.encodeState(at.state)).toString("base64");
          return { simVersion: game.simVersion, tick: at.tick, seats: [...at.seats.keys()], state: encoded };
        },
        thaw: () => room.thaw(),
        stop: () => room.stop(),
      };
    },
  };
}

/** A manifest naming one realtime build, the way a release names staging's. */
function release(build: string, url: string): ReleaseManifest {
  return {
    version: 1,
    lineage: "ci",
    deployables: {
      "room-server-realtime": { commit: "0".repeat(40), build, url, simVersions: { [probeRealtime.id]: 1 } },
    },
  };
}

const runtime = runtimeOf(probeRealtimeGame);

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).toReversed()) await close();
});

async function listen(
  options: Omit<RoomServerOptions, "build" | "publicUrl" | "allowedOrigins" | "trustProxy" | "logger">,
) {
  const server: RoomServer = createRoomServer({
    build: "test",
    publicUrl: "http://localhost:0",
    allowedOrigins: [],
    trustProxy: false,
    logger: jsonLogger({ build: "test" }, () => {}),
    ...options,
  });
  const address = await server.listen(0, "127.0.0.1");
  closers.push(() => server.close());
  return `http://127.0.0.1:${address.port}`;
}

/** A room server whose own URL is its public URL, so other processes can send members to it. */
async function listenTwice(options: Omit<RoomServerOptions, "publicUrl" | "allowedOrigins" | "trustProxy" | "logger">) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const server: RoomServer = createRoomServer({
    publicUrl: url,
    allowedOrigins: [],
    trustProxy: false,
    logger: jsonLogger({ build: options.build }, () => {}),
    // Every bot shares one IP, and each move is a fresh join at the next build.
    limits: { joinPerIp: [{ capacity: 1_000, perMs: 60_000 }], connectionsPerIp: 1_000 },
    ...options,
  });
  await server.listen(port, "127.0.0.1");
  closers.push(() => server.close());
  return { url, server };
}

async function freePort(): Promise<number> {
  const probe = createNetServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  if (address === null || typeof address === "string") throw new Error("no port");
  return address.port;
}

async function stack(webrtc: boolean): Promise<string> {
  const store = memoryRoomStore();
  let datagrams: DatagramTransport | undefined;
  if (webrtc) {
    datagrams = createWebRtcTransport({
      portRangeBegin: 40_200,
      portRangeEnd: 40_299,
      iceServers: [],
      bindAddress: "127.0.0.1",
    });
    const transport = datagrams;
    closers.push(() => transport.close());
  }
  const realtimeUrl = await listen({
    pool: "realtime",
    games: [probeRealtime],
    store,
    createsRooms: false,
    runtime,
    ...(datagrams === undefined ? {} : { datagrams }),
  });
  return listen({ pool: "standard", games: [probeRealtime], store, handOff: { realtimeUrl } });
}

/** A move's steps were each seen, in order: the socket opened, the build welcomed, the room answered. */
function expectMoveSteps(steps: BotSummary["lastMove"], gap: number | null): void {
  expect(steps).not.toBeNull();
  const { openMs, welcomeMs, resumedMs } = steps ?? { openMs: null, welcomeMs: null, resumedMs: null };
  expect(openMs).not.toBeNull();
  expect(welcomeMs).not.toBeNull();
  expect(resumedMs).not.toBeNull();
  expect(openMs ?? Infinity).toBeLessThanOrEqual(welcomeMs ?? -Infinity);
  expect(welcomeMs ?? Infinity).toBeLessThanOrEqual(resumedMs ?? -Infinity);
  expect(resumedMs).toBe(gap);
}

describe("bots", () => {
  it.each(["webrtc", "websocket"] as const)(
    "play the probe squares through the hand-off over %s",
    async (transport) => {
      const url = await stack(transport === "webrtc");
      // Play until every bot has the counts, not for a wall-clock window a loaded runner may not
      // fill (#254); `durationMs` is only the bound a stuck run fails at.
      const summary = await runBots(
        { ...DEFAULT_ARGS, url, players: 2, durationMs: 20_000, transport },
        probeRealtimeGame,
        { log: () => {}, until: (bots) => bots.every((b) => b.snapshots > 100 && b.frames > 30) },
      );
      expect(summary.problems).toEqual([]);
      expect(summary.bots.map((b) => b.seat)).toEqual([0, 1]);
      for (const bot of summary.bots) {
        expect(bot.transport).toBe(transport);
        expect(bot.snapshots).toBeGreaterThan(100);
        expect(bot.frames).toBeGreaterThan(30);
      }
    },
    30_000,
  );

  it("follow their room in a game to the next realtime build at a safe point and keep playing", async () => {
    // Two realtime builds and a manifest, the way a release moves staging from r1 to r2.
    const store = memoryRoomStore();
    const game = createProbeRealtimeGame({ safePointEveryMs: 250 });
    let manifest: ReleaseManifest | null = null;
    const read = { read: async () => manifest, pollMs: 3_600_000 };
    const r1 = await listenTwice({
      build: "r1",
      pool: "realtime",
      games: [probeRealtime],
      store,
      createsRooms: false,
      runtime: runtimeOf(game),
      inGameMoves: true,
      manifest: read,
    });
    const r2 = await listenTwice({
      build: "r2",
      pool: "realtime",
      games: [probeRealtime],
      store,
      createsRooms: false,
      runtime: runtimeOf(game),
      inGameMoves: true,
      manifest: read,
    });
    manifest = release("r1", r1.url);
    const url = await listen({
      pool: "standard",
      games: [probeRealtime],
      store,
      handOff: { realtimeUrl: r1.url },
      manifest: read,
    });
    await r1.server.pollManifest();

    const migrated: string[] = [];
    const run = runBots({ ...DEFAULT_ARGS, url, players: 2, durationMs: 2_500, transport: "websocket" }, game, {
      onMigrate: (bot, to) => migrated.push(`${bot} ${to}`),
      log: () => {},
      onPlaying: () => {
        setTimeout(() => {
          manifest = release("r2", r2.url);
          void r1.server.pollManifest();
          void r2.server.pollManifest();
        }, 500);
      },
    });
    const summary = await run;
    expect(summary.problems).toEqual([]);
    expect(summary.bots.map((b) => b.seat)).toEqual([0, 1]);
    for (const bot of summary.bots) {
      expect(bot.moves).toBe(1);
      expect(bot.migrates).toBe(2); // the start hand-off, then the move
      expect(bot.firstSeat).toBe(bot.seat);
      // Both builds knew the bot by its own playerId, in the same room.
      expect(bot.firstView).toEqual({ you: bot.playerId, code: summary.room });
      expect(bot.lastView).toEqual(bot.firstView);
      expect(bot.maxResumeGapMs).toBeLessThan(1_000);
      expectMoveSteps(bot.lastMove, bot.maxResumeGapMs);
      expect(bot.status).toBe("playing");
      // The last tick seen on r1 is the safe point the game moved at; r2 goes on after it.
      const [move] = bot.gameMoves;
      expect(move?.before?.tick).toBeGreaterThan(0);
      expect(move?.firstTickAfter).toBeGreaterThan(move?.before?.tick ?? Infinity);
      // Where it ended, and the simVersion it played (Form B reads both).
      expect(bot.url).toBe(r2.url);
      expect(bot.simVersion).toBe(game.simVersion);
    }
    // Each bot told of both migrates: the start hand-off to r1, then the move to r2. Both sides are
    // sorted: the ports are random, so r2's URL may sort before r1's (#205).
    expect(migrated.toSorted()).toEqual([`0 ${r1.url}`, `0 ${r2.url}`, `1 ${r1.url}`, `1 ${r2.url}`].toSorted());
    expect((await store.get(summary.room))?.location.build).toBe("r2");
  }, 30_000);

  it("wait in the lobby and follow their lobby room to the next build", async () => {
    const store = memoryRoomStore();
    let manifest: ReleaseManifest | null = null;
    const read = { read: async () => manifest, pollMs: 3_600_000 };
    const commit = "0".repeat(40);
    // As the pipeline does: s2 is first the candidate (deployed dark, not draining), then the build.
    const standard = (build: string, url: string, candidate?: { build: string; url: string }): ReleaseManifest => ({
      version: 1,
      lineage: "ci",
      deployables: {
        "room-server-standard": {
          commit,
          build,
          url,
          ...(candidate === undefined ? {} : { candidate: { commit, ...candidate } }),
        },
      },
    });
    const s1 = await listenTwice({ build: "s1", pool: "standard", games: [probeEvent], store, manifest: read });
    const s2 = await listenTwice({ build: "s2", pool: "standard", games: [probeEvent], store, manifest: read });
    manifest = standard("s1", s1.url, { build: "s2", url: s2.url });
    await s1.server.pollManifest();
    await s2.server.pollManifest();
    const summary = await runBots(
      { ...DEFAULT_ARGS, url: s1.url, game: probeEvent.id, players: 3, durationMs: 1_000, transport: "websocket" },
      probeRealtimeGame,
      {
        lobby: true,
        log: (line) => {
          if (!line.startsWith("playing")) return;
          manifest = standard("s2", s2.url);
          void s1.server.pollManifest();
          void s2.server.pollManifest();
        },
      },
    );
    expect(summary.problems).toEqual([]);
    for (const bot of summary.bots) {
      expect(bot.moves).toBe(1);
      expect(bot.maxResumeGapMs).toBeLessThan(1_000);
      expect(bot.gameMoves).toEqual([]);
      expectMoveSteps(bot.lastMove, bot.maxResumeGapMs);
    }
    expect(await store.get(summary.room)).toMatchObject({ status: "lobby", location: { build: "s2" } });
  }, 30_000);

  it("follow their lobby room to a host resolved before the release, with no lookup at the move (#223)", async () => {
    const store = memoryRoomStore();
    let manifest: ReleaseManifest | null = null;
    const read = { read: async () => manifest, pollMs: 3_600_000 };
    const commit = "0".repeat(40);
    const s1 = await listenTwice({ build: "s1", pool: "standard", games: [probeEvent], store, manifest: read });
    const s2 = await listenTwice({ build: "s2", pool: "standard", games: [probeEvent], store, manifest: read });
    // B's tag URL has a host name of its own, as room-standard's `b-<build>---…run.app` does.
    const s2Url = s2.url.replace("127.0.0.1", "b-s2.test");
    const asked: string[] = [];
    const hosts = hostCache(async (host) => {
      asked.push(host);
      if (host !== "b-s2.test") throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
      return [{ address: "127.0.0.1", family: 4 }];
    });
    await hosts.warm(s2Url);
    const entry = (build: string, url: string) => ({ commit, build, url });
    manifest = {
      version: 1,
      lineage: "ci",
      deployables: { "room-server-standard": { ...entry("s1", s1.url), candidate: entry("s2", s2Url) } },
    };
    await s1.server.pollManifest();
    await s2.server.pollManifest();
    const summary = await runBots(
      { ...DEFAULT_ARGS, url: s1.url, game: probeEvent.id, players: 3, durationMs: 1_000, transport: "websocket" },
      probeRealtimeGame,
      {
        lobby: true,
        hosts,
        log: (line) => {
          if (!line.startsWith("playing")) return;
          manifest = { version: 1, lineage: "ci", deployables: { "room-server-standard": entry("s2", s2Url) } };
          void s1.server.pollManifest();
          void s2.server.pollManifest();
        },
      },
    );
    expect(summary.problems).toEqual([]);
    for (const bot of summary.bots) {
      expect(bot.moves).toBe(1);
      expect(bot.url).toBe(s2Url);
    }
    expect(asked).toEqual(["b-s2.test"]); // the warm-up's lookup only
  }, 30_000);

  it("follow the hand-off to the realtime host at its address now, not an earlier one of the run (#257)", async () => {
    // The realtime VM gets a new address at each boot. An earlier room of the run looked its host up
    // while the VM was stopped (the old address, where nothing listens); this room's start boots it.
    // `localhost` stands in for `rt.`: the standard pool checks its health on the system resolver.
    const store = memoryRoomStore();
    const realtimeUrl = (
      await listen({ pool: "realtime", games: [probeRealtime], store, createsRooms: false, runtime })
    ).replace("127.0.0.1", "localhost");
    const url = await listen({ pool: "standard", games: [probeRealtime], store, handOff: { realtimeUrl } });
    let booted = false;
    const hosts = hostCache(async (host) => {
      if (host !== "localhost") throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
      return [{ address: booted ? "127.0.0.1" : "127.0.0.2", family: 4 }];
    });
    await new Promise<void>((done) => hosts.lookup("localhost", {}, () => done()));
    booted = true;
    const summary = await runBots(
      { ...DEFAULT_ARGS, url, players: 2, durationMs: 500, transport: "websocket" },
      probeRealtimeGame,
      { log: () => {}, hosts },
    );
    expect(summary.problems).toEqual([]);
    for (const bot of summary.bots) expect(bot.url).toBe(realtimeUrl);
  }, 30_000);

  it("say why the connection to their room's next build failed (#315)", async () => {
    const store = memoryRoomStore();
    let manifest: ReleaseManifest | null = null;
    const read = { read: async () => manifest, pollMs: 3_600_000 };
    const s1 = await listenTwice({ build: "s1", pool: "standard", games: [probeEvent], store, manifest: read });
    // The next build refuses every upgrade, as a server over its connection limit does.
    const http = createHttpServer((_, response) => response.writeHead(404).end());
    const ws = attachWebSocketServer(http, {
      path: "/ws",
      maxFrameBytes: 4_096,
      decide: () => ({ accept: false, status: 429 }),
      onConnection: () => {},
    });
    await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
    closers.push(() => new Promise<void>((done) => (ws.close(), http.close(() => done()))));
    const address = http.address();
    if (address === null || typeof address === "string") throw new Error("not listening");
    const s2Url = `http://127.0.0.1:${address.port}`;
    const s2 = { commit: "0".repeat(40), build: "s2", url: s2Url };
    const summary = await runBots(
      { ...DEFAULT_ARGS, url: s1.url, game: probeEvent.id, players: 2, durationMs: 1_000, transport: "websocket" },
      probeRealtimeGame,
      {
        lobby: true,
        log: (line) => {
          if (!line.startsWith("playing")) return;
          manifest = { version: 1, lineage: "ci", deployables: { "room-server-standard": s2 } };
          void s1.server.pollManifest();
        },
      },
    );
    expect(summary.problems).toEqual([
      "bot 1: control channel closed: 1006 (Unexpected server response: 429)",
      "bot 2: control channel closed: 1006 (Unexpected server response: 429)",
    ]);
  }, 30_000);

  it("end at once with the server's reject when it speaks no protocol version they do", async () => {
    const http = createHttpServer((request, response) => {
      response.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ code: "ABCDEF" }));
    });
    const ws = attachWebSocketServer(http, {
      path: "/ws",
      maxFrameBytes: 4_096,
      decide: () => ({ accept: true }),
      onConnection: (connection) =>
        connection.onMessage(() => connection.send(JSON.stringify({ type: "reject", reason: "protocol-unsupported" }))),
    });
    await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
    const address = http.address();
    if (address === null || typeof address === "string") throw new Error("not listening");
    const { port } = address;
    const started = performance.now();
    const summary = await runBots(
      { ...DEFAULT_ARGS, url: `http://127.0.0.1:${port}`, players: 2, transport: "websocket" },
      probeRealtimeGame,
    );
    ws.close();
    http.close();
    expect(summary.problems).toContain("bot 1: rejected protocol-unsupported");
    expect(performance.now() - started).toBeLessThan(5_000); // well before the start timeout
  });

  it("prints the room code and invite link before any bot joins", async () => {
    const url = await stack(false);
    const lines: string[] = [];
    const summary = await runBots(
      { ...DEFAULT_ARGS, url, web: "http://web.test", players: 1, durationMs: 200, transport: "websocket" },
      probeRealtimeGame,
      { log: (line) => lines.push(line) },
    );
    expect(lines[0]).toBe(`room ${summary.room}: http://web.test/join/${summary.room}`);
    expect(summary.problems).toEqual([]);
  }, 30_000);

  it("joins a room a person made and plays once the person starts it, past the start timeout", async () => {
    const url = await stack(false);
    const code = await createRoomAsPerson(url);
    const person = joinAsPerson(url, code, { startWhenMembers: 3, startDelayMs: 1_000 });
    const summary = await runBots(
      { ...DEFAULT_ARGS, url, room: code, players: 2, durationMs: 500, transport: "websocket" },
      probeRealtimeGame,
      { log: () => {}, startTimeoutMs: 200 },
    );
    person.close();
    expect(summary.room).toBe(code);
    expect(summary.problems).toEqual([]);
    expect(summary.bots.map((b) => b.seat)).toEqual([1, 2]);
  }, 30_000);

  it("ends the playing time as soon as `until` holds, with each bot's counts so far", async () => {
    const url = await stack(false);
    const started = performance.now();
    const seen: number[] = [];
    const summary = await runBots(
      { ...DEFAULT_ARGS, url, players: 2, durationMs: 60_000, transport: "websocket" },
      probeRealtimeGame,
      {
        log: () => {},
        until: (bots) => {
          seen.push(bots.length);
          return bots.every((b) => b.snapshots >= 20);
        },
      },
    );
    expect(performance.now() - started).toBeLessThan(20_000); // far before the 60 s upper bound
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((n) => n === 2)).toBe(true);
    expect(summary.problems).toEqual([]);
    for (const bot of summary.bots) expect(bot.snapshots).toBeGreaterThanOrEqual(20);
  }, 30_000);

  it("plays until stopped with --duration=0", async () => {
    const url = await stack(false);
    const controller = new AbortController();
    const lines: string[] = [];
    const run = runBots(
      { ...DEFAULT_ARGS, url, players: 1, durationMs: 0, transport: "websocket" },
      probeRealtimeGame,
      {
        log: (line) => lines.push(line),
        signal: controller.signal,
        // Only the signal ends a --duration=0 run: it fires on a count of snapshots, not after a
        // wall-clock second a loaded runner may not fill (#254).
        until: (bots) => {
          if ((bots[0]?.snapshots ?? 0) > 100) controller.abort();
          return false;
        },
      },
    );
    const summary = await run;
    expect(lines.some((l) => l.startsWith("playing"))).toBe(true);
    expect(summary.problems).toEqual([]);
    expect(summary.bots[0]?.snapshots).toBeGreaterThan(100);
  }, 30_000);
});

async function createRoomAsPerson(url: string): Promise<string> {
  const response = await fetch(`${url}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ gameId: probeRealtime.id }),
  });
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("code" in body) || typeof body.code !== "string")
    throw new Error("room create failed");
  return body.code;
}

/** A person in the web shell, reduced to the control channel: joins first (the host) and starts the room. */
function joinAsPerson(url: string, code: string, rule: { startWhenMembers: number; startDelayMs: number }) {
  const socket = new WebSocket(`${url.replace(/^http/, "ws")}/ws`);
  const state = { close: () => socket.close(1000) };
  let startQueued = false;
  const send = (message: unknown) => socket.send(JSON.stringify(message));
  socket.addEventListener("open", () =>
    send({ type: "hello", protocol: { min: PROTOCOL_VERSION, max: PROTOCOL_VERSION }, build: "test" }),
  );
  socket.addEventListener("message", (event: MessageEvent) => {
    if (typeof event.data !== "string") return;
    const message: unknown = JSON.parse(event.data);
    if (!isServerMessage(message)) return;
    if (message.type === "welcome") {
      send({
        type: "join",
        code,
        playerId: crypto.randomUUID(),
        identityToken: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url"),
        nickname: "person",
      });
    } else if (message.type === "room") {
      const members = message.room.members.filter((m) => m.connected).length;
      if (message.room.status === "lobby" && members >= rule.startWhenMembers && !startQueued) {
        startQueued = true;
        setTimeout(() => send({ type: "start" }), rule.startDelayMs);
      }
    }
  });
  return state;
}

function isServerMessage(value: unknown): value is ServerMessage {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}
