// Configuration of the standard pool's room server, from flags and environment variables. Pure:
// `main.ts` passes `process.argv` and `process.env` in.
import { type FaultInjection, type StoreConfig, parseFaultInjection, parseStoreConfig } from "@pet-game/room-server";

export interface Config {
  readonly port: number;
  /** The address to listen on: loopback locally; `HOST=0.0.0.0` in a container (Cloud Run). */
  readonly host: string;
  readonly build: string;
  /** The lineage (GLOSSARY): `local`, `ci`, `pr-<n>`, `staging`, `production`; the `env` field of every log line. */
  readonly lineage: string;
  readonly publicUrl: string;
  readonly allowedOrigins: readonly string[];
  readonly trustProxy: boolean;
  /** Create, join and connection limits raised for local e2e runs, where every browser shares one IP. */
  readonly relaxedLimits: boolean;
  /** `file`: the file `RoomStore` in `path` (local default); `memory`: nothing kept (tests); `firestore`: the cloud. */
  readonly store: StoreConfig;
  /** The lineage's release manifest, a `gs://` URL or a file; `null`: the process never drains. */
  readonly manifestUrl: string | null;
  /** The realtime pool's room server that a starting realtime game is handed off to (ADR-0017). */
  readonly realtimeUrl: string;
  /** The realtime VM this pool starts (`projects/<p>/zones/<z>/instances/<name>`); `null` locally. */
  readonly realtimeVm: string | null;
  /** The rollback drill's injected fault (staging only; refused on production); `null`: none. */
  readonly fault: FaultInjection | null;
}

/** The web shell's local origins: Vite's dev server and `vite preview`. */
export const LOCAL_ORIGINS = ["http://localhost:5173", "http://localhost:4173"] as const;
export const DEFAULT_PORT = 8787;
export const DEFAULT_HOST = "127.0.0.1";
/** `apps/room-server-realtime` under `pnpm dev`. */
export const DEFAULT_REALTIME_URL = "http://localhost:8788";

/**
 * Flags win over environment variables:
 * `--port=` / `PORT`, `HOST`, `--store=file|memory|firestore|emulator` / `ROOM_STORE` (Firestore: `GOOGLE_CLOUD_PROJECT`, `FIRESTORE_EMULATOR_HOST`), `--store-dir=` / `ROOM_STORE_DIR`,
 * `ALLOWED_ORIGINS` (comma-separated), `REALTIME_URL`, `REALTIME_VM`, `MANIFEST_URL`, `BUILD`, `LINEAGE`, `PUBLIC_URL`, `TRUST_PROXY=1`,
 * `FAULT_INJECTION=<gameId>:<rooms>` (the rollback drill; refused when `LINEAGE` is `production`). `--relaxed-limits` (a flag
 * only, so no deployed environment variable can turn it on) raises the per-IP create, join and connection
 * limits for local e2e runs.
 */
export function parseConfig(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  defaultStoreDir: string,
): Config {
  const flags = new Map<string, string>();
  let relaxedLimits = false;
  for (const arg of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(arg);
    if (match?.[1] !== undefined && match[2] !== undefined) flags.set(match[1], match[2]);
    else if (arg === "--relaxed-limits") relaxedLimits = true;
    else if (arg.startsWith("--")) throw new Error(`unknown argument ${arg}; flags take the form --name=value`);
  }
  for (const name of flags.keys()) {
    if (!["port", "store", "store-dir"].includes(name)) throw new Error(`unknown flag --${name}`);
  }

  const portText = flags.get("port") ?? env["PORT"] ?? String(DEFAULT_PORT);
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error(`invalid port ${portText}`);

  const store = parseStoreConfig(
    flags.get("store") ?? env["ROOM_STORE"] ?? "file",
    flags.get("store-dir") ?? env["ROOM_STORE_DIR"] ?? defaultStoreDir,
    env,
  );
  const manifestUrl = env["MANIFEST_URL"] === undefined || env["MANIFEST_URL"] === "" ? null : env["MANIFEST_URL"];

  const origins = env["ALLOWED_ORIGINS"]
    ?.split(",")
    .map((o) => o.trim())
    .filter((o) => o !== "");
  const lineage = env["LINEAGE"] ?? "local";
  return {
    port,
    host: env["HOST"] ?? DEFAULT_HOST,
    build: env["BUILD"] ?? "local",
    lineage,
    publicUrl: env["PUBLIC_URL"] ?? `http://localhost:${port}`,
    allowedOrigins: origins === undefined || origins.length === 0 ? LOCAL_ORIGINS : origins,
    trustProxy: env["TRUST_PROXY"] === "1",
    relaxedLimits,
    store,
    manifestUrl,
    realtimeUrl: env["REALTIME_URL"] ?? DEFAULT_REALTIME_URL,
    realtimeVm: env["REALTIME_VM"] === undefined || env["REALTIME_VM"] === "" ? null : env["REALTIME_VM"],
    fault: parseFaultInjection(env["FAULT_INJECTION"], lineage),
  };
}
