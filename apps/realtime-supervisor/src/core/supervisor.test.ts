import { fc, test } from "@fast-check/vitest";
import {
  BUILD_PATTERN as MANIFEST_BUILD_PATTERN,
  emptyManifest,
  promoteCandidates,
  wantedBuilds,
  withCandidate,
} from "@pet-game/release-manifest";
import { describe, expect, it } from "vitest";
import {
  BUILD_PATTERN,
  CADDY_ADMIN_SOCKET,
  CONTAINER_LOG_CONFIG,
  EMPTY_REMOVE_MS,
  PORT_BLOCKS,
  STREAM_CLOSE_DELAY,
  type Running,
  type Want,
  aRecord,
  blockPorts,
  busy,
  caddyConfig,
  caddyContainerSpec,
  caddyNeedsReplace,
  containerName,
  containerSpec,
  idleStep,
  lineageOfUrl,
  nextEmptySince,
  orderWants,
  plan,
  routesAfter,
  runningOf,
  wantsOf,
} from "./supervisor.ts";

const URL_STAGING = "gs://p-releases/manifests/staging.json";
const image = (n: string): string =>
  `europe-central2-docker.pkg.dev/p/releases/room-server-realtime@sha256:${n.repeat(64).slice(0, 64)}`;
const release = (build: string, n = "a") => ({
  commit: "c".repeat(40),
  build,
  image: image(n),
  url: `https://rt/x/b/${build}`,
});

function want(lineage: string, build: string): Want {
  return {
    lineage,
    manifestUrl: `gs://p-releases/manifests/${lineage}.json`,
    build,
    image: image("a"),
    webOrigins: [],
  };
}

/** A container in `block`; one with no rooms has held none for `EMPTY_REMOVE_MS` unless `emptyMs` says otherwise. */
function running(
  lineage: string,
  build: string,
  block: number,
  rooms: number | null,
  alive = true,
  emptyMs = rooms === 0 ? EMPTY_REMOVE_MS : 0,
): Running {
  return {
    name: `rs-${lineage}-${build}`,
    lineage,
    build,
    block,
    alive,
    health: rooms === null ? null : { rooms, draining: false },
    silentMs: 0,
    emptyMs,
  };
}

/** staging/b1 in block 0, running, not answering for `ms`. */
const silent = (ms: number): Running => ({ ...running("staging", "b1", 0, null), silentMs: ms });

describe("wantsOf", () => {
  it("wants the realtime entry's build, then its candidate, with the web shell's origins", () => {
    let m = withCandidate(emptyManifest("staging"), "room-server-realtime", release("b1"));
    m = promoteCandidates(m);
    m = withCandidate(m, "room-server-realtime", release("b2", "b"));
    m = withCandidate(m, "web", { commit: "c".repeat(40), build: "w1", url: "https://staging.example.com/" });
    const wants = wantsOf(URL_STAGING, JSON.parse(JSON.stringify(m)));
    expect(wants.map((w) => [w.build, w.image])).toEqual([
      ["b1", image("a")],
      ["b2", image("b")],
    ]);
    expect(wants[0]?.webOrigins).toEqual(["https://staging.example.com"]);
    expect(wants[0]?.lineage).toBe("staging");
  });

  it("wants nothing from a missing, foreign or malformed manifest", () => {
    const m = promoteCandidates(withCandidate(emptyManifest("staging"), "room-server-realtime", release("b1")));
    expect(wantsOf(URL_STAGING, null)).toEqual([]);
    expect(wantsOf("gs://p-releases/manifests/pr-7.json", m)).toEqual([]); // another lineage's content
    expect(wantsOf("gs://p-releases/other/staging.json", m)).toEqual([]);
    const badImage = promoteCandidates(
      withCandidate(emptyManifest("staging"), "room-server-realtime", { ...release("b1"), image: "evil:latest" }),
    );
    expect(wantsOf(URL_STAGING, badImage)).toEqual([]);
    expect(wantsOf(URL_STAGING, { ...m, version: 2 })).toEqual([]);
  });

  test.prop([
    fc.stringMatching(MANIFEST_BUILD_PATTERN),
    fc.option(fc.stringMatching(MANIFEST_BUILD_PATTERN), { nil: undefined }),
  ])("agrees with @pet-game/release-manifest's wantedBuilds", (build, candidate) => {
    let m = promoteCandidates(withCandidate(emptyManifest("staging"), "room-server-realtime", release(build)));
    if (candidate !== undefined) m = withCandidate(m, "room-server-realtime", release(candidate, "b"));
    const decoded = wantsOf(URL_STAGING, JSON.parse(JSON.stringify(m))).map((w) => w.build);
    expect(decoded).toEqual(wantedBuilds(m.deployables["room-server-realtime"]));
  });

  it("uses the same build pattern as the manifest", () => {
    expect(BUILD_PATTERN.source).toBe(MANIFEST_BUILD_PATTERN.source);
  });
});

