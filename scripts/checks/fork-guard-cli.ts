// Runs the fork guard (fork-guard.ts, #216) on this repository's workflows: `pnpm workflows:check`
// (part of `pnpm verify`; CI `checks` runs it after setup). Exit 0 when they pass, 1 with one line
// per problem otherwise.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { forkGuardProblems } from "./fork-guard.ts";

const dir = join(import.meta.dirname, "../../.github/workflows");
const files = readdirSync(dir, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map(({ name }) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
const problems = forkGuardProblems(files);
if (problems.length === 0) {
  console.log(
    `Fork guard: ${files.length} workflow files, allowed triggers only, every credentialed pull_request job skips fork PRs.`,
  );
} else {
  for (const p of problems) console.error(`fork-guard: ${p}`);
  process.exitCode = 1;
}
