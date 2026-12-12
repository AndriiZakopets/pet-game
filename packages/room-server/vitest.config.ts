import { defineConfig } from "vitest/config";

// Integration tests: the real HTTP and WebSocket server on a free port with in-memory adapters
// (ADR-0011 level 5), plus unit tests of the shell's schemas and adapters.
// A test's timeout is a bound on a hang, never a speed assertion (#266): the default 5 s was one stalled
// disk operation away from failing the file store's restart test; the harness's message wait (15 s)
// stays under it.
export default defineConfig({ test: { include: ["src/**/*.test.ts", "test/**/*.test.ts"], testTimeout: 30_000 } });