describe("lineageOfUrl", () => {
  it("reads the lineage from the object name", () => {
    expect(lineageOfUrl("gs://b/manifests/pr-12.json")).toBe("pr-12");
    expect(lineageOfUrl("gs://b/manifests/production.json")).toBe("production");
    expect(lineageOfUrl("gs://b/manifests/evil.json")).toBeUndefined();
  });
});

describe("nextEmptySince", () => {
  const empty = { rooms: 0, draining: true };
  it("starts the timer on a 0-room answer and keeps it while the answers stay at 0", () => {
    const started = nextEmptySince(new Map(), new Map([["rs-a", empty]]), 1_000);
    expect(started).toEqual(new Map([["rs-a", 1_000]]));
    expect(nextEmptySince(started, new Map([["rs-a", empty]]), 6_000)).toEqual(new Map([["rs-a", 1_000]]));
  });

  it("resets it on an answer with rooms and on a missed answer", () => {
    const prev = new Map([["rs-a", 1_000]]);
    expect(nextEmptySince(prev, new Map([["rs-a", { rooms: 1, draining: true }]]), 6_000)).toEqual(new Map());
    expect(nextEmptySince(prev, new Map([["rs-a", null]]), 6_000)).toEqual(new Map());
    // The next 0-room answer starts it again from then.
    expect(nextEmptySince(new Map(), new Map([["rs-a", empty]]), 11_000)).toEqual(new Map([["rs-a", 11_000]]));
  });

  it("drops containers the round did not list", () => {
    const prev = new Map([
      ["rs-a", 1_000],
      ["rs-gone", 1_000],
    ]);
    expect(nextEmptySince(prev, new Map([["rs-a", empty]]), 6_000)).toEqual(new Map([["rs-a", 1_000]]));
  });
});

