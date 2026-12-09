import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// End-to-end tests of the built shell and both room servers (ADR-0006, ADR-0011 level 8). `pnpm e2e` runs Chromium,
// as CI does on pull requests; `pnpm --filter @pet-game/web e2e:all` runs all three browsers
// (install them with `pnpm run setup -- --all`). The web server is the production build served
// by `vite preview`, so the tests also see what the build emits (the third-party licenses file).
const port = 4173;
const ci = process.env["CI"] !== undefined;
/** Room records of e2e runs: kept apart from `pnpm dev`'s `.local/rooms/`; each run's codes are new. */
const STORE_DIR = "../../.local/e2e-rooms";
// Each run starts with an empty store. Only the main process clears it, before it starts the room
// servers (test workers load this file too, while the servers run). `globalSetup` would be too late:
// it runs after the servers start. Room servers reused from an earlier run (locally) lose that run's
// records too; they keep no cache of the store, and every test creates its own rooms.
if (process.env["TEST_WORKER_INDEX"] === undefined)
  rmSync(fileURLToPath(new URL(STORE_DIR, import.meta.url)), { recursive: true, force: true });

export default defineConfig({
  testDir: "e2e",
  forbidOnly: ci,
  retries: ci ? 1 : 0, // a pass on retry is reported as flaky and gets a task (ADR-0011)
  reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
  // Ukrainian browser by default: the primary locale. Tests that need another one set it.
  use: { baseURL: `http://localhost:${port}`, locale: "uk-UA", trace: "retain-on-failure" },
  // The local stack: the built shell, the standard room server it reaches through
  // public/config.json and the realtime room server a started game moves to, with the per-IP
  // limits raised (every context shares one IP). The two servers share a store directory, as they
  // share the cloud store: the start hand-off goes through the room record.
  webServer: [
    {
      command: ci ? "pnpm run preview" : "pnpm run build && pnpm run preview",
      url: `http://localhost:${port}`,
      reuseExistingServer: !ci,
      timeout: 120_000,
    },
    {
      command: `node ../room-server-standard/src/main.ts --store-dir=${STORE_DIR} --relaxed-limits`,
      url: "http://localhost:8787/health",
      reuseExistingServer: !ci,
      timeout: 30_000,
    },
    {
      command: `node ../room-server-realtime/src/main.ts --store-dir=${STORE_DIR} --relaxed-limits`,
      url: "http://localhost:8788/health",
      reuseExistingServer: !ci,
      timeout: 30_000,
    },
  ],
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
