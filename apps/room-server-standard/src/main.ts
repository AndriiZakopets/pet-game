// The standard pool's room server (ADR-0007 → `apps/room-server-standard`): every lobby and
// event-driven game, on Cloud Run in the cloud and on localhost under `pnpm dev`.
import { fileURLToPath } from "node:url";
import {
  createRoomServer,
  httpRealtimePool,
  instanceStarter,
  jsonLogger,
  manifestSource,
  metadataToken,
  openRoomStore,
} from "@pet-game/room-server";
import { parseConfig } from "./config.ts";
import { MANIFESTS } from "./games.ts";

/** Local e2e only: every browser context shares one IP, and the suite creates and joins many rooms. */
const RELAXED_LIMITS = {
  createPerIp: [{ capacity: 1_000, perMs: 60_000 }],
  joinPerIp: [{ capacity: 1_000, perMs: 60_000 }],
  connectionsPerIp: 1_000,
};

const defaultStoreDir = fileURLToPath(new URL("../../../.local/rooms", import.meta.url));
const config = parseConfig(process.argv.slice(2), process.env, defaultStoreDir);
const token = metadataToken();
const logger = jsonLogger({ env: config.lineage, build: config.build, pool: "standard" });

const server = createRoomServer({
  build: config.build,
  pool: "standard",
  publicUrl: config.publicUrl,
  games: MANIFESTS,
  // In the cloud the realtime pool is an on-demand VM: start it, and wait up to the start timeout (ADR-0007: 90 s).
  handOff: {
    realtimeUrl: config.realtimeUrl,
    timeoutMs: config.startTimeoutMs,
    pool: httpRealtimePool(config.realtimeVm === null ? {} : { wake: instanceStarter(config.realtimeVm, token) }),
  },
  store: openRoomStore(config.store, config.lineage, token),
  ...(config.manifestUrl === null ? {} : { manifest: { read: manifestSource(config.manifestUrl, { token }) } }),
  allowedOrigins: config.allowedOrigins,
  trustProxy: config.trustProxy,
  logger,
  ...(config.relaxedLimits ? { limits: RELAXED_LIMITS } : {}),
  fault: config.fault,
});

try {
  await server.listen(config.port, config.host);
} catch (error) {
  logger.log("ERROR", "room server failed to listen", { port: config.port, error: String(error) });
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
