// Released golden fixtures never change (live-compatibility.md rule 2; ADR-0011 layer 1): against
// a base commit, no fixture file under `protocol/` or `snapshot/` was modified, deleted or renamed,
// and no key of the base's `released.json` was dropped or got another hash. Only new versions
// (new files, new keys) may be added. `fixtures.test.ts` checks a commit against itself; this checks
// it against where it came from, so editing a fixture together with its hash fails too.
//
// `node tests/release/src/fixtures/frozen.ts --base=<commit>` (CI `checks`, with the PR's merge
// base or the previous tip of main). The decision is `frozenProblems`, pure; the rest is git.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { z } from "zod";

const releasedSchema = z.record(z.string(), z.string());

/** One line of `git diff --name-status`: a status letter (M, D, R…) and the path(s). */
export interface Change {
  readonly status: string;
  readonly path: string;
}

/** Every way the head broke the base's released fixtures; none: it only added. */
export function frozenProblems(
  changes: readonly Change[],
  base: Readonly<Record<string, string>>,
  head: Readonly<Record<string, string>>,
): string[] {
  const problems = changes
    .filter((c) => /^[MDR]/.test(c.status))
    .map(
      (c) =>
        `${c.path}: ${c.status.startsWith("M") ? "modified" : c.status.startsWith("D") ? "deleted" : "renamed"}, but released fixtures never change`,
    );
  for (const [file, hash] of Object.entries(base)) {
    if (head[file] === undefined) problems.push(`released.json: ${file} was removed`);
    else if (head[file] !== hash) problems.push(`released.json: ${file} has another hash than at the base`);
  }
  return problems;
}

const ROOT = resolve(import.meta.dirname, "../../../..");
const FIXTURES = "tests/release/fixtures";

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/** `released.json` at a commit: `{}` only when the commit has none (before the fixtures existed); one that does not parse throws. */
function releasedAt(commit: string): Record<string, string> {
  const path = `${commit}:${FIXTURES}/released.json`;
  try {
    git("cat-file", "-e", path);
  } catch {
    return {};
  }
  return releasedSchema.parse(JSON.parse(git("show", path)));
}

if (import.meta.main) {
  const base = /^--base=(.+)$/.exec(process.argv[2] ?? "")?.[1];
  if (base === undefined) {
    console.error("usage: node tests/release/src/fixtures/frozen.ts --base=<commit>");
    process.exit(2);
  }
  const changes = git(
    "diff",
    "--name-status",
    "--diff-filter=MDR",
    `${base}...HEAD`,
    "--",
    `${FIXTURES}/protocol`,
    `${FIXTURES}/snapshot`,
  )
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const [status = "", ...paths] = line.split("\t");
      return { status, path: paths.join(" → ") };
    });
  const problems = frozenProblems(changes, releasedAt(base), releasedAt("HEAD"));
  for (const problem of problems) console.error(problem);
  console.log(
    problems.length === 0 ? `golden fixtures: frozen against ${base}` : `golden fixtures: ${problems.length} problems`,
  );
  process.exit(problems.length === 0 ? 0 : 1);
}
