// `pnpm run setup` (ADR-0011): the one setup entry point on every machine, sandbox and CI job.
// Plain Node with no dependencies, because it runs before `pnpm install`.
// Today: checks Node against .node-version and installs from the lockfile. Playwright browsers
// (`--all` for all three) and the `.local/` config are added with the e2e and dev-stack slices of #28.
import { readFileSync } from "node:fs";
import { checkNodeVersion } from "./node-version.ts";
import { runPnpm } from "./pnpm.ts";

const problem = checkNodeVersion(process.version, readFileSync(".node-version", "utf8"));
if (problem !== null) {
  console.error(`setup: ${problem}`);
  process.exit(1);
}

runPnpm(["install", "--frozen-lockfile"], { stdio: "inherit" });
console.log("setup: done. Next: pnpm verify");
