import { defineConfig, devices } from "@playwright/test";

// The browser half of the golden replay harness (#64; ADR-0011 level 3): every replay in
// `replays/` played in Chromium, Firefox and WebKit, no servers. `pnpm --filter
// @pet-game/skyline-core e2e` (install the browsers once with `pnpm run setup --all`); CI runs it
// in the `replays` job when this package is affected. The Node half is `src/golden.test.ts`.
const ci = process.env["CI"] !== undefined;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: ci,
  retries: ci ? 1 : 0, // a pass on retry is reported as flaky and gets a task (ADR-0011)
  reporter: "list",
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
