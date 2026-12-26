import { defineConfig } from "vitest/config";

// The wire-total and netcode tests play a minute of an 8-player room on fake timers; give slow CI
// runners room (as the core's tests, #295).
export default defineConfig({ test: { include: ["src/**/*.test.ts"], testTimeout: 60_000 } });
