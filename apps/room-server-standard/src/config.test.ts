import { describe, expect, it } from "vitest";
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  DEFAULT_REALTIME_URL,
  LOCAL_ORIGINS,
  LOCAL_START_TIMEOUT_MS,
  VM_START_TIMEOUT_MS,
  parseConfig,
} from "./config.ts";

const FILE = "/repo/.local/rooms";

describe("parseConfig", () => {
  it("defaults to the local stack", () => {
    expect(parseConfig([], {}, FILE)).toEqual({
      port: DEFAULT_PORT,
      host: DEFAULT_HOST,
      build: "local",
      lineage: "local",
      publicUrl: `http://localhost:${DEFAULT_PORT}`,
      allowedOrigins: LOCAL_ORIGINS,
      trustProxy: false,
      relaxedLimits: false,
      store: { kind: "file", path: FILE },
      manifestUrl: null,
      realtimeUrl: DEFAULT_REALTIME_URL,
      realtimeVm: null,
      startTimeoutMs: LOCAL_START_TIMEOUT_MS,
      fault: null,
    });
  });

  it("reads the rollback drill's fault, and refuses it on production", () => {
    const env = { LINEAGE: "staging", FAULT_INJECTION: "probe-event:1" };
    expect(parseConfig([], env, FILE).fault).toEqual({ gameId: "probe-event", rooms: 1 });
    expect(() => parseConfig([], { ...env, LINEAGE: "production" }, FILE)).toThrow(/refused on production/);
  });

  it("reads the realtime VM it starts", () => {
    const vm = "projects/p-nonprod/zones/europe-central2-a/instances/room-realtime";
    expect(parseConfig([], { REALTIME_VM: vm }, FILE).realtimeVm).toBe(vm);
    expect(parseConfig([], { REALTIME_VM: "" }, FILE).realtimeVm).toBeNull();
  });

  it("waits 90 s for a VM it starts and 5 s locally, unless REALTIME_START_TIMEOUT_MS says otherwise", () => {
    const vm = "projects/p-nonprod/zones/europe-central2-a/instances/room-realtime";
    expect(VM_START_TIMEOUT_MS).toBe(90_000);
    expect(parseConfig([], { REALTIME_VM: vm }, FILE).startTimeoutMs).toBe(VM_START_TIMEOUT_MS);
    expect(parseConfig([], {}, FILE).startTimeoutMs).toBe(LOCAL_START_TIMEOUT_MS);
    expect(parseConfig([], { REALTIME_VM: vm, REALTIME_START_TIMEOUT_MS: "120000" }, FILE).startTimeoutMs).toBe(
      120_000,
    );
    expect(parseConfig([], { REALTIME_START_TIMEOUT_MS: "" }, FILE).startTimeoutMs).toBe(LOCAL_START_TIMEOUT_MS);
    for (const bad of ["0", "-1", "1.5", "soon", "600001"])
      expect(() => parseConfig([], { REALTIME_START_TIMEOUT_MS: bad }, FILE)).toThrow(/REALTIME_START_TIMEOUT_MS/);
  });

  it("reads the environment", () => {
    const config = parseConfig(
      [],
      {
        PORT: "9000",
        HOST: "0.0.0.0",
        BUILD: "b-1",
        PUBLIC_URL: "https://x.run.app",
        ALLOWED_ORIGINS: "https://a.example, https://b.example,",
        TRUST_PROXY: "1",
        ROOM_STORE: "memory",
      },
      FILE,
    );
    expect(config).toMatchObject({
      port: 9000,
      host: "0.0.0.0",
      build: "b-1",
      publicUrl: "https://x.run.app",
      allowedOrigins: ["https://a.example", "https://b.example"],
      trustProxy: true,
      store: { kind: "memory" },
    });
  });

  it("lets flags win over the environment", () => {
    const config = parseConfig(
      ["--port=1234", "--store=file", "--store-dir=/tmp/rooms"],
      { PORT: "9", ROOM_STORE: "memory" },
      FILE,
    );
    expect(config).toMatchObject({ port: 1234, store: { kind: "file", path: "/tmp/rooms" } });
  });

  it("turns relaxed limits on only by flag", () => {
    expect(parseConfig(["--relaxed-limits"], {}, FILE).relaxedLimits).toBe(true);
    expect(parseConfig([], { RELAXED_LIMITS: "1" }, FILE).relaxedLimits).toBe(false);
  });

  it.each([
    [["--port=abc"], "invalid port abc"],
    [["--port=70000"], "invalid port 70000"],
    [["--store=redis"], "invalid store redis"],
    [["--colour=blue"], "unknown flag --colour"],
    [["--verbose"], "unknown argument --verbose"],
  ])("rejects %j", (argv, message) => {
    expect(() => parseConfig(argv, {}, FILE)).toThrow(message);
  });
});

describe("cloud configuration", () => {
  it("opens Firestore in the project from GOOGLE_CLOUD_PROJECT, and the emulator when it is set", () => {
    expect(parseConfig([], { ROOM_STORE: "firestore", GOOGLE_CLOUD_PROJECT: "p-nonprod" }, FILE).store).toEqual({
      kind: "firestore",
      projectId: "p-nonprod",
    });
    expect(
      parseConfig(
        ["--store=firestore"],
        { GOOGLE_CLOUD_PROJECT: "demo", FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" },
        FILE,
      ).store,
    ).toEqual({ kind: "firestore", projectId: "demo", emulatorHost: "127.0.0.1:8080" });
    expect(() => parseConfig([], { ROOM_STORE: "firestore" }, FILE)).toThrow(/GOOGLE_CLOUD_PROJECT/);
    expect(parseConfig(["--store=emulator"], {}, FILE).store).toEqual({
      kind: "firestore",
      projectId: "demo-pet-game",
      emulatorHost: "127.0.0.1:8080",
    });
  });

  it("follows the release manifest at MANIFEST_URL", () => {
    expect(parseConfig([], { MANIFEST_URL: "gs://p-releases/manifests/staging.json" }, FILE).manifestUrl).toBe(
      "gs://p-releases/manifests/staging.json",
    );
    expect(parseConfig([], { MANIFEST_URL: "" }, FILE).manifestUrl).toBeNull();
  });
});
