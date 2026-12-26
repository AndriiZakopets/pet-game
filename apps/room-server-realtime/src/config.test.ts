import { DEFAULT_REALTIME_CONFIG } from "@pet-game/sync-realtime";
import { describe, expect, it } from "vitest";
import { DEFAULT_HOST, DEFAULT_PORT, DEFAULT_UDP_PORTS, LOCAL_ORIGINS, parseConfig } from "./config.ts";

const DIR = "/repo/.local/rooms";

describe("parseConfig", () => {
  it("defaults to the local stack", () => {
    expect(parseConfig([], {}, DIR)).toEqual({
      port: DEFAULT_PORT,
      host: DEFAULT_HOST,
      build: "local",
      lineage: "local",
      publicUrl: `http://localhost:${DEFAULT_PORT}`,
      allowedOrigins: LOCAL_ORIGINS,
      trustProxy: false,
      relaxedLimits: false,
      store: { kind: "file", path: DIR },
      manifestUrl: null,
      webrtc: {
        portRangeBegin: DEFAULT_UDP_PORTS[0],
        portRangeEnd: DEFAULT_UDP_PORTS[1],
        iceServers: [],
        bindAddress: DEFAULT_HOST,
      },
      realtime: DEFAULT_REALTIME_CONFIG,
      inGameMoves: false,
      hurtomLevel: null,
    });
  });

  it("plays another Hurtom level with --hurtom-level on a local store, never on the cloud's", () => {
    expect(parseConfig(["--hurtom-level=test-room"], {}, DIR).hurtomLevel).toBe("test-room");
    expect(() => parseConfig(["--hurtom-level="], {}, DIR)).toThrow("--hurtom-level is for a local stack only");
    expect(() =>
      parseConfig(["--hurtom-level=test-room"], { ROOM_STORE: "firestore", GOOGLE_CLOUD_PROJECT: "p" }, DIR),
    ).toThrow("--hurtom-level is for a local stack only");
  });

  it("reads the environment", () => {
    const config = parseConfig(
      [],
      {
        PORT: "9000",
        UDP_PORT_BEGIN: "41000",
        UDP_PORT_END: "41009",
        ICE_SERVERS: "stun:stun.example:3478,",
        RTC_BIND_ADDRESS: "10.0.0.2",
        NETCODE_INPUT_DELAY_CAP_MS: "80",
        ROOM_STORE: "memory",
        IN_GAME_MOVES: "1",
      },
      DIR,
    );
    expect(config).toMatchObject({
      port: 9000,
      store: { kind: "memory" },
      webrtc: {
        portRangeBegin: 41_000,
        portRangeEnd: 41_009,
        iceServers: ["stun:stun.example:3478"],
        bindAddress: "10.0.0.2",
      },
      realtime: { ...DEFAULT_REALTIME_CONFIG, inputDelayCapMs: 80 },
      inGameMoves: true,
    });
  });

  it("gathers ICE candidates on every interface when HTTP listens on every interface", () => {
    expect(parseConfig([], { HOST: "0.0.0.0" }, DIR).webrtc?.bindAddress).toBeUndefined();
  });

  it("turns WebRTC off with --no-webrtc", () => {
    expect(parseConfig(["--no-webrtc", "--relaxed-limits"], {}, DIR)).toMatchObject({
      webrtc: null,
      relaxedLimits: true,
    });
  });

  it.each([
    [["--nope"], {}, "unknown argument --nope"],
    [["--colour=red"], {}, "unknown flag --colour"],
    [[], { PORT: "70000" }, "invalid port 70000"],
    [[], { UDP_PORT_BEGIN: "41000", UDP_PORT_END: "40000" }, "UDP_PORT_END is below UDP_PORT_BEGIN"],
    [[], { NETCODE_FREEZE_MS: "0" }, "invalid NETCODE_FREEZE_MS 0"],
    [[], { ROOM_STORE: "disk" }, "invalid store disk"],
  ])("refuses %j %j", (argv, env, message) => {
    expect(() => parseConfig(argv, env, DIR)).toThrow(message);
  });
});

describe("cloud configuration", () => {
  it("opens Firestore in the project from GOOGLE_CLOUD_PROJECT, and the emulator when it is set", () => {
    expect(parseConfig([], { ROOM_STORE: "firestore", GOOGLE_CLOUD_PROJECT: "p-nonprod" }, DIR).store).toEqual({
      kind: "firestore",
      projectId: "p-nonprod",
    });
    expect(
      parseConfig(
        ["--store=firestore"],
        { GOOGLE_CLOUD_PROJECT: "demo", FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" },
        DIR,
      ).store,
    ).toEqual({ kind: "firestore", projectId: "demo", emulatorHost: "127.0.0.1:8080" });
    expect(() => parseConfig([], { ROOM_STORE: "firestore" }, DIR)).toThrow(/GOOGLE_CLOUD_PROJECT/);
    expect(parseConfig(["--store=emulator"], {}, DIR).store).toEqual({
      kind: "firestore",
      projectId: "demo-pet-game",
      emulatorHost: "127.0.0.1:8080",
    });
  });

  it("follows the release manifest at MANIFEST_URL", () => {
    expect(parseConfig([], { MANIFEST_URL: "gs://p-releases/manifests/staging.json" }, DIR).manifestUrl).toBe(
      "gs://p-releases/manifests/staging.json",
    );
    expect(parseConfig([], { MANIFEST_URL: "" }, DIR).manifestUrl).toBeNull();
  });
});
