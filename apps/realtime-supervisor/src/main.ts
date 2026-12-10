// The realtime VM's supervisor (ADR-0007 → Realtime pool): the imperative shell around
// `core/supervisor.ts`.
// The VM's startup script (infra/modules/realtime-pool/startup.sh) runs it in a Node container
// with the Docker socket, on the host network, as plain TypeScript (Node's type stripping). At
// start it points the hostname's A record at this boot's address and starts Caddy; then every
// 5 s it reads the manifests the VM follows, starts and removes room-server containers, reloads
// Caddy's routes when they change, and stops the VM after the idle time. The idle decision runs
// after every round, failed or not; while a container holds rooms it also touches
// /state/active, which the startup script's guard uses to power the VM off if the supervisor
// itself stops working.
//
// Instance metadata (infra/modules/realtime-pool): rt-host, rt-dns-zone, rt-manifests (gs:// URLs,
// comma-separated), rt-previews (`true`: also every manifests/pr-<n>.json in the same bucket),
// rt-idle-min, rt-allowed-origins, rt-ice-servers, rt-caddy-image.
import { writeFile } from "node:fs/promises";
import { request } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import {
  CADDY_ADMIN_SOCKET,
  LABEL,
  type Running,
  type Want,
  aRecord,
  blockPorts,
  busy,
  caddyConfig,
  caddyContainerSpec,
  containerName,
  containerSpec,
  idleStep,
  nextEmptySince,
  orderWants,
  plan,
  routesAfter,
  runningOf,
  wantsOf,
} from "./core/supervisor.ts";

const ROUND_MS = 5_000;
const METADATA = "http://metadata.google.internal/computeMetadata/v1";
const REGISTRY_HOST = /^([a-z0-9-]+-docker\.pkg\.dev)\//;
/** The guard's heartbeat (`/var/lib/rt/state/active` on the host; infra/modules/realtime-pool/startup.sh). */
const ACTIVE_FILE = "/state/active";

function log(severity: "INFO" | "WARNING" | "ERROR", message: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ severity, message, component: "realtime-supervisor", ...fields }));
}

async function metadata(path: string): Promise<string> {
  const response = await fetch(`${METADATA}/${path}`, { headers: { "metadata-flavor": "Google" } });
  if (!response.ok) throw new Error(`metadata ${path}: ${response.status}`);
  return response.text();
}

async function attribute(name: string, fallback = ""): Promise<string> {
  try {
    return (await metadata(`instance/attributes/${name}`)).trim();
  } catch {
    return fallback;
  }
}

let cachedToken: { value: string; until: number } | null = null;
async function token(): Promise<string> {
  if (cachedToken !== null && Date.now() < cachedToken.until) return cachedToken.value;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the metadata server's token response
  const body = JSON.parse(await metadata("instance/service-accounts/default/token")) as {
    access_token: string;
    expires_in: number;
  };
  cachedToken = { value: body.access_token, until: Date.now() + (body.expires_in - 60) * 1000 };
  return body.access_token;
}

async function google(url: string, method = "GET", body?: unknown): Promise<Response> {
  return fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${await token()}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** One manifest object, parsed; `null` when it does not exist. */
async function readManifest(url: string): Promise<unknown> {
  const match = /^gs:\/\/([^/]+)\/(.+)$/.exec(url);
  if (match?.[1] === undefined || match[2] === undefined) throw new Error(`not a gs:// URL: ${url}`);
  const response = await google(
    `https://storage.googleapis.com/storage/v1/b/${match[1]}/o/${encodeURIComponent(match[2])}?alt=media`,
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`read ${url}: ${response.status}`);
  return response.json();
}

/** The previews' manifests next to the first followed one: gs://<bucket>/manifests/pr-<n>.json. */
async function previewManifests(bucket: string): Promise<string[]> {
  const response = await google(
    `https://storage.googleapis.com/storage/v1/b/${bucket}/o?prefix=manifests/pr-&fields=items(name)`,
  );
  if (!response.ok) throw new Error(`list previews: ${response.status}`);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the Cloud Storage list response
  const body = (await response.json()) as { items?: { name: string }[] };
  return (body.items ?? []).map((item) => `gs://${bucket}/${item.name}`);
}

// --- Docker Engine API and Caddy's admin API, over unix sockets -------------------------------

function unixRequest(
  socketPath: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath,
        method,
        path,
        timeout: 60_000,
        // Caddy checks Host against its loopback origins; Docker ignores it.
        headers: {
          host: "localhost",
          ...headers,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error(`${method} ${path}: timed out`)));
    req.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
  });
}

function docker(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; text: string }> {
  return unixRequest("/var/run/docker.sock", method, `/v1.43${path}`, body, headers);
}

