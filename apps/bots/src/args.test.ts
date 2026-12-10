import { describe, expect, it } from "vitest";
import { DEFAULT_ARGS, USAGE, parseArgs } from "./args.ts";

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
        "--room=k7m-q4x",
        "--web=http://localhost:4173/",
      ]),
    ).toEqual({
      url: "http://localhost:9000",
      web: "http://localhost:4173",
      game: "x",
      room: "K7MQ4X",
      players: 8,
      durationMs: 3_000,
      transport: "websocket",
      seed: 42,
    });
  });

  it("reads --duration=0 as until stopped", () => {
    expect(parseArgs(["--duration=0"]).durationMs).toBe(0);
  });

  it.each([
    ["--players=9", "invalid --players=9"],
    ["--duration=-1", "invalid --duration=-1"],
    ["--room=ABC", "invalid --room=ABC"],
    ["--room=K7MQ4O", "invalid --room=K7MQ4O"],
    ["--transport=udp", "unknown argument --transport=udp"],
    ["--verbose", "unknown argument --verbose"],
  ])("refuses %s", (arg, message) => {
    expect(() => parseArgs([arg])).toThrow(message);
    expect(() => parseArgs([arg])).toThrow(USAGE);
  });
});
