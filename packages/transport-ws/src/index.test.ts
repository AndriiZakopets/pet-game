import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { type Connection, type UpgradeDecision, attachWebSocketServer, rawBytes, rawText } from "./index.ts";

let server: Server;
let attached: { close(): void } | undefined;

async function start(decide: () => UpgradeDecision, onConnection: (c: Connection) => void): Promise<string> {
  server = createServer((_, response) => response.writeHead(404).end());
  attached = attachWebSocketServer(server, { path: "/ws", maxFrameBytes: 64, decide, onConnection });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === "string") throw new Error("not listening");
  return `ws://127.0.0.1:${address.port}`;
}

function open(url: string): Promise<WebSocket> {
  const socket = new WebSocket(url);
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
  });
}

afterEach(async () => {
  attached?.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("attachWebSocketServer", () => {
  it("passes text frames both ways", async () => {
    const url = await start(
      () => ({ accept: true }),
      (c) => c.onMessage((text) => c.send(`echo:${text}`)),
    );
    const socket = await open(`${url}/ws`);
    const reply = new Promise<string>((resolve) => socket.once("message", (d) => resolve(rawText(d))));
    socket.send("привіт");
    expect(await reply).toBe("echo:привіт");
    socket.close();
  });

  it("passes binary frames both ways once a binary handler is set", async () => {
    const url = await start(
      () => ({ accept: true }),
      (c) => c.onBinary((bytes) => c.sendBinary(Uint8Array.from(bytes, (b) => b + 1))),
    );
    const socket = await open(`${url}/ws`);
    const reply = new Promise<Uint8Array>((resolve) =>
      socket.once("message", (d, isBinary) => {
        expect(isBinary).toBe(true);
        resolve(rawBytes(d));
      }),
    );
    socket.send(Uint8Array.from([1, 2, 255]));
    expect([...(await reply)]).toEqual([2, 3, 0]);
    socket.close();
  });

  it("reads payloads in every form ws hands over", () => {
    expect([...rawBytes([Buffer.from([1]), Buffer.from([2])])]).toEqual([1, 2]);
    expect([...rawBytes(Uint8Array.from([3, 4]).buffer)]).toEqual([3, 4]);
    expect(rawText(Buffer.from("ok"))).toBe("ok");
  });

  it("refuses other paths with 404 and refused upgrades with their status", async () => {
    let decision: UpgradeDecision = { accept: false, status: 429 };
    const url = await start(
      () => decision,
      () => {},
    );
    await expect(open(`${url}/other`)).rejects.toThrow(/404/);
    await expect(open(`${url}/ws`)).rejects.toThrow(/429/);
    decision = { accept: false, status: 403 };
    await expect(open(`${url}/ws`)).rejects.toThrow(/403/);
  });

  it("closes on binary frames (1003) and oversized frames (1009), and reports the close", async () => {
    let closed = 0;
    const url = await start(
      () => ({ accept: true }),
      (c) => c.onClose(() => closed++),
    );
    for (const [payload, code] of [
      [Buffer.from([1, 2, 3]), 1003],
      ["x".repeat(65), 1009],
    ] as const) {
      const socket = await open(`${url}/ws`);
      const closeCode = new Promise<number>((resolve) => socket.once("close", resolve));
      socket.send(payload);
      expect(await closeCode).toBe(code);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(closed).toBe(2);
  });

  it("closes from the server side with a code and stops sending afterwards", async () => {
    let connection: Connection | undefined;
    const url = await start(
      () => ({ accept: true }),
      (c) => {
        connection = c;
      },
    );
    const socket = await open(`${url}/ws`);
    const closeCode = new Promise<number>((resolve) => socket.once("close", resolve));
    await new Promise((resolve) => setTimeout(resolve, 20));
    connection?.close(1008, "policy");
    expect(await closeCode).toBe(1008);
    expect(() => connection?.send("late")).not.toThrow();
  });
});
