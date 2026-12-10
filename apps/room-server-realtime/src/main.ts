// The realtime pool's room server (ADR-0007 → `apps/room-server-realtime`): rooms of realtime
// games once they start, on the VM in the cloud and on localhost under `pnpm dev`. It creates no
// rooms: the standard pool hands a starting room off through the room record (ADR-0017).
import { fileURLToPath } from "node:url";
import { probeRealtimeGame } from "@pet-game/probe-definition";
import { probeRealtime } from "@pet-game/probe-manifest";
import { createRoomServer, jsonLogger, manifestSource, metadataToken, openRoomStore } from "@pet-game/room-server";
import { createWebRtcTransport } from "@pet-game/transport-webrtc";
import { parseConfig } from "./config.ts";
import { gameRuntime, realtimeGame, simVersionsOf } from "./runtime.ts";

/** The realtime games this build runs, by game id: the runtime's and `--sim-versions`'s one list. */
const GAMES = new Map([[probeRealtime.id, probeRealtimeGame]]);

// `main.js --sim-versions` prints the games' simVersions and exits: the release pipeline reads them
// off the build's own image into its manifest entry (scripts/release/deploy.sh sim-versions).
if (process.argv[2] === "--sim-versions") {
  console.log(JSON.stringify(simVersionsOf(GAMES)));
  process.exit(0);
}

/** Local e2e and bot runs only: every client shares one IP. */
const RELAXED_LIMITS = {
  joinPerIp: [{ capacity: 1_000, perMs: 60_000 }],
  connectionsPerIp: 1_000,
};

const defaultStoreDir = fileURLToPath(new URL("../../../.local/rooms", import.meta.url));
const config = parseConfig(process.argv.slice(2), process.env, defaultStoreDir);
const token = metadataToken();
const logger = jsonLogger({ env: config.lineage, build: config.build, pool: "realtime" });

const onSkip = (ticks: number) => logger.log("WARNING", "room loop fell behind and skipped ticks", { ticks });
const rtc = config.webrtc;
const datagrams =
  rtc === null
    ? undefined
    : createWebRtcTransport({
        portRangeBegin: rtc.portRangeBegin,
        portRangeEnd: rtc.portRangeEnd,
        iceServers: rtc.iceServers,
        ...(rtc.bindAddress === undefined ? {} : { bindAddress: rtc.bindAddress }),
      });

const server = createRoomServer({
  build: config.build,
  pool: "realtime",
  publicUrl: config.publicUrl,
  games: [probeRealtime],
  store: openRoomStore(config.store, config.lineage, token),
  ...(config.manifestUrl === null ? {} : { manifest: { read: manifestSource(config.manifestUrl, { token }) } }),
  allowedOrigins: config.allowedOrigins,
  trustProxy: config.trustProxy,
  logger,
  createsRooms: false,
  inGameMoves: config.inGameMoves,
  runtime: gameRuntime(
    new Map([...GAMES].map(([id, game]) => [id, realtimeGame(game, { config: config.realtime, onSkip })])),
  ),
  ...(datagrams === undefined ? {} : { datagrams }),
  ...(config.relaxedLimits ? { limits: RELAXED_LIMITS } : {}),
});

try {
  await server.listen(config.port, config.host);
} catch (error) {
  logger.log("ERROR", "room server failed to listen", { port: config.port, error: String(error) });
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void server.close().then(() => {
      datagrams?.close();
      process.exit(0);
    });
  });
}
