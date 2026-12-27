// Configuration of the realtime pool's room server, from flags and environment variables. Pure:
// `main.ts` passes `process.argv` and `process.env` in.
import { type StoreConfig, parseStoreConfig } from "@pet-game/room-server";
import { DEFAULT_REALTIME_CONFIG, type RealtimeConfig } from "@pet-game/sync-realtime";

export interface Config {
  readonly port: number;
  /** The address to listen on: loopback locally; `HOST=0.0.0.0` in a container. */
  readonly host: string;
  readonly build: string;
  /** The lineage (GLOSSARY): the `env` field of every log line. */
  readonly lineage: string;
  readonly publicUrl: string;
  readonly allowedOrigins: readonly string[];
  readonly trustProxy: boolean;
  /** Raised per-IP limits for local e2e and bot runs, where every client shares one IP. */
  readonly relaxedLimits: boolean;
  /** `file`: the file `RoomStore` in `path` (local default); `memory`: nothing kept (tests); `firestore`: the cloud. */
  readonly store: StoreConfig;
  /** The lineage's release manifest, a `gs://` URL or a file; `null`: the process never drains. */
  readonly manifestUrl: string | null;
  /** The UDP game channel; `null` with `--no-webrtc`, so every client falls back to WebSocket. */
  readonly webrtc: {
    readonly portRangeBegin: number;
    readonly portRangeEnd: number;
    readonly iceServers: readonly string[];
    readonly bindAddress: string | undefined;
  } | null;
  /** The kit's tunables sent to every client (ADR-0005 → Decision 8). */
  readonly realtime: RealtimeConfig;
  /** `IN_GAME_MOVES=1`: a drain moves rooms in a game at safe points (#142); off by default. */
  readonly inGameMoves: boolean;
  /**
   * `--hurtom-level=<id>`: every Hurtom room plays this level instead of the definition's. Local
   * test stacks only (the e2e's finished-game route, #301): a flag with no environment variable,
   * which no deploy passes, and refused with the cloud store. `null`: the definition's level.
   */
  readonly hurtomLevel: string | null;
}

export const LOCAL_ORIGINS = ["http://localhost:5173", "http://localhost:4173"] as const;
export const DEFAULT_PORT = 8788;
export const DEFAULT_HOST = "127.0.0.1";
/** ADR-0007: 40000–40099/udp on the VM; the same range locally. */
export const DEFAULT_UDP_PORTS = [40_000, 40_099] as const;

/** Environment overrides of the kit's tunables: `NETCODE_<NAME>`, for example `NETCODE_INPUT_DELAY_CAP_MS`. */
const NETCODE_ENV: Readonly<Record<keyof RealtimeConfig, string>> = {
  snapshotEvery: "NETCODE_SNAPSHOT_EVERY",
  inputDelayCapMs: "NETCODE_INPUT_DELAY_CAP_MS",
  idleAfterMs: "NETCODE_IDLE_AFTER_MS",
  freezeMs: "NETCODE_FREEZE_MS",
  redundantMs: "NETCODE_REDUNDANT_MS",
  maxAheadMs: "NETCODE_MAX_AHEAD_MS",
  pingEveryMs: "NETCODE_PING_EVERY_MS",
};

function integer(name: string, text: string, min: number, max: number): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`invalid ${name} ${text}`);
  return value;
}

