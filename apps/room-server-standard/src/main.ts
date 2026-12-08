// The standard pool's room server (ADR-0007 → `apps/room-server-standard`): every lobby and
// event-driven game, on Cloud Run in the cloud and on localhost under `pnpm dev`.
import { fileURLToPath } from "node:url";
import { probeEvent } from "@pet-game/probe-manifest";
import { createRoomServer, fileRoomStore, jsonLogger, memoryRoomStore } from "@pet-game/room-server";
import { parseConfig } from "./config.ts";

/** Local e2e only: every browser context shares one IP, and the suite creates and joins many rooms. */
const RELAXED_LIMITS = {
  createPerIp: [{ capacity: 1_000, perMs: 60_000 }],
  joinPerIp: [{ capacity: 1_000, perMs: 60_000 }],
  connectionsPerIp: 1_000,
};

const defaultStoreFile = fileURLToPath(new URL("../../../.local/rooms.json", import.meta.url));
const config = parseConfig(process.argv.slice(2), process.env, defaultStoreFile);
const logger = jsonLogger({ env: config.lineage, build: config.build, pool: "standard" });

const server = createRoomServer({
  build: config.build,
  pool: "standard",
  publicUrl: config.publicUrl,
  games: [probeEvent],
  store: config.store.kind === "file" ? fileRoomStore(config.store.path) : memoryRoomStore(),
  allowedOrigins: config.allowedOrigins,
  trustProxy: config.trustProxy,
  logger,
  ...(config.relaxedLimits ? { limits: RELAXED_LIMITS } : {}),
});

await server.listen(config.port, config.host);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
