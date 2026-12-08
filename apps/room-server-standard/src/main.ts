// The standard pool's room server (ADR-0007 → `apps/room-server-standard`): every lobby and
// event-driven game, on Cloud Run in the cloud and on localhost under `pnpm dev`.
import { fileURLToPath } from "node:url";
import { probeEvent } from "@pet-game/probe-manifest";
import { createRoomServer, fileRoomStore, jsonLogger, memoryRoomStore } from "@pet-game/room-server";
import { parseConfig } from "./config.ts";

const defaultStoreFile = fileURLToPath(new URL("../../../.local/rooms.json", import.meta.url));
const config = parseConfig(process.argv.slice(2), process.env, defaultStoreFile);
const logger = jsonLogger({ build: config.build, pool: "standard" });

const server = createRoomServer({
  build: config.build,
  pool: "standard",
  publicUrl: config.publicUrl,
  games: [probeEvent],
  store: config.store.kind === "file" ? fileRoomStore(config.store.path) : memoryRoomStore(),
  allowedOrigins: config.allowedOrigins,
  trustProxy: config.trustProxy,
  logger,
});

await server.listen(config.port);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