describe("plan", () => {
  it("starts the wanted builds in free blocks, in order", () => {
    const wants = [want("staging", "b1"), want("staging", "b2")];
    expect(plan(wants, [])).toEqual({
      start: [
        { want: wants[0], block: 0 },
        { want: wants[1], block: 1 },
      ],
      remove: [],
      unplaced: [],
    });
  });

  it("keeps a running wanted build and starts nothing twice", () => {
    const wants = [want("staging", "b1")];
    expect(plan(wants, [running("staging", "b1", 2, 0)])).toEqual({ start: [], remove: [], unplaced: [] });
  });

  it("removes an unwanted build only once it is empty (for EMPTY_REMOVE_MS)", () => {
    const wants = [want("staging", "b2")];
    const busyOld = running("staging", "b1", 0, 3);
    expect(plan(wants, [busyOld]).remove).toEqual([]);
    expect(plan(wants, [busyOld]).start).toEqual([{ want: wants[0], block: 1 }]);
    expect(plan(wants, [running("staging", "b1", 0, 0)]).remove).toEqual(["rs-staging-b1"]);
    expect(plan(wants, [running("staging", "b1", 0, null, false)]).remove).toEqual(["rs-staging-b1"]);
  });

  it("waits until an unwanted container has held no rooms for a while: its players are still hopping", () => {
    // Removing it reloads Caddy, which resets the TLS handshakes of the sockets its drain just sent
    // to the next build (#142, release run 48651386140).
    const wants = [want("staging", "b2")];
    const justEmptied = (ms: number): Running => running("staging", "b1", 0, 0, true, ms);
    expect(plan(wants, [justEmptied(0)]).remove).toEqual([]);
    expect(plan(wants, [justEmptied(EMPTY_REMOVE_MS - 1)]).remove).toEqual([]);
    expect(plan(wants, [justEmptied(EMPTY_REMOVE_MS)]).remove).toEqual(["rs-staging-b1"]);
    // A stopped container goes at once: it holds no sockets.
    expect(plan(wants, [running("staging", "b1", 0, null, false)]).remove).toEqual(["rs-staging-b1"]);
  });

  it("keeps an unwanted container that is running but missed its health check: it may hold games", () => {
    const wants = [want("staging", "b2")];
    expect(plan(wants, [running("staging", "b1", 0, null)]).remove).toEqual([]);
    // It still counts as idle, so it cannot keep the VM running.
    expect(busy([running("staging", "b1", 0, null)])).toBe(false);
  });

  it("frees the port block of an unwanted container that has been silent for the hung time", () => {
    const wants = [want("staging", "b2")];
    expect(plan(wants, [silent(899_999)], 900_000).remove).toEqual([]);
    expect(plan(wants, [silent(900_000)], 900_000).remove).toEqual(["rs-staging-b1"]);
    // Without a hung time (idle stop off) it waits for an answer or a stop.
    expect(plan(wants, [silent(10 ** 9)]).remove).toEqual([]);
    // A wanted container is never removed for being silent: it may still be starting.
    expect(plan([want("staging", "b1")], [silent(10 ** 9)], 900_000).remove).toEqual([]);
  });

  it("never removes a wanted build that does not answer yet", () => {
    expect(plan([want("staging", "b1")], [running("staging", "b1", 0, null)]).remove).toEqual([]);
  });

  it("reports what has no free block, the VM's own lineage first", () => {
    const wants = orderWants(
      [[want("staging", "s1")]],
      [[want("pr-3", "p3")], [want("pr-9", "p9")], [want("pr-5", "p5")], [want("pr-4", "p4")]],
    );
    expect(wants.map((w) => w.lineage)).toEqual(["staging", "pr-9", "pr-5", "pr-4", "pr-3"]);
    const round = plan(wants, []);
    expect(round.start.map((s) => s.block)).toEqual([0, 1, 2, 3]);
    expect(round.unplaced.map((w) => w.lineage)).toEqual(["pr-3"]);
  });

  it("removes duplicates and containers outside the blocks", () => {
    const round = plan(
      [want("staging", "b1")],
      [
        running("staging", "b1", 0, 1),
        { ...running("staging", "b1", 1, 1), name: "rs-dup" },
        running("pr-1", "x", 7, 0),
      ],
    );
    expect(round.remove).toEqual(["rs-dup", "rs-pr-1-x"]);
  });

  test.prop([
    fc.uniqueArray(fc.tuple(fc.constantFrom("staging", "pr-1", "pr-2"), fc.constantFrom("a", "b", "c")), {
      maxLength: 6,
    }),
    fc.array(
      fc.tuple(
        fc.constantFrom("staging", "pr-1", "pr-2"),
        fc.constantFrom("a", "b", "c", "d"),
        fc.integer({ min: 0, max: 5 }),
        fc.option(fc.nat(3)),
        fc.boolean(),
      ),
      { maxLength: 6 },
    ),
  ])("never gives one block twice, never drops a busy container, places what it can", (wantKeys, runs) => {
    const wants = wantKeys.map(([l, b]) => want(l, b));
    // Docker names are unique.
    const current = runs.map(([l, b, block, rooms, alive], i) => ({
      ...running(l, b, block, rooms, alive),
      name: `c${i}`,
    }));
    const round = plan(wants, current);
    const kept = current.filter((r) => !round.remove.includes(r.name));
    const blocks = [...kept.map((r) => r.block), ...round.start.map((s) => s.block)];
    expect(new Set(blocks).size).toBe(blocks.length);
    expect(blocks.every((s) => s >= 0 && s < PORT_BLOCKS)).toBe(true);
    for (const r of current) {
      // Running and either busy or not answering: it may hold games. A stopped container holds none.
      const busyHere = r.alive && (r.health === null || r.health.rooms > 0) && r.block < PORT_BLOCKS;
      const first = current.find((o) => o.lineage === r.lineage && o.build === r.build) === r;
      const blockFirst = current.find((o) => o.block === r.block) === r;
      if (busyHere && first && blockFirst) expect(round.remove).not.toContain(r.name);
    }
    if (round.unplaced.length > 0) expect(blocks.length).toBe(PORT_BLOCKS);
  });
});

