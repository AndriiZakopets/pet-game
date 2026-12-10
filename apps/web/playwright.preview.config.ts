import { defineConfig, devices } from "@playwright/test";

// A pull request's preview in Chromium (ADR-0011 → e2e on the preview; ci.yml → preview): the
// deployed Hosting channel with its real headers (firebase.json → Content-Security-Policy) and the
// PR's room server on Cloud Run. No local servers. `PREVIEW_URL` is the channel URL.
const baseURL = process.env["PREVIEW_URL"];
if (baseURL === undefined || baseURL === "") throw new Error("PREVIEW_URL is not set");

export default defineConfig({
  testDir: "e2e-preview",
  forbidOnly: true,
  retries: 1, // a pass on retry is reported as flaky and gets a task (ADR-0011)
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL, locale: "uk-UA", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
