// The realtime VM supervisor's decisions (ADR-0007 → Realtime pool), pure: which room-server
// containers run (one per wanted build of each followed lineage), which go (drained and empty),
// each container's settings and port block, the proxy's routes, and when the idle VM stops.
// The shell (`../main.ts`) reads the manifests, Docker and the containers' health, and applies these.
//
// It runs on the VM as plain TypeScript under Node's type stripping, so it imports nothing: the
// manifest fields it needs are decoded here (`supervisor.test.ts` checks them against
// `@pet-game/release-manifest`).

/** One build a lineage wants running: its entry's build, or the candidate's. */
export interface Want {
  readonly lineage: string;
  readonly manifestUrl: string;
  readonly build: string;
  readonly image: string;
  /** Origins of the lineage's web shell (its build and candidate), allowed besides the VM's list. */
  readonly webOrigins: readonly string[];
}

/** Same rules as `@pet-game/release-manifest`'s BUILD_PATTERN and lineage pattern. */
export const BUILD_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const LINEAGE_PATTERN = /^(?:production|staging|pr-[1-9][0-9]{0,8}|local|ci)$/;
const IMAGE_PATTERN = /^[a-z0-9.-]+(?::[0-9]+)?\/[a-z0-9._/-]+@sha256:[0-9a-f]{64}$/;