async function pull(image: string): Promise<void> {
  const [name, digest] = image.split("@");
  const registry = REGISTRY_HOST.exec(image)?.[1];
  const auth =
    registry === undefined
      ? {}
      : {
          "x-registry-auth": Buffer.from(
            JSON.stringify({ username: "oauth2accesstoken", password: await token(), serveraddress: registry }),
          ).toString("base64url"),
        };
  const query = new URLSearchParams({ fromImage: name ?? image, ...(digest === undefined ? {} : { tag: digest }) });
  const result = await docker("POST", `/images/create?${query.toString()}`, undefined, auth);
  // The pull streams JSON lines; an error arrives as one of them with status 200.
  if (result.status !== 200 || result.text.includes('"error"'))
    throw new Error(`pull ${image}: ${result.text.slice(-300)}`);
}

async function run(name: string, spec: Record<string, unknown>): Promise<void> {
  const created = await docker("POST", `/containers/create?name=${encodeURIComponent(name)}`, spec);
  if (created.status !== 201) throw new Error(`create ${name}: ${created.status} ${created.text}`);
  const started = await docker("POST", `/containers/${encodeURIComponent(name)}/start`);
  if (started.status !== 204 && started.status !== 304)
    throw new Error(`start ${name}: ${started.status} ${started.text}`);
}

async function remove(name: string): Promise<void> {
  const result = await docker("DELETE", `/containers/${encodeURIComponent(name)}?force=true`);
  if (result.status !== 204 && result.status !== 404)
    throw new Error(`remove ${name}: ${result.status} ${result.text}`);
}

async function health(port: number): Promise<Running["health"]> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2_000) });
    const body: unknown = await response.json();
    if (!response.ok || typeof body !== "object" || body === null) return null;
    const rooms = "rooms" in body && typeof body.rooms === "number" ? body.rooms : 0;
    const draining = "draining" in body && body.draining === true;
    return { rooms, draining };
  } catch {
    return null;
  }
}

/** When each container last answered `/health` (or was first seen), for `Running.silentMs`. */
const lastAnswer = new Map<string, number>();
/** Since when each container has answered `/health` with no rooms, for `Running.emptyMs`. */
let emptySince = new Map<string, number>();

