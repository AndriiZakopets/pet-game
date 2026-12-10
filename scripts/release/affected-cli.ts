// release.yml's `plan` job: prints which deployables this run releases (affected.ts) as
// `<deployable>=true|false` lines and `deployables=<names>`, appended to $GITHUB_OUTPUT when set.
//
//   node scripts/release/affected-cli.ts <base commit or ""> <deployed deployables, space-separated>
//
// Needs the full git history (actions/checkout with fetch-depth: 0) and runs Turborepo through
// `npx` at the catalog's exact version, as ci.yml's `affected` job does (no install).
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { DEPLOYABLES, type Deployable } from "@pet-game/release-manifest";
import { affectedDeployables, relevantFiles, versionOnlyChange } from "./affected.ts";

function git(args: readonly string[]): string {
  return execFileSync("git", args, { encoding: "utf8" });
}

function turboAffected(base: string): string[] {
  const version = /^ {2}turbo: (\S+)$/m.exec(readFileSync("pnpm-workspace.yaml", "utf8"))?.[1];
  if (version === undefined) throw new Error("turbo version not found in pnpm-workspace.yaml");
  const json = execFileSync("npx", ["--yes", `turbo@${version}`, "ls", "--affected", "--output=json"], {
    encoding: "utf8",
    env: { ...process.env, TURBO_SCM_BASE: base, TURBO_TELEMETRY_DISABLED: "1" },
  });
  const parsed: { packages: { items: { name: string }[] } } = JSON.parse(json);
  return parsed.packages.items.map((p) => p.name);
}

const [baseArg = "", deployedArg = ""] = process.argv.slice(2);
// A base that is not in this history (a force push rewrote it) counts as no base: everything.
let base: string | null = baseArg === "" ? null : baseArg;
if (base !== null) {
  try {
    git(["cat-file", "-e", `${base}^{commit}`]);
  } catch {
    console.log(`base ${base} is not in the history: releasing everything`);
    base = null;
  }
}
const deployed = DEPLOYABLES.filter((d) => deployedArg.split(" ").includes(d));
// --no-renames: a moved file counts at both paths, so the package it left is affected too.
const changedFiles =
  base === null ? [] : git(["diff", "--name-only", "--no-renames", base, "HEAD"]).split("\n").filter(Boolean);
const packageJsonAt = (rev: string) => git(["show", `${rev}:package.json`]);
const versionOnly =
  base !== null &&
  changedFiles.includes("package.json") &&
  versionOnlyChange(packageJsonAt(base), packageJsonAt("HEAD"));
const affected: Deployable[] = affectedDeployables({
  base,
  changedFiles,
  versionOnlyPackageJson: versionOnly,
  // Turborepo only when something but release-please's files changed (its root package.json rule would mark everything).
  turboAffected: base === null || relevantFiles(changedFiles, versionOnly).length === 0 ? [] : turboAffected(base),
  deployed,
});

const lines = [...DEPLOYABLES.map((d) => `${d}=${affected.includes(d)}`), `deployables=${affected.join(" ")}`];
console.log(
  `base: ${base ?? "none"}; changed files: ${changedFiles.length}; affected: ${affected.join(" ") || "nothing"}`,
);
const output = process.env["GITHUB_OUTPUT"];
if (output === undefined) console.log(lines.join("\n"));
else appendFileSync(output, `${lines.join("\n")}\n`);