function list(text: string | undefined): string[] {
  return (text ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter((o) => o !== "");
}

/**
 * Flags win over environment variables: `--port=` / `PORT`, `HOST`, `--store=file|memory|firestore|emulator` /
 * `ROOM_STORE` (Firestore: `GOOGLE_CLOUD_PROJECT`, `FIRESTORE_EMULATOR_HOST`), `--store-dir=` / `ROOM_STORE_DIR`, `ALLOWED_ORIGINS`, `MANIFEST_URL`, `BUILD`, `LINEAGE`,
 * `PUBLIC_URL`, `TRUST_PROXY=1`, `UDP_PORT_BEGIN`, `UDP_PORT_END`, `ICE_SERVERS` (comma-separated
 * STUN URLs), `RTC_BIND_ADDRESS` (default: `HOST` when it is loopback, else every interface), `NETCODE_*`, `IN_GAME_MOVES=1`. `--relaxed-limits`, `--no-webrtc` and `--hurtom-level=` are flags only.
 */
export function parseConfig(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  defaultStoreDir: string,
): Config {
  const flags = new Map<string, string>();
  let relaxedLimits = false;
  let webrtc = true;
  for (const arg of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(arg);
    if (match?.[1] !== undefined && match[2] !== undefined) flags.set(match[1], match[2]);
    else if (arg === "--relaxed-limits") relaxedLimits = true;
    else if (arg === "--no-webrtc") webrtc = false;
    else if (arg.startsWith("--")) throw new Error(`unknown argument ${arg}; flags take the form --name=value`);
  }
  for (const name of flags.keys()) {
    if (!["port", "store", "store-dir", "hurtom-level"].includes(name)) throw new Error(`unknown flag --${name}`);
  }

  const port = integer("port", flags.get("port") ?? env["PORT"] ?? String(DEFAULT_PORT), 0, 65_535);
  const store = parseStoreConfig(
    flags.get("store") ?? env["ROOM_STORE"] ?? "file",
    flags.get("store-dir") ?? env["ROOM_STORE_DIR"] ?? defaultStoreDir,
    env,
  );
  const hurtomLevel = flags.get("hurtom-level") ?? null;
  if (hurtomLevel !== null && (hurtomLevel === "" || store.kind === "firestore"))
    throw new Error("--hurtom-level is for a local stack only: a level id, with a file or memory store");
  const manifestUrl = env["MANIFEST_URL"] === undefined || env["MANIFEST_URL"] === "" ? null : env["MANIFEST_URL"];

  const portRangeBegin = integer("UDP_PORT_BEGIN", env["UDP_PORT_BEGIN"] ?? String(DEFAULT_UDP_PORTS[0]), 1, 65_535);
  const portRangeEnd = integer("UDP_PORT_END", env["UDP_PORT_END"] ?? String(DEFAULT_UDP_PORTS[1]), 1, 65_535);
  if (portRangeEnd < portRangeBegin) throw new Error("UDP_PORT_END is below UDP_PORT_BEGIN");

  const tunable = (key: keyof RealtimeConfig): number => {
    const text = env[NETCODE_ENV[key]];
    return text === undefined ? DEFAULT_REALTIME_CONFIG[key] : integer(NETCODE_ENV[key], text, 1, 10_000);
  };
  const realtime: RealtimeConfig = {
    snapshotEvery: tunable("snapshotEvery"),
    inputDelayCapMs: tunable("inputDelayCapMs"),
    idleAfterMs: tunable("idleAfterMs"),
    freezeMs: tunable("freezeMs"),
    redundantMs: tunable("redundantMs"),
    maxAheadMs: tunable("maxAheadMs"),
    pingEveryMs: tunable("pingEveryMs"),
  };

  const origins = list(env["ALLOWED_ORIGINS"]);
  const host = env["HOST"] ?? DEFAULT_HOST;
  // ICE gathers where HTTP listens: a loopback server offers loopback candidates only.
  const bindAddress = env["RTC_BIND_ADDRESS"] ?? (/^127\.|^::1$/.test(host) ? host : undefined);
  return {
    port,
    host,
    build: env["BUILD"] ?? "local",
    lineage: env["LINEAGE"] ?? "local",
    publicUrl: env["PUBLIC_URL"] ?? `http://localhost:${port}`,
    allowedOrigins: origins.length === 0 ? LOCAL_ORIGINS : origins,
    trustProxy: env["TRUST_PROXY"] === "1",
    relaxedLimits,
    store,
    manifestUrl,
    webrtc: webrtc ? { portRangeBegin, portRangeEnd, iceServers: list(env["ICE_SERVERS"]), bindAddress } : null,
    realtime,
    inGameMoves: env["IN_GAME_MOVES"] === "1",
    hurtomLevel,
  };
}
