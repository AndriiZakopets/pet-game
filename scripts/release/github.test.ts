import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// A GitHub API that accepts the request and never answers.
let server: Server;
let api: typeof import("./github.ts").api;

beforeAll(async () => {
  server = createServer(() => {});
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo; // oxlint-disable-line typescript/no-unsafe-type-assertion -- listen(0) on TCP
  vi.stubEnv("GITHUB_API_URL", `http://127.0.0.1:${port}`);
  vi.stubEnv("GITHUB_TOKEN", "test");
  ({ api } = await import("./github.ts"));
});

afterAll(() => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  server.close();
});

describe("GitHub API calls", () => {
  it("fail instead of hanging when GitHub does not answer", async () => {
    await expect(api("repos/o/r/commits/abc/pulls", { timeoutMs: 100 })).rejects.toThrow(/timeout|aborted/i);
  });
});
