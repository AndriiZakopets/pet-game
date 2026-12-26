import { defineConfig } from "vitest/config";

// Coverage gate on this core package (engineering.md → Testing 3): 100% lines, functions and
// statements and ≥ 95% branches per file, and 100% branches for the fixed-point module (#64).
// #99 moves the gate to every core path.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // The whole-state properties (seat order, stacking) take well under a second locally but can pass
    // Vitest's default 5 s under coverage on a shared CI runner (#295).
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // The generated level data (games/hurtom/levels, #292) is one typed literal per file, not code.
      exclude: ["src/**/*.test.ts", "src/levels/data/**"],
      reporter: ["text-summary", "text"],
      thresholds: {
        perFile: true,
        lines: 100,
        functions: 100,
        statements: 100,
        branches: 95,
        "src/fixed.ts": { lines: 100, functions: 100, statements: 100, branches: 100 },
      },
    },
  },
});
