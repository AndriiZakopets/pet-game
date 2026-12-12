// The core purity rules (engineering.md → Purity rules for core paths) fail lint on the fixtures in
// `lint-fixtures/`. The root `.oxlintrc.json` ignores that directory, so `pnpm lint` stays green;
// this test lints it with a copy of the root config that differs only in not ignoring it.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

/** The repository root: the nearest directory up with pnpm-workspace.yaml (Stryker runs this test from a copy of the package). */
function findRoot(from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    if (dirname(dir) === dir) throw new Error("repository root not found");
  }
}
const root = findRoot(fileURLToPath(new URL(".", import.meta.url)));
const fixtures = "games/skyline/core/lint-fixtures";

interface Override {
  readonly files: readonly string[];
}
interface Diagnostic {
  readonly code: string;
  readonly filename: string;
  readonly message: string;
}

const config: { ignorePatterns: string[]; overrides: Override[] } = JSON.parse(
  readFileSync(join(root, ".oxlintrc.json"), "utf8"),
);
const dir = mkdtempSync(join(tmpdir(), "skyline-purity-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Lints the fixtures with the root rules; the override globs are anchored with `**\/` because the copy lives elsewhere. */
function lintFixtures(): Diagnostic[] {
  const copy = {
    ...config,
    $schema: undefined,
    ignorePatterns: config.ignorePatterns.filter((p) => !p.startsWith(fixtures)),
    overrides: config.overrides.map((o) => ({ ...o, files: o.files.map((f) => `**/${f}`) })),
  };
  const file = join(dir, "oxlintrc.json");
  writeFileSync(file, JSON.stringify(copy));
  const bin = join(root, "node_modules/oxlint/bin/oxlint");
  const args = [bin, "--disable-nested-config", "-c", file, "-f", "json", fixtures];
  // oxlint exits 1 when it finds errors, which is the point here: read its report either way.
  const { stdout } = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
  const report: { diagnostics: Diagnostic[] } = JSON.parse(stdout);
  return report.diagnostics;
}

const diagnostics = lintFixtures();
const codesIn = (name: string) =>
  diagnostics
    .filter((d) => d.filename.replaceAll("\\", "/").endsWith(`/${name}`))
    .map((d) => `${d.code}: ${d.message}`)
    .toSorted();

describe("core purity lint (fixtures)", () => {
  it("the root config ignores the fixtures, so `pnpm lint` does not fail on them", () => {
    expect(config.ignorePatterns).toContain(`${fixtures}/**`);
  });

  it("fails a core file that imports a Node module", () => {
    expect(codesIn("node-module.ts")).toEqual([
      "import(no-nodejs-modules): Do not import Node.js builtin module `node:fs`",
      "import(no-nodejs-modules): Do not import Node.js builtin module `path`",
    ]);
  });

  it("fails Math.sin, the other approximated Math functions and Math.random", () => {
    expect(codesIn("approximated-math.ts")).toEqual([
      "eslint(no-restricted-properties): 'Math.pow' is restricted from being used.",
      "eslint(no-restricted-properties): 'Math.random' is restricted from being used.",
      "eslint(no-restricted-properties): 'Math.sin' is restricted from being used.",
    ]);
  });

  it("fails ambient globals and shell packages", () => {
    expect(codesIn("ambient-effects.ts").map((c) => c.split(":")[0])).toEqual([
      "eslint(no-restricted-globals)",
      "eslint(no-restricted-globals)",
      "eslint(no-restricted-globals)",
      "eslint(no-restricted-imports)",
    ]);
  });

  it("passes exactly specified Math and relative core imports", () => {
    expect(codesIn("allowed.ts")).toEqual([]);
  });
});
