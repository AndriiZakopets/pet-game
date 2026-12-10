// The deploy smoke against a real standard-pool server in this process; the realtime smoke's
// retries against a stub run of the bots (run.test.ts plays them through a real hand-off).
import { probeEvent, probeRealtime } from "@pet-game/probe-manifest";
import { type RoomServer, createRoomServer, jsonLogger, memoryRoomStore } from "@pet-game/room-server";
import { afterEach, describe, expect, it } from "vitest";
import type { RunSummary } from "./run.ts";
import { runRealtimeSmoke, runSmoke } from "./smoke.ts";

const servers: RoomServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
});

async function standard(build: string): Promise<string> {
  const server = createRoomServer({
    build,
    pool: "standard",
    publicUrl: "http://localhost:0",
    games: [probeEvent],
    store: memoryRoomStore(),
    allowedOrigins: [],
    trustProxy: false,
    logger: jsonLogger({ build }, () => {}),
  });
  servers.push(server);
  const address = await server.listen(0, "127.0.0.1");
  return `http://127.0.0.1:${address.port}`;
}

describe("deploy smoke", () => {
  it("creates a room and joins two players on the expected build", async () => {
    const url = await standard("b7");
    const result = await runSmoke({ url, build: "b7" });
    expect(result.problems).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.room).toMatch(/^[A-Z0-9]{6}$/);
  });

  it("fails when another build answers", async () => {
    const url = await standard("b6");
    expect(await runSmoke({ url, build: "b7" })).toMatchObject({ ok: false, room: null });
  });
});

const passed: RunSummary = { room: "AAAAAA", ok: true, problems: [], bots: [] };
const failed = (problem: string): RunSummary => ({ room: "BBBBBB", ok: false, problems: [problem], bots: [] });

describe("realtime smoke", () => {
  it("passes when the bots play a realtime game", async () => {
    const attempts: number[] = [];
    const result = await runRealtimeSmoke({
      url: "http://standard.example",
      run: async (_args, startTimeoutMs) => {
        attempts.push(startTimeoutMs);
        return passed;
      },
    });
    expect(result).toEqual({ ok: true, room: "AAAAAA", problems: [], attempts: 1 });
    // One attempt waits longer than the standard pool's 90 s hand-off wait (ADR-0007).
    expect(attempts[0]).toBeGreaterThan(90_000);
  });

  it("starts the game again until the VM answers (a cold VM, a cached NXDOMAIN)", async () => {
    const answers = [failed("bot 1: error start-failed"), failed("bot 1: error start-failed"), passed];
    const result = await runRealtimeSmoke({
      url: "http://standard.example",
      retryMs: 1,
      run: async () => answers.shift() ?? passed,
    });
    expect(result).toMatchObject({ ok: true, room: "AAAAAA", problems: [], attempts: 3 });
  });

  it("fails with every attempt's problems once the time is up", async () => {
    const result = await runRealtimeSmoke({
      url: "http://standard.example",
      timeoutMs: 50,
      retryMs: 1,
      run: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return failed("bot 1: error start-failed");
      },
    });
    expect(result.ok).toBe(false);
    expect(result.attempts).toBeGreaterThanOrEqual(2);
    expect(result.problems[0]).toBe("attempt 1 (room BBBBBB): bot 1: error start-failed");
  });

  it("counts a room that could not be created as a failed attempt", async () => {
    const result = await runRealtimeSmoke({
      url: "http://standard.example",
      timeoutMs: 30,
      retryMs: 1,
      run: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        throw new Error("room create failed: 503");
      },
    });
    expect(result).toMatchObject({ ok: false, room: null });
    expect(result.problems[0]).toBe("attempt 1: Error: room create failed: 503");
  });

  it("gives up on an attempt that never returns, so the total holds (a room create that hangs)", async () => {
    const result = await runRealtimeSmoke({
      url: "http://standard.example",
      timeoutMs: 30,
      attemptMs: 20,
      graceMs: 10,
      retryMs: 1,
      run: () => new Promise<RunSummary>(() => {}),
    });
    expect(result).toMatchObject({ ok: false, room: null });
    expect(result.problems[0]).toBe("attempt 1: Error: the attempt did not finish within 30 ms");
  });

  it("reports the standard pool's start-failed when no realtime pool answers", async () => {
    const server = createRoomServer({
      build: "b7",
      pool: "standard",
      publicUrl: "http://localhost:0",
      games: [probeRealtime],
      store: memoryRoomStore(),
      allowedOrigins: [],
      trustProxy: false,
      logger: jsonLogger({ build: "b7" }, () => {}),
      handOff: { realtimeUrl: "http://127.0.0.1:9", timeoutMs: 300 },
    });
    servers.push(server);
    const address = await server.listen(0, "127.0.0.1");
    const result = await runRealtimeSmoke({
      url: `http://127.0.0.1:${address.port}`,
      timeoutMs: 1_500,
      attemptMs: 1_000,
      retryMs: 10,
    });
    expect(result.ok).toBe(false);
    expect(result.problems.join("\n")).toContain("error start-failed");
  }, 10_000);
});
