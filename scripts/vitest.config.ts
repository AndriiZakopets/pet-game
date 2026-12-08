import { defineConfig } from "vitest/config";

// Only the TypeScript repository scripts; backlog-migration/ keeps its own node:test suite.
export default defineConfig({ test: { include: ["licenses/**/*.test.ts", "setup/**/*.test.ts"] } });
