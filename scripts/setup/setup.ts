// `pnpm run setup` (ADR-0011): the one setup entry point on every machine, sandbox and CI job.
// Plain Node with no dependencies, because it runs before `pnpm install`.
// Checks Node against .node-version, installs from the lockfile, then installs the Playwright
// browsers for e2e: Chromium by default, all three with `--all`, none with `--no-browsers`.
// `.local/` holds the local stack's data: the room server of `pnpm dev` creates `.local/rooms.json`
// (the file RoomStore) on first use, so there is no config to write here yet.
import { readFileSync } from "node:fs";
import { parseSetupArgs, playwrightInstallArgs } from "./browsers.ts";
import { checkNodeVersion } from "./node-version.ts";
import { runPnpm } from "./pnpm.ts";

const options = parseSetupArgs(process.argv.slice(2));
if ("error" in options) {
  console.error(`setup: ${options.error}`);
  process.exit(2);
}

const problem = checkNodeVersion(process.version, readFileSync(".node-version", "utf8"));
if (problem !== null) {
  console.error(`setup: ${problem}`);
  process.exit(1);
}

runPnpm(["install", "--frozen-lockfile"], { stdio: "inherit" });

const install = playwrightInstallArgs(options.browsers, {
  platform: process.platform,
  canInstallSystemPackages: process.getuid?.() === 0 || process.env["CI"] === "true",
});
if (install !== null) runPnpm(["--filter", "@pet-game/web", "exec", "playwright", ...install], { stdio: "inherit" });

console.log("setup: done. Next: pnpm verify");