describe("containerSpec", () => {
  it("logs every container through json-file, which COS's logging agent parses (never gcplogs)", () => {
    const vm = { host: "h", project: "p", allowedOrigins: [], iceServers: [] };
    const room = containerSpec(want("staging", "b1"), 0, vm)["HostConfig"];
    const caddy = caddyContainerSpec("caddy:2@sha256:" + "0".repeat(64))["HostConfig"];
    expect(room).toMatchObject({ LogConfig: CONTAINER_LOG_CONFIG });
    expect(caddy).toMatchObject({ LogConfig: CONTAINER_LOG_CONFIG });
    expect(CONTAINER_LOG_CONFIG).toEqual({ Type: "json-file", Config: { "max-size": "10m", "max-file": "3" } });
  });

  it("replaces a Caddy from an older boot whose image, command or log driver differs", () => {
    const caddy = "caddy:2@sha256:" + "0".repeat(64);
    // Docker reports the log options with its own key order.
    const current = {
      Config: { Image: caddy, Cmd: ["caddy", "run", "--resume"] },
      HostConfig: { LogConfig: { Config: { "max-file": "3", "max-size": "10m" }, Type: "json-file" } },
    };
    expect(caddyNeedsReplace(current, caddy)).toBe(false);
    expect(caddyNeedsReplace({ ...current, HostConfig: { LogConfig: { Type: "gcplogs", Config: {} } } }, caddy)).toBe(
      true,
    );
    expect(caddyNeedsReplace({ ...current, HostConfig: {} }, caddy)).toBe(true);
    expect(caddyNeedsReplace(current, "caddy:2@sha256:" + "1".repeat(64))).toBe(true);
    expect(caddyNeedsReplace({ ...current, Config: { Image: caddy, Cmd: ["caddy", "run"] } }, caddy)).toBe(true);
    expect(caddyNeedsReplace(null, caddy)).toBe(true);
  });

  it("runs the build on the host network with its block's ports, path and the lineage's origins", () => {
    const w = { ...want("pr-7", "b1"), webOrigins: ["https://p--pr-7-x.web.app"] };
    const spec = containerSpec(w, 2, {
      host: "rt.nonprod.example.com",
      project: "p",
      allowedOrigins: ["https://staging.example.com"],
      iceServers: ["stun:stun.l.google.com:19302"],
    });
    expect(spec["Image"]).toBe(w.image);
    expect(spec["Env"]).toEqual(
      expect.arrayContaining([
        "PORT=8083",
        "UDP_PORT_BEGIN=40050",
        "UDP_PORT_END=40074",
        "LINEAGE=pr-7",
        "PUBLIC_URL=https://rt.nonprod.example.com/pr-7/b/b1",
        "ALLOWED_ORIGINS=https://staging.example.com,https://p--pr-7-x.web.app",
        "MANIFEST_URL=gs://p-releases/manifests/pr-7.json",
        "ICE_SERVERS=stun:stun.l.google.com:19302",
      ]),
    );
    expect(spec["HostConfig"]).toMatchObject({ NetworkMode: "host" });
  });

  it.each([
    ["staging", true],
    ["production", false],
    ["pr-7", false],
  ])("moves rooms in a game at safe points in %s: %s", (lineage, moves) => {
    const spec = containerSpec(want(lineage, "b1"), 0, { host: "h", project: "p", allowedOrigins: [], iceServers: [] });
    const env: unknown = spec["Env"];
    expect(Array.isArray(env) && env.includes("IN_GAME_MOVES=1")).toBe(moves);
  });

  it("reads back what it labels", () => {
    const spec = containerSpec(want("staging", "b1"), 3, {
      host: "h",
      project: "p",
      allowedOrigins: [],
      iceServers: [],
    });
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the spec's labels, built above
    const labels = spec["Labels"] as Record<string, string>;
    expect(runningOf("rs-staging-b1", labels, true, null)).toEqual(running("staging", "b1", 3, null));
    expect(runningOf("rs-staging-b1", labels, false, null)?.alive).toBe(false);
    expect(runningOf("caddy", {}, true, null)).toBeUndefined();
  });
});

describe("blockPorts", () => {
  it("splits 40000-40099/udp into four blocks", () => {
    expect([0, 1, 2, 3].map(blockPorts)).toEqual([
      { http: 8081, udpBegin: 40_000, udpEnd: 40_024 },
      { http: 8082, udpBegin: 40_025, udpEnd: 40_049 },
      { http: 8083, udpBegin: 40_050, udpEnd: 40_074 },
      { http: 8084, udpBegin: 40_075, udpEnd: 40_099 },
    ]);
  });
});

