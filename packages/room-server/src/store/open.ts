// Which `RoomStore` a room-server process opens, from its configuration (pure parsing, then the
// adapter): the file store locally (ADR-0011 → `pnpm dev`), memory in tests, Firestore in the cloud
// or against the emulator (ADR-0007 → Room record store).
import { fileRoomStore } from "./file.ts";
import { firestoreRoomStore } from "./firestore.ts";
import { memoryRoomStore } from "./memory.ts";
import type { RoomStore } from "./types.ts";

export type StoreConfig =
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "memory" }
  /** `emulatorHost`: `FIRESTORE_EMULATOR_HOST` (host:port); absent in the cloud. */
  | { readonly kind: "firestore"; readonly projectId: string; readonly emulatorHost?: string };

/** The Firestore emulator's default address and a `demo-` project, which never reaches the cloud. */
export const EMULATOR_DEFAULTS = { host: "127.0.0.1:8080", projectId: "demo-pet-game" } as const;

/**
 * `kind` is `file` (in `fileDir`), `memory`, `firestore` or `emulator` (ADR-0011 → Local
 * development: Firestore's emulator, Java 21). Firestore takes its project from
 * `GOOGLE_CLOUD_PROJECT` and the emulator from `FIRESTORE_EMULATOR_HOST`; `emulator` defaults both.
 */
export function parseStoreConfig(
  kind: string,
  fileDir: string,
  env: Readonly<Record<string, string | undefined>>,
): StoreConfig {
  if (kind === "memory") return { kind: "memory" };
  if (kind === "file") return { kind: "file", path: fileDir };
  if (kind === "firestore") {
    const projectId = env["GOOGLE_CLOUD_PROJECT"];
    if (projectId === undefined || projectId === "") throw new Error("ROOM_STORE=firestore needs GOOGLE_CLOUD_PROJECT");
    const emulatorHost = env["FIRESTORE_EMULATOR_HOST"];
    return emulatorHost === undefined || emulatorHost === ""
      ? { kind: "firestore", projectId }
      : { kind: "firestore", projectId, emulatorHost };
  }
  if (kind === "emulator") {
    return {
      kind: "firestore",
      projectId: env["GOOGLE_CLOUD_PROJECT"] || EMULATOR_DEFAULTS.projectId,
      emulatorHost: env["FIRESTORE_EMULATOR_HOST"] || EMULATOR_DEFAULTS.host,
    };
  }
  throw new Error(`invalid store ${kind}; use file, memory, firestore or emulator`);
}

/** Opens the store; Firestore keeps the lineage's rooms under `lineages/{lineage}/rooms`. */
export function openRoomStore(config: StoreConfig, lineage: string, token: () => Promise<string>): RoomStore {
  if (config.kind === "memory") return memoryRoomStore();
  if (config.kind === "file") return fileRoomStore(config.path);
  const emulator = config.emulatorHost;
  return firestoreRoomStore({
    projectId: config.projectId,
    lineage,
    endpoint: emulator === undefined ? "https://firestore.googleapis.com" : `http://${emulator}`,
    token: emulator === undefined ? token : async () => null,
  });
}
