// `pnpm levels:generate` writes the level data from the Tiled maps; `pnpm levels:check` (the same with
// --check) writes nothing and exits 1 when the committed data is not what the converter makes.
import { LEVEL_PATHS, checkLevels, generateLevels } from "./generate.ts";

const check = process.argv.includes("--check");
const problems = check ? checkLevels(LEVEL_PATHS) : generateLevels(LEVEL_PATHS);
for (const problem of problems) console.error(problem);
console.log(
  problems.length === 0 ? (check ? "levels: up to date" : "levels: written") : `levels: ${problems.length} problem(s)`,
);
process.exit(problems.length === 0 ? 0 : 1);
