import { defineConfig } from "vitest/config";

// Unit tests of the shell's pure modules; the browser flows are Playwright e2e (e2e/).
export default defineConfig({ test: { include: ["src/**/*.test.ts"] } });