async function runningContainers(): Promise<Running[]> {
  const filters = JSON.stringify({ label: [`${LABEL}=room-server`] });
  const result = await docker("GET", `/containers/json?all=true&filters=${encodeURIComponent(filters)}`);
  if (result.status !== 200) throw new Error(`list containers: ${result.status} ${result.text}`);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the Docker Engine API's container list
  const list = JSON.parse(result.text) as { Names: string[]; Labels: Record<string, string>; State: string }[];
  const answers = new Map<string, Running["health"]>();
  for (const c of list) {
    const name = (c.Names[0] ?? "").replace(/^\//, "");
    const block = Number(c.Labels[`${LABEL}.block`]);
    const alive = c.State === "running";
    answers.set(name, alive && Number.isInteger(block) ? await health(blockPorts(block).http) : null);
  }
  const now = Date.now();
  for (const [name, answer] of answers) if (answer !== null || !lastAnswer.has(name)) lastAnswer.set(name, now);
  for (const name of lastAnswer.keys()) if (!answers.has(name)) lastAnswer.delete(name);
  emptySince = nextEmptySince(emptySince, answers, now);
  const running: Running[] = [];
  for (const c of list) {
    const name = (c.Names[0] ?? "").replace(/^\//, "");
    const answer = answers.get(name) ?? null;
    const silentMs = now - (lastAnswer.get(name) ?? now);
    const emptyMs = now - (emptySince.get(name) ?? now);
    const r = runningOf(name, c.Labels, c.State === "running", answer, silentMs, emptyMs);
    if (r !== undefined) running.push(r);
  }
  return running;
}

// --- Caddy ------------------------------------------------------------------------------------

async function ensureCaddy(image: string): Promise<void> {
  const spec = caddyContainerSpec(image);
  const inspected = await docker("GET", "/containers/caddy/json");
  if (inspected.status === 200) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the Docker Engine API's container inspect
    const current = JSON.parse(inspected.text) as { Config: { Image: string; Cmd: string[] | null } };
    // A Caddy started with other settings (an older image or command) is replaced.
    if (current.Config.Image === image && JSON.stringify(current.Config.Cmd) === JSON.stringify(spec["Cmd"])) {
      await docker("POST", "/containers/caddy/start");
      return;
    }
    await remove("caddy");
  }
  await pull(image);
  await run("caddy", spec);
  log("INFO", "caddy started", { image });
}

let loadedConfig = "";
async function loadCaddy(config: unknown): Promise<void> {
  const text = JSON.stringify(config);
  if (text === loadedConfig) return;
  const response = await unixRequest(CADDY_ADMIN_SOCKET, "POST", "/load", text);
  if (response.status !== 200) throw new Error(`caddy load: ${response.status} ${response.text}`);
  loadedConfig = text;
  log("INFO", "caddy routes loaded");
}

async function markActive(): Promise<void> {
  try {
    await writeFile(ACTIVE_FILE, new Date().toISOString());
  } catch (error) {
    log("WARNING", "could not touch the guard's heartbeat", { error: String(error) });
  }
}

// --- Main -------------------------------------------------------------------------------------

async function main(): Promise<void> {
  const project = await metadata("project/project-id");
  const zone = (await metadata("instance/zone")).split("/").pop() ?? "";
  const instance = await metadata("instance/name");
  const host = await attribute("rt-host");
  const dnsZone = await attribute("rt-dns-zone");
  const followed = (await attribute("rt-manifests")).split(",").filter((m) => m !== "");
  const previews = (await attribute("rt-previews")) === "true";
  const idleMs = Number(await attribute("rt-idle-min", "15")) * 60_000;
  const vm = {
    host,
    project,
    allowedOrigins: (await attribute("rt-allowed-origins")).split(",").filter((o) => o !== ""),
    iceServers: (await attribute("rt-ice-servers")).split(",").filter((s) => s !== ""),
  };
  const caddyImage = await attribute("rt-caddy-image");
  const bucket = /^gs:\/\/([^/]+)\//.exec(followed[0] ?? "")?.[1];

  // The A record first: Caddy's certificate check (http-01) needs it to point here.
  const ip = await metadata("instance/network-interfaces/0/access-configs/0/external-ip");
  const rrsets = `https://dns.googleapis.com/dns/v1/projects/${project}/managedZones/${dnsZone}/rrsets`;
  try {
    let dns = await google(`${rrsets}/${host}./A`, "PATCH", aRecord(host, ip));
    if (dns.status === 404) dns = await google(rrsets, "POST", aRecord(host, ip));
    log(dns.ok ? "INFO" : "ERROR", "A record", { host, ip, status: dns.status });
  } catch (error) {
    log("ERROR", "A record", { host, ip, error: String(error) });
  }
  log("INFO", "supervisor started", { host, followed, previews, idleMinutes: idleMs / 60_000 });

  let idleSince = Date.now();
  let lastUnplaced = "";
  let caddyReady = false;
  for (;;) {
    let running: Running[] | null = null;
    try {
      if (!caddyReady) {
        await ensureCaddy(caddyImage);
        caddyReady = true;
      }
      const own = await Promise.all(followed.map(async (url) => wantsOf(url, await readManifest(url))));
      const previewUrls = previews && bucket !== undefined ? await previewManifests(bucket) : [];
      const previewWants = await Promise.all(previewUrls.map(async (url) => wantsOf(url, await readManifest(url))));
      const wants: Want[] = orderWants(own, previewWants);
      running = await runningContainers();
      const round = plan(wants, running, idleMs > 0 ? idleMs : Number.POSITIVE_INFINITY);
      for (const name of round.remove) {
        await remove(name);
        log("INFO", "removed a drained room server", { container: name });
      }
      const started = new Set<string>();
      for (const { want, block } of round.start) {
        const name = containerName(want.lineage, want.build);
        try {
          await remove(name); // a stopped leftover of the same name
          await pull(want.image);
          await run(name, containerSpec(want, block, vm));
          started.add(name);
          log("INFO", "started a room server", { container: name, block, image: want.image });
        } catch (error) {
          log("ERROR", "could not start a room server", { container: name, error: String(error) });
        }
      }
      const unplaced = round.unplaced.map((w) => containerName(w.lineage, w.build)).join(",");
      if (unplaced !== lastUnplaced && unplaced !== "") log("WARNING", "no free port block", { containers: unplaced });
      lastUnplaced = unplaced;
      await loadCaddy(caddyConfig(host, routesAfter(running, round, started)));
    } catch (error) {
      log("ERROR", "supervisor round failed", { error: String(error) });
    }

    // The idle decision runs whatever happened above: a round that keeps failing must not keep
    // the VM running. Rooms are read from the round's container list, or listed again.
    if (running === null) running = await runningContainers().catch(() => null);
    const hasRooms = busy(running);
    if (hasRooms) await markActive();
    const idle = idleStep(idleSince, Date.now(), hasRooms, idleMs);
    idleSince = idle.idleSince;
    if (idle.stop) {
      log("INFO", "idle, stopping the VM", { idleMinutes: idleMs / 60_000 });
      try {
        const stopped = await google(
          `https://compute.googleapis.com/compute/v1/projects/${project}/zones/${zone}/instances/${instance}/stop`,
          "POST",
        );
        if (stopped.ok) return;
        log("ERROR", "could not stop the VM", { status: stopped.status, body: await stopped.text() });
      } catch (error) {
        log("ERROR", "could not stop the VM", { error: String(error) });
      }
    }
    await sleep(ROUND_MS);
  }
}

await main();
