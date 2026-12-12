// Runs the package boundary check (package-boundaries.ts, #43) on this workspace: `pnpm
// boundaries:check` (part of `pnpm verify`; CI `checks` runs it after setup, outside Turborepo's
// affected filter, because a change to any package.json can break a boundary). Exit 0 when the
// workspace keeps every boundary, 1 with one line per problem otherwise.
import { join } from "node:path";
import { checkBoundaries, readWorkspace } from "./package-boundaries.ts";

const workspace = readWorkspace(join(import.meta.dirname, "../.."));
const problems = checkBoundaries(workspace);
if (problems.length === 0) {
  console.log(`Package boundaries: ${workspace.length} workspace packages, every boundary kept.`);
} else {
  for (const p of problems) console.error(`package-boundaries: ${p}`);
  process.exitCode = 1;
}
