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
});
