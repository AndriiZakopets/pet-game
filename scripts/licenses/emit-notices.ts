// Writes the third-party licenses file of a client build (ADR-0023). Run from the package
// folder after its build, through pnpm: `node ../../scripts/licenses/emit-notices.ts <file>`.
// Data: `pnpm licenses list --json --prod` (the package's production dependencies, the same
// command the license check runs), plus each package's license file from its install folder.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runPnpm } from "../setup/pnpm.ts";
import { type Notice, formatNotices, pickLicenseFile } from "./notices.ts";
import { parsePnpmLicensesJson } from "./policy.ts";

const out = process.argv[2];
if (out === undefined) {
  console.error("usage: node emit-notices.ts <output file>");
  process.exit(2);
}

const json = parsePnpmLicensesJson(runPnpm(["licenses", "list", "--json", "--prod"]));
const notices: Notice[] = Object.entries(json).flatMap(([license, packages]) =>
  packages.flatMap((p) =>
    p.versions.map((version, i): Notice => {
      const folder = p.paths?.[i] ?? p.paths?.[0];
      const file = folder === undefined ? undefined : pickLicenseFile(readdirSync(folder));
      const text = folder === undefined || file === undefined ? undefined : readFileSync(join(folder, file), "utf8");
      const base = { name: p.name, version, license: p.license ?? license, text };
      return p.homepage === undefined ? base : { ...base, homepage: p.homepage };
    }),
  ),
);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, formatNotices(notices));
console.log(`Third-party licenses: ${notices.length} packages → ${out}`);
