import { defineConfig } from "vitest/config";

// Only the TypeScript repository scripts; backlog-migration/ keeps its own node:test suite.
export default defineConfig({
  test: {
    include: [
      "checks/**/*.test.ts",
      "commitlint/**/*.test.ts",
      "licenses/**/*.test.ts",
      "release/**/*.test.ts",
      "setup/**/*.test.ts",
      "worktrees/**/*.test.ts",
    ],
  },
});
