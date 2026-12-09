import { describe, expect, it } from "vitest";
import { DEFAULT_ARGS, parseArgs } from "./args.ts";

describe("parseArgs", () => {
  it("defaults to two bots on the local stack over WebRTC", () => {
    expect(parseArgs([])).toEqual(DEFAULT_ARGS);
  });

  it("reads every flag", () => {
    expect(
      parseArgs([
        "--url=http://localhost:9000/",
        "--players=8",
        "--duration=3",
        "--transport=websocket",
        "--seed=42",
        "--game=x",
      ]),
    ).toEqual({
      url: "http://localhost:9000",
      game: "x",
      players: 8,
      durationMs: 3_000,
      transport: "websocket",
      seed: 42,
    });
  });

  it.each([
    ["--players=9", "invalid --players=9"],
    ["--duration=0", "invalid --duration=0"],
    ["--transport=udp", "unknown argument --transport=udp"],
    ["--verbose", "unknown argument --verbose"],
  ])("refuses %s", (arg, message) => {
    expect(() => parseArgs([arg])).toThrow(message);
  });
});
