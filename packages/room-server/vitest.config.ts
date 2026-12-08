import { defineConfig } from "vitest/config";

// Integration tests: the real HTTP and WebSocket server on a free port with in-memory adapters
// (ADR-0011 level 5), plus unit tests of the shell's schemas and adapters.
export default defineConfig({ test: { include: ["src/**/*.test.ts", "test/**/*.test.ts"] } });
