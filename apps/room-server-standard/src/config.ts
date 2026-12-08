// Configuration of the standard pool's room server, from flags and environment variables. Pure:
// `main.ts` passes `process.argv` and `process.env` in.

export interface Config {
  readonly port: number;
  readonly build: string;
  readonly publicUrl: string;
  readonly allowedOrigins: readonly string[];
  readonly trustProxy: boolean;
  /** `file`: the file `RoomStore` at `storeFile` (local default); `memory`: nothing kept (tests). */
  readonly store: { readonly kind: "file"; readonly path: string } | { readonly kind: "memory" };
}

/** The web shell's local origins: Vite's dev server and `vite preview`. */
export const LOCAL_ORIGINS = ["http://localhost:5173", "http://localhost:4173"] as const;
export const DEFAULT_PORT = 8787;

/**
 * Flags win over environment variables:
 * `--port=` / `PORT`, `--store=file|memory` / `ROOM_STORE`, `--store-file=` / `ROOM_STORE_FILE`,
 * `ALLOWED_ORIGINS` (comma-separated), `BUILD`, `PUBLIC_URL`, `TRUST_PROXY=1`.
 */
export function parseConfig(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  defaultStoreFile: string,
): Config {
  const flags = new Map<string, string>();
  for (const arg of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(arg);
    if (match?.[1] !== undefined && match[2] !== undefined) flags.set(match[1], match[2]);
    else if (arg.startsWith("--")) throw new Error(`unknown argument ${arg}; flags take the form --name=value`);
  }
  for (const name of flags.keys()) {
    if (!["port", "store", "store-file"].includes(name)) throw new Error(`unknown flag --${name}`);
  }

  const portText = flags.get("port") ?? env["PORT"] ?? String(DEFAULT_PORT);
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error(`invalid port ${portText}`);

  const storeKind = flags.get("store") ?? env["ROOM_STORE"] ?? "file";
  if (storeKind !== "file" && storeKind !== "memory") throw new Error(`invalid store ${storeKind}; use file or memory`);
  const store =
    storeKind === "memory"
      ? ({ kind: "memory" } as const)
      : ({ kind: "file", path: flags.get("store-file") ?? env["ROOM_STORE_FILE"] ?? defaultStoreFile } as const);

  const origins = env["ALLOWED_ORIGINS"]
    ?.split(",")
    .map((o) => o.trim())
    .filter((o) => o !== "");
  return {
    port,
    build: env["BUILD"] ?? "local",
    publicUrl: env["PUBLIC_URL"] ?? `http://localhost:${port}`,
    allowedOrigins: origins === undefined || origins.length === 0 ? LOCAL_ORIGINS : origins,
    trustProxy: env["TRUST_PROXY"] === "1",
    store,
  };
}
