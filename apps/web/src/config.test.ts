import { describe, expect, it } from "vitest";
import { LOCAL_CONFIG, controlChannelUrl, parseWebConfig } from "./config.ts";

describe("parseWebConfig", () => {
  it("reads the room server URL without a trailing slash", () => {
    expect(parseWebConfig({ roomServerUrl: "https://room.example/" })).toEqual({
      roomServerUrl: "https://room.example",
    });
  });

  it.each([
    null,
    "x",
    {},
    { roomServerUrl: 1 },
    { roomServerUrl: "ftp://x" },
    { roomServerUrl: "javascript:alert(1)" },
  ])("falls back to the local stack for %j", (value) => {
    expect(parseWebConfig(value)).toBe(LOCAL_CONFIG);
  });
});

describe("controlChannelUrl", () => {
  it.each([
    ["http://localhost:8787", "ws://localhost:8787/ws"],
    ["https://room-standard.run.app", "wss://room-standard.run.app/ws"],
  ])("%s → %s", (http, ws) => {
    expect(controlChannelUrl(http)).toBe(ws);
  });
});
