// License check (ADR-0023): fails when any installed dependency, development tools included,
// has a license outside the allow list. Run with `pnpm licenses:check` after `pnpm install`.
// Workspace packages are not dependencies to pnpm and are not listed.
import { readFileSync } from "node:fs";
import { runPnpm } from "../setup/pnpm.ts";
import { checkLicenses, flattenPnpmLicenses, parsePnpmLicensesJson, patchedPackageNames } from "./policy.ts";

const output = runPnpm(["licenses", "list", "--json"]);

const packages = flattenPnpmLicenses(parsePnpmLicensesJson(output));
const violations = checkLicenses(packages, patchedPackageNames(readFileSync("pnpm-lock.yaml", "utf8")));

if (violations.length === 0) {
  console.log(`License check: ${packages.length} packages, all within the allow list (ADR-0023).`);
} else {
  for (const v of violations) console.error(`${v.name}@${v.versions.join(", ")}: "${v.license}": ${v.reason}`);
  console.error(`License check failed: ${violations.length} of ${packages.length} packages (ADR-0023).`);
  process.exitCode = 1;
}
