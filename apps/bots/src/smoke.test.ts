// The deploy smoke against a real standard-pool server in this process.
import { probeEvent } from "@pet-game/probe-manifest";
import { type RoomServer, createRoomServer, jsonLogger, memoryRoomStore } from "@pet-game/room-server";
import { afterEach, describe, expect, it } from "vitest";
import { runSmoke } from "./smoke.ts";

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