function record(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a non-array object read field by field, each checked
  return value as Readonly<Record<string, unknown>>;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function httpsOrigin(url: string | undefined): string | undefined {
  if (url === undefined || !URL.canParse(url)) return undefined;
  const parsed = new URL(url);
  return parsed.protocol === "https:" ? parsed.origin : undefined;
}

/** The lineage a manifest object is for: `gs://<bucket>/manifests/<lineage>.json`. */
export function lineageOfUrl(manifestUrl: string): string | undefined {
  const match = /^gs:\/\/[a-z0-9._-]+\/manifests\/([a-z0-9-]+)\.json$/.exec(manifestUrl);
  return match?.[1] !== undefined && LINEAGE_PATTERN.test(match[1]) ? match[1] : undefined;
}

/**
 * The realtime builds a manifest wants running, in order: the entry's build, then its candidate.
 * A manifest that does not match its object name, or a malformed build or image, wants nothing:
 * the supervisor never starts what it cannot place safely.
 */
export function wantsOf(manifestUrl: string, raw: unknown): Want[] {
  const lineage = lineageOfUrl(manifestUrl);
  const manifest = record(raw);
  if (lineage === undefined || manifest === undefined || manifest["version"] !== 1) return [];
  if (manifest["lineage"] !== lineage) return [];
  const deployables = record(manifest["deployables"]);
  const entry = record(deployables?.["room-server-realtime"]);
  if (entry === undefined) return [];
  const web = record(deployables?.["web"]);
  const webOrigins = [httpsOrigin(text(web?.["url"])), httpsOrigin(text(record(web?.["candidate"])?.["url"]))].filter(
    (o): o is string => o !== undefined,
  );
  const wants: Want[] = [];
  for (const release of [entry, record(entry["candidate"])]) {
    const build = text(release?.["build"]);
    const image = text(release?.["image"]);
    if (build === undefined || image === undefined) continue;
    if (!BUILD_PATTERN.test(build) || !IMAGE_PATTERN.test(image)) continue;
    if (wants.some((w) => w.build === build)) continue;
    wants.push({ lineage, manifestUrl, build, image, webOrigins: [...new Set(webOrigins)] });
  }
  return wants;
}

// --- Port blocks ----------------------------------------------------------------------------

/**
 * The VM runs at most PORT_BLOCKS room-server containers, each on the host network (WebRTC needs
 * the host's UDP ports) in its own port block: one HTTP port and a quarter of the firewall's
 * 40000–40099/udp.
 */
export const PORT_BLOCKS = 4;
export const HTTP_PORT_BASE = 8081;
export const UDP_PORT_BASE = 40_000;
export const UDP_PORTS_PER_BLOCK = 25;

export function blockPorts(block: number): {
  readonly http: number;
  readonly udpBegin: number;
  readonly udpEnd: number;
} {
  const udpBegin = UDP_PORT_BASE + block * UDP_PORTS_PER_BLOCK;
  return { http: HTTP_PORT_BASE + block, udpBegin, udpEnd: udpBegin + UDP_PORTS_PER_BLOCK - 1 };
}

/** A room-server container the supervisor started, as Docker and its `/health` report it. */
export interface Running {
  readonly name: string;
  readonly lineage: string;
  readonly build: string;
  readonly block: number;
  /** Docker reports the container's process as running. */
  readonly alive: boolean;
  /** `null`: the container did not answer `/health` (starting, busy, or broken). */
  readonly health: { readonly rooms: number; readonly draining: boolean } | null;
  /** How long it has not answered `/health`, in ms: 0 when it answered this round. */
  readonly silentMs: number;
  /** How long it has answered `/health` with no rooms, in ms: 0 when it holds rooms or did not answer. */
  readonly emptyMs: number;
}

export interface Plan {
  readonly start: readonly { readonly want: Want; readonly block: number }[];
  /** Container names to remove: not wanted and empty for `EMPTY_REMOVE_MS`, stopped, or silent for `hungMs`. */
  readonly remove: readonly string[];
  /** Wanted builds with no free block this round. */
  readonly unplaced: readonly Want[];
}

const key = (lineage: string, build: string): string => `${lineage}/${build}`;

/**
 * How long an unwanted container must report no rooms before it goes. Removing it changes Caddy's
 * routes, and a reload resets every TLS handshake in flight (a client sees close 1006). A drain
 * empties the container by moving its rooms, so its players are opening sockets to the next build
 * at that moment: removing it in the same round reset six of seven bots' hops (#142, release run
 * 48651386140). By this time those sockets are open, and open ones survive the reload.
 */
export const EMPTY_REMOVE_MS = 30_000;

/**
 * Since when each container has answered `/health` with no rooms, after a round's answers (`null`:
 * no answer): a 0-room answer starts the timer (or keeps it), rooms or a missed answer reset it,
 * and a container the round did not list is gone and dropped. `Running.emptyMs` is `now` minus it.
 */
export function nextEmptySince(
  prev: ReadonlyMap<string, number>,
  answers: ReadonlyMap<string, Running["health"]>,
  now: number,
): Map<string, number> {
  const next = new Map<string, number>();
  for (const [name, answer] of answers) if (answer?.rooms === 0) next.set(name, prev.get(name) ?? now);
  return next;
}

/**
 * One round: start what is wanted and not running, in the order of `wants` (the VM's own lineages
 * first, so previews never take staging's block); remove what is not wanted once it has held no
 * rooms for `EMPTY_REMOVE_MS`.
 * A container that is no longer wanted but still holds rooms keeps running until they end
 * (ADR-0007 → drain: N exits only when it has no rooms). One that has not answered for `hungMs`
 * (the shell passes the idle time) is hung: any game on it has long stopped, so it frees its
 * port block.
 */
export function plan(wants: readonly Want[], running: readonly Running[], hungMs = Number.POSITIVE_INFINITY): Plan {
  const wanted = new Set(wants.map((w) => key(w.lineage, w.build)));
  const kept = new Map<string, Running>();
  const remove: string[] = [];
  for (const r of running) {
    const k = key(r.lineage, r.build);
    const duplicate = kept.has(k) || [...kept.values()].some((other) => other.block === r.block);
    // A running container that missed one health check may still hold games: only its own answer
    // (no rooms) or a stopped process makes it empty. The idle stop still counts it as idle (`busy`).
    const empty =
      (r.health?.rooms === 0 && r.emptyMs >= EMPTY_REMOVE_MS) ||
      !r.alive ||
      (r.health === null && r.silentMs >= hungMs);
    if (duplicate || r.block < 0 || r.block >= PORT_BLOCKS || (!wanted.has(k) && empty)) remove.push(r.name);
    else kept.set(k, r);
  }
  const used = new Set([...kept.values()].map((r) => r.block));
  const start: { want: Want; block: number }[] = [];
  const unplaced: Want[] = [];
  for (const want of wants) {
    if (kept.has(key(want.lineage, want.build)) || start.some((s) => s.want === want)) continue;
    let block = 0;
    while (used.has(block)) block++;
    if (block >= PORT_BLOCKS) {
      unplaced.push(want);
      continue;
    }
    used.add(block);
    start.push({ want, block });
  }
  return { start, remove, unplaced };
}

/** A container Caddy routes to: its lineage, build and port block. */
export interface Route {
  readonly lineage: string;
  readonly build: string;
  readonly block: number;
}

/**
 * The routes after a round: the containers that stay, plus the starts that succeeded (`started`
 * holds their container names). A start that failed gets no route, so Caddy answers 404 for it
 * rather than sending players to a closed port.
 */
export function routesAfter(running: readonly Running[], round: Plan, started: ReadonlySet<string>): Route[] {
  return [
    ...running.filter((r) => !round.remove.includes(r.name)),
    ...round.start
      .filter(({ want }) => started.has(containerName(want.lineage, want.build)))
      .map(({ want, block }) => ({ lineage: want.lineage, build: want.build, block })),
  ].map(({ lineage, build, block }) => ({ lineage, build, block }));
}

// --- Container settings ---------------------------------------------------------------------

export interface VmSettings {
  /** The VM's public hostname, for example `rt.nonprod.game.snailz3.com`. */
  readonly host: string;
  readonly project: string;
  /** Web origins every room server allows (the environment's site hosts). */
  readonly allowedOrigins: readonly string[];
  /** STUN servers: behind Compute Engine's 1:1 NAT the server learns its public address from them. */
  readonly iceServers: readonly string[];
}

/** The path a build serves at on the VM; `deploy.sh realtime-url` writes the same into the manifest. */
export function buildPath(lineage: string, build: string): string {
  return `/${lineage}/b/${build}`;
}

export function containerName(lineage: string, build: string): string {
  return `rs-${lineage}-${build}`;
}

export const LABEL = "pet-game.realtime";

/**
 * Caddy's admin API listens on this unix socket, the same path in Caddy's and the supervisor's
 * containers (`/var/lib/rt/caddy-admin` on the host). The room servers share the host network but
 * not this directory, so they cannot change Caddy's routes.
 */
export const CADDY_ADMIN_SOCKET = "/caddy-admin/admin.sock";

/**
 * How every container on the VM logs: Docker's json-file driver, which Container-Optimized OS's
 * logging agent (fluent-bit, `google-logging-enabled` in metadata) tails into Cloud Logging as
 * `cos_containers`, parsing a JSON line into `jsonPayload` and taking its `severity`. Docker's
 * `gcplogs` driver sent each line as an unparsed string with no severity, so no ERROR line reached
 * Error Reporting (#143). Rotation keeps at most 30 MB per container on the 10 GB disk.
 */
export const CONTAINER_LOG_CONFIG = { Type: "json-file", Config: { "max-size": "10m", "max-file": "3" } } as const;

/** The Docker Engine API body that creates the Caddy container. */
export function caddyContainerSpec(image: string): Record<string, unknown> {
  return {
    Image: image,
    // No config file: the supervisor loads the configuration through the admin API, and
    // `--resume` brings back the last loaded one when Caddy restarts on its own.
    Cmd: ["caddy", "run", "--resume"],
    Env: [`CADDY_ADMIN=unix/${CADDY_ADMIN_SOCKET}`],
    HostConfig: {
      NetworkMode: "host",
      RestartPolicy: { Name: "unless-stopped" },
      Binds: [
        "/var/lib/rt/caddy-data:/data",
        "/var/lib/rt/caddy-config:/config",
        `/var/lib/rt/caddy-admin:${CADDY_ADMIN_SOCKET.slice(0, CADDY_ADMIN_SOCKET.lastIndexOf("/"))}`,
      ],
      LogConfig: CONTAINER_LOG_CONFIG,
    },
  };
}

/** A JSON value's object field, or `undefined`. */
function field(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.entries(value).find(([k]) => k === name)?.[1]
    : undefined;
}

/** JSON with object keys sorted, so two equal values compare equal whatever their key order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null)
    return `{${Object.entries(value)
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

/**
 * Whether the Caddy container Docker reports (`GET /containers/caddy/json`, parsed) differs from
 * the one `caddyContainerSpec(image)` would create: another image, command or log driver. A Caddy
 * from an older boot (gcplogs, #143) is replaced; that runs at boot, before any route is loaded.
 */
export function caddyNeedsReplace(inspected: unknown, image: string): boolean {
  const spec = caddyContainerSpec(image);
  const config = field(inspected, "Config");
  return (
    field(config, "Image") !== image ||
    canonical(field(config, "Cmd")) !== canonical(spec["Cmd"]) ||
    canonical(field(field(inspected, "HostConfig"), "LogConfig")) !== canonical(CONTAINER_LOG_CONFIG)
  );
}

/** The Docker Engine API body that creates a room-server container (`POST /containers/create`). */
export function containerSpec(want: Want, block: number, vm: VmSettings): Record<string, unknown> {
  const ports = blockPorts(block);
  const origins = [...new Set([...vm.allowedOrigins, ...want.webOrigins])];
  return {
    Image: want.image,
    Env: [
      "HOST=0.0.0.0",
      `PORT=${ports.http}`,
      `BUILD=${want.build}`,
      `LINEAGE=${want.lineage}`,
      `PUBLIC_URL=https://${vm.host}${buildPath(want.lineage, want.build)}`,
      `ALLOWED_ORIGINS=${origins.join(",")}`,
      "ROOM_STORE=firestore",
      `GOOGLE_CLOUD_PROJECT=${vm.project}`,
      `MANIFEST_URL=${want.manifestUrl}`,
      `UDP_PORT_BEGIN=${ports.udpBegin}`,
      `UDP_PORT_END=${ports.udpEnd}`,
      `ICE_SERVERS=${vm.iceServers.join(",")}`,
      // Caddy replaces X-Forwarded-For with the client's address; the server takes the last entry.
      "TRUST_PROXY=1",
      // Staging moves rooms in a game at safe points (ADR-0007 → Joiners during a drain; #142);
      // previews and production keep them until their game ends.
      ...(want.lineage === "staging" ? ["IN_GAME_MOVES=1"] : []),
    ],
    Labels: {
      [LABEL]: "room-server",
      [`${LABEL}.lineage`]: want.lineage,
      [`${LABEL}.build`]: want.build,
      [`${LABEL}.block`]: String(block),
    },
    HostConfig: {
      NetworkMode: "host",
      RestartPolicy: { Name: "unless-stopped" },
      LogConfig: CONTAINER_LOG_CONFIG,
    },
  };
}

/** Reads a container back from its labels; `undefined` for containers the supervisor did not start. */
export function runningOf(
  name: string,
  labels: Readonly<Record<string, string>>,
  alive: boolean,
  health: Running["health"],
  silentMs = 0,
  emptyMs = 0,
): Running | undefined {
  if (labels[LABEL] !== "room-server") return undefined;
  const lineage = labels[`${LABEL}.lineage`];
  const build = labels[`${LABEL}.build`];
  const block = Number(labels[`${LABEL}.block`]);
  if (lineage === undefined || build === undefined || !Number.isInteger(block)) return undefined;
  return { name, lineage, build, block, alive, health, silentMs, emptyMs };
}

// --- Proxy ----------------------------------------------------------------------------------

/**
 * How long a WebSocket stays open after a configuration reload. A container is removed only once
 * it has reported no rooms for `EMPTY_REMOVE_MS`, and the old configuration stays in memory while a
 * stream holds it. Only open streams survive a reload: TLS handshakes in flight are reset.
 */
export const STREAM_CLOSE_DELAY = "24h";

/**
 * Caddy's whole configuration (`POST /load` on its admin API): TLS for the hostname (Let's
 * Encrypt, kept on the disk), `/<lineage>/b/<build>/…` to that build's port with the prefix
 * stripped, `/healthz` for the boot check. Everything else is 404.
 *
 * Every route change loads a new configuration. By default Caddy then closes every proxied
 * WebSocket with 1001, which dropped every player in every room on the VM whenever a release or a
 * preview changed the routes (#142, release run 48636742850). `stream_close_delay` keeps those
 * connections open on the old configuration until their game ends, for up to `STREAM_CLOSE_DELAY`.
 */
export function caddyConfig(host: string, routes: readonly Route[]): unknown {
  const sorted = routes.toSorted((a, b) => a.block - b.block);
  return {
    admin: { listen: `unix/${CADDY_ADMIN_SOCKET}` },
    apps: {
      http: {
        servers: {
          rooms: {
            listen: [":443", ":80"],
            routes: [
              {
                match: [{ host: [host], path: ["/healthz"] }],
                handle: [{ handler: "static_response", status_code: 200, body: "ok" }],
              },
              ...sorted.map((r) => {
                const prefix = buildPath(r.lineage, r.build);
                return {
                  match: [{ host: [host], path: [prefix, `${prefix}/*`] }],
                  handle: [
                    { handler: "rewrite", strip_path_prefix: prefix },
                    {
                      handler: "reverse_proxy",
                      upstreams: [{ dial: `127.0.0.1:${blockPorts(r.block).http}` }],
                      stream_close_delay: STREAM_CLOSE_DELAY,
                    },
                  ],
                  terminal: true,
                };
              }),
              { match: [{ host: [host] }], handle: [{ handler: "static_response", status_code: 404 }] },
            ],
          },
        },
      },
    },
  };
}

// --- Idle stop ------------------------------------------------------------------------------

/**
 * The idle clock: it restarts whenever a container holds a room; the VM stops once it has been
 * idle for `idleMs` (ADR-0007: 15 minutes). `idleMs` 0 never stops it. The shell runs it after
 * every round, failed or not.
 */
export function idleStep(
  idleSince: number,
  now: number,
  hasRooms: boolean,
  idleMs: number,
): { idleSince: number; stop: boolean } {
  if (hasRooms) return { idleSince: now, stop: false };
  return { idleSince, stop: idleMs > 0 && now - idleSince >= idleMs };
}

/**
 * Whether any container holds a room. `null` (the containers could not be listed) counts as idle:
 * a supervisor that cannot see its containers must not keep the VM running past the idle time.
 */
export function busy(running: readonly Running[] | null): boolean {
  return running?.some((r) => (r.health?.rooms ?? 0) > 0) ?? false;
}

/**
 * The order the supervisor gives port blocks in: the VM's own lineages in their configured order, then
 * previews, newest PR first. Each lineage's build comes before its candidate (`wantsOf`).
 */
export function orderWants(own: readonly Want[][], previews: readonly Want[][]): Want[] {
  const prNumber = (ws: readonly Want[]): number => Number(ws[0]?.lineage.slice(3) ?? 0);
  return [...own.flat(), ...previews.toSorted((a, b) => prNumber(b) - prNumber(a)).flat()];
}

/** The Cloud DNS change that points the hostname at this boot's address (TTL 60 s). */
export function aRecord(host: string, ip: string): { name: string; type: "A"; ttl: number; rrdatas: string[] } {
  return { name: `${host}.`, type: "A", ttl: 60, rrdatas: [ip] };
}
