// Configuration of the standard pool's room server, from flags and environment variables. Pure:
// `main.ts` passes `process.argv` and `process.env` in.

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
  /** `file`: the file `RoomStore` in the directory `path` (local default); `memory`: nothing kept (tests). */
  readonly store: { readonly kind: "file"; readonly path: string } | { readonly kind: "memory" };
  /** The realtime pool's room server that a starting realtime game is handed off to (ADR-0017). */
  readonly realtimeUrl: string;
}

/** The web shell's local origins: Vite's dev server and `vite preview`. */
export const LOCAL_ORIGINS = ["http://localhost:5173", "http://localhost:4173"] as const;
export const DEFAULT_PORT = 8787;
export const DEFAULT_HOST = "127.0.0.1";
/** `apps/room-server-realtime` under `pnpm dev`. */
export const DEFAULT_REALTIME_URL = "http://localhost:8788";

/**
 * Flags win over environment variables:
 * `--port=` / `PORT`, `HOST`, `--store=file|memory` / `ROOM_STORE`, `--store-dir=` / `ROOM_STORE_DIR`,
 * `ALLOWED_ORIGINS` (comma-separated), `REALTIME_URL`, `BUILD`, `LINEAGE`, `PUBLIC_URL`, `TRUST_PROXY=1`. `--relaxed-limits` (a flag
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

  const storeKind = flags.get("store") ?? env["ROOM_STORE"] ?? "file";
  if (storeKind !== "file" && storeKind !== "memory") throw new Error(`invalid store ${storeKind}; use file or memory`);
  const store =
    storeKind === "memory"
      ? ({ kind: "memory" } as const)
      : ({ kind: "file", path: flags.get("store-dir") ?? env["ROOM_STORE_DIR"] ?? defaultStoreDir } as const);

  const origins = env["ALLOWED_ORIGINS"]
    ?.split(",")
    .map((o) => o.trim())
    .filter((o) => o !== "");
  return {
    port,
    host: env["HOST"] ?? DEFAULT_HOST,
    build: env["BUILD"] ?? "local",
    lineage: env["LINEAGE"] ?? "local",
    publicUrl: env["PUBLIC_URL"] ?? `http://localhost:${port}`,
    allowedOrigins: origins === undefined || origins.length === 0 ? LOCAL_ORIGINS : origins,
    trustProxy: env["TRUST_PROXY"] === "1",
    relaxedLimits,
    store,
    realtimeUrl: env["REALTIME_URL"] ?? DEFAULT_REALTIME_URL,
  };
}
