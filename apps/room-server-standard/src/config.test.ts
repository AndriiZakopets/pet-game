import { describe, expect, it } from "vitest";
import { DEFAULT_HOST, DEFAULT_PORT, DEFAULT_REALTIME_URL, LOCAL_ORIGINS, parseConfig } from "./config.ts";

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
      realtimeUrl: DEFAULT_REALTIME_URL,
    });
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