describe("caddyConfig", () => {
  it("routes each build's path to its port with the prefix stripped", () => {
    const config = JSON.stringify(caddyConfig("rt.example.com", [{ lineage: "staging", build: "b1", block: 1 }]));
    expect(config).toContain('"path":["/staging/b/b1","/staging/b/b1/*"]');
    expect(config).toContain('"strip_path_prefix":"/staging/b/b1"');
    expect(config).toContain('"dial":"127.0.0.1:8082"');
    expect(config).toContain('"host":["rt.example.com"]');
  });

  it("keeps players' WebSockets open when the routes change (a reload closes them by default)", () => {
    const config = JSON.stringify(caddyConfig("rt.example.com", [{ lineage: "staging", build: "b1", block: 1 }]));
    expect(config).toContain(`"stream_close_delay":"${STREAM_CLOSE_DELAY}"`);
  });

  it("keeps the admin API on the unix socket Caddy's container starts with, never on a TCP port", () => {
    const config = JSON.stringify(caddyConfig("rt.example.com", []));
    expect(config).toContain(`"admin":{"listen":"unix/${CADDY_ADMIN_SOCKET}"}`);
    expect(config).not.toContain("2019");
    const spec = caddyContainerSpec("caddy:2@sha256:" + "0".repeat(64));
    expect(spec["Env"]).toEqual([`CADDY_ADMIN=unix/${CADDY_ADMIN_SOCKET}`]);
    expect(spec["Cmd"]).toEqual(["caddy", "run", "--resume"]);
    expect(JSON.stringify(spec)).toContain('"/var/lib/rt/caddy-admin:/caddy-admin"');
  });
});

describe("routesAfter", () => {
  it("routes the containers that stay and the starts that succeeded, not the failed or removed ones", () => {
    const wants = [want("staging", "b2"), want("pr-7", "p1")];
    const current = [running("staging", "b1", 0, 2), running("staging", "old", 1, 0)];
    const round = plan(wants, current);
    expect(round.remove).toEqual(["rs-staging-old"]);
    expect(round.start.map((s) => s.block)).toEqual([1, 2]);
    expect(routesAfter(current, round, new Set([containerName("staging", "b2")]))).toEqual([
      { lineage: "staging", build: "b1", block: 0 },
      { lineage: "staging", build: "b2", block: 1 },
    ]);
  });
});

describe("idle stop", () => {
  it("stops after the idle time without rooms, and never with 0", () => {
    expect(idleStep(0, 899_999, false, 900_000)).toEqual({ idleSince: 0, stop: false });
    expect(idleStep(0, 900_000, false, 900_000)).toEqual({ idleSince: 0, stop: true });
    expect(idleStep(0, 900_000, true, 900_000)).toEqual({ idleSince: 900_000, stop: false });
    expect(idleStep(0, 10 ** 12, false, 0).stop).toBe(false);
    expect(busy([running("staging", "a", 0, 0), running("staging", "b", 1, null)])).toBe(false);
    expect(busy([running("staging", "a", 0, 2)])).toBe(true);
  });

  it("counts a round that could not list the containers as idle", () => {
    expect(busy(null)).toBe(false);
  });

  test.prop([fc.array(fc.option(fc.integer({ min: 0, max: 3 }), { nil: null }), { minLength: 1, maxLength: 400 })])(
    "stops once no round has seen rooms for the idle time, whether the rounds failed or not",
    (rounds) => {
      // One round every 5 s; a round sees rooms (n > 0), none (0), or fails to list containers (null).
      const idleMs = 60_000;
      let idleSince = 0;
      let lastBusy = 0;
      rounds.forEach((rooms, i) => {
        const now = (i + 1) * 5_000;
        const seen = rooms === null ? null : [running("staging", "a", 0, rooms)];
        if (busy(seen)) lastBusy = now;
        const step = idleStep(idleSince, now, busy(seen), idleMs);
        idleSince = step.idleSince;
        expect(step.stop).toBe(now - lastBusy >= idleMs);
      });
    },
  );
});

describe("aRecord", () => {
  it("points the hostname at the address with a 60 s TTL", () => {
    expect(aRecord("rt.example.com", "203.0.113.7")).toEqual({
      name: "rt.example.com.",
      type: "A",
      ttl: 60,
      rrdatas: ["203.0.113.7"],
    });
  });
});
