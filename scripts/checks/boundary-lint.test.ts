// The import-level package boundary rules (engineering.md → Package boundaries; `.oxlintrc.json`
// overrides) fail lint on the fixtures in `games/probe/manifest/lint-fixtures/` and
// `packages/game-contract/lint-fixtures/` (#43). The root config ignores those folders, so `pnpm
// lint` stays green; this test lints them with a copy of the root config that does not.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "../..");
const FIXTURES = ["games/probe/manifest/lint-fixtures", "packages/game-contract/lint-fixtures"];

interface Diagnostic {
  readonly code: string;
  readonly filename: string;
  readonly message: string;
}

const dir = mkdtempSync(join(tmpdir(), "boundary-lint-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Lints the fixtures with the root rules; override globs get `**\/` because the copy lives elsewhere. */
function lintFixtures(): Diagnostic[] {
  const config: { ignorePatterns: string[]; overrides: { files: string[] }[] } = JSON.parse(
    readFileSync(join(root, ".oxlintrc.json"), "utf8"),
  );
  const copy = {
    ...config,
    $schema: undefined,
    ignorePatterns: config.ignorePatterns.filter((p) => !FIXTURES.some((f) => p.startsWith(f))),
    overrides: config.overrides.map((o) => ({ ...o, files: o.files.map((f) => `**/${f}`) })),
  };
  const file = join(dir, "oxlintrc.json");
  writeFileSync(file, JSON.stringify(copy));
  const bin = join(root, "node_modules/oxlint/bin/oxlint");
  // oxlint exits 1 when it finds errors, which is the point here: read its report either way.
  const { stdout } = spawnSync(
    process.execPath,
    [bin, "--disable-nested-config", "-c", file, "-f", "json", ...FIXTURES],
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  const report: { diagnostics: Diagnostic[] } = JSON.parse(stdout);
  return report.diagnostics;
}

const diagnostics = lintFixtures();
const restricted = (name: string) =>
  diagnostics
    .filter((d) => d.filename.replaceAll("\\", "/").endsWith(name) && d.code === "eslint(no-restricted-imports)")
    .map((d) => d.message);

describe("the package boundary lint rules", () => {
  it("fail a manifest importing its core", () => {
    expect(restricted("manifest/lint-fixtures/imports-core.ts")).toEqual([
      "'@pet-game/probe-core' import is restricted from being used by a pattern.",
    ]);
  });

  it("fail a manifest importing a sync kit or its client by a relative path", () => {
    expect(restricted("manifest/lint-fixtures/imports-kit.ts")).toEqual([
      "'@pet-game/sync-realtime' import is restricted from being used by a pattern.",
      "'../../client/src/view.ts' import is restricted from being used by a pattern.",
    ]);
  });

  it("fail a platform package importing a game", () => {
    expect(restricted("game-contract/lint-fixtures/imports-game.ts")).toEqual([
      "'@pet-game/probe-manifest' import is restricted from being used by a pattern.",
      "'@pet-game/probe-definition' import is restricted from being used by a pattern.",
    ]);
  });

  it("pass what each may import", () => {
    const allowed = diagnostics.filter((d) => d.filename.replaceAll("\\", "/").endsWith("/allowed.ts"));
    expect(allowed).toEqual([]);
  });
});
