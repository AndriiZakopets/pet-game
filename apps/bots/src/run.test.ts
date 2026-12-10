// End to end without a browser (ADR-0011 level 5): both room servers in this process sharing a
// store, the real probe squares on the `sync-realtime` kit, and bots over each game channel.
import { probeRealtimeGame } from "@pet-game/probe-definition";
import { probeRealtime } from "@pet-game/probe-manifest";
import {
  type GameRuntime,
  type RoomServer,
  type RoomServerOptions,
  createRoomServer,
  jsonLogger,
  memoryRoomStore,
} from "@pet-game/room-server";
import { DEFAULT_REALTIME_CONFIG } from "@pet-game/sync-realtime";
import { startRealtimeRoom } from "@pet-game/sync-realtime/server";
import { type DatagramTransport, createWebRtcTransport } from "@pet-game/transport-webrtc";
import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, type ServerMessage } from "@pet-game/room-protocol";
import { DEFAULT_ARGS } from "./args.ts";
import { runBots } from "./run.ts";

/** The realtime app's runtime, inline: an app does not import another app. */
const runtime: GameRuntime = {
  start: (gameId, output) => {
    if (gameId !== probeRealtime.id) return null;
    const room = startRealtimeRoom({
      game: probeRealtimeGame,
      config: DEFAULT_REALTIME_CONFIG,
      broadcast: output.broadcast,
    });
    return {
      welcome: {
        type: "realtime",
        tickHz: probeRealtimeGame.tickHz,
        simVersion: probeRealtimeGame.simVersion,
        config: DEFAULT_REALTIME_CONFIG,
      },
      setSeats: (seats) => room.setSeats(seats),
      receive: (seat, bytes, reply) => room.receive(seat, bytes, reply),
      stop: () => room.stop(),
    };
  },
};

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

describe("bots", () => {
  it.each(["webrtc", "websocket"] as const)(
    "play the probe squares through the hand-off over %s",
    async (transport) => {
      const url = await stack(transport === "webrtc");
      const summary = await runBots(
        { ...DEFAULT_ARGS, url, players: 2, durationMs: 1_500, transport },
        probeRealtimeGame,
      );
      expect(summary.problems).toEqual([]);
      expect(summary.bots.map((b) => b.seat)).toEqual([0, 1]);
      for (const bot of summary.bots) {
        expect(bot.transport).toBe(transport);
        // 256 snapshots a second for 1.5 s; a loaded CI runner may lose a few.
        expect(bot.snapshots).toBeGreaterThan(100);
        expect(bot.frames).toBeGreaterThan(30);
      }
    },
    30_000,
  );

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

  it("plays until stopped with --duration=0", async () => {
    const url = await stack(false);
    const controller = new AbortController();
    const lines: string[] = [];
    const run = runBots(
      { ...DEFAULT_ARGS, url, players: 1, durationMs: 0, transport: "websocket" },
      probeRealtimeGame,
      {
        log: (line) => {
          lines.push(line);
          if (line.startsWith("playing")) setTimeout(() => controller.abort(), 1_000);
        },
        signal: controller.signal,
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
