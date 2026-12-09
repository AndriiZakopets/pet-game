// The repository's commitlint config (commitlint.config.js), as the `commit-msg` hook and the
// CI `pr-title` job apply it. Loaded the way the CLI loads it, so ignores and the preset count too.
import lint from "@commitlint/lint";
import load from "@commitlint/load";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));

let check: (message: string) => Promise<{ valid: boolean; errors: string[] }>;

beforeAll(async () => {
  const config = await load({}, { cwd: root, file: "commitlint.config.js" });
  check = async (message) => {
    const report = await lint(message, config.rules, {
      ...(config.parserPreset?.parserOpts ? { parserOpts: config.parserPreset.parserOpts } : {}),
      plugins: config.plugins,
      ignores: config.ignores,
      defaultIgnores: config.defaultIgnores,
    });
    return { valid: report.valid, errors: report.errors.map((e) => e.name) };
  };
});

describe("commitlint.config.js", () => {
  it.each([
    "feat(web): play the probe squares in the browser after the start hand-off (#151)",
    "fix: keep the room open after a reconnect",
    "docs(ai): describe the whole task lifecycle as the run-task skill",
    "chore!: drop Node 24",
    "refactor(room-core): split the lobby reducer",
    "test: cover the join-by-code errors",
    "ci: run the hook tests",
    "perf(sync-realtime): reuse the snapshot buffer",
    "build: pin turbo",
    "revert: feat(web): play the probe squares (#151)\n\nThis reverts commit ca4f140.",
    // Dependabot (ADR-0020) and release-please (ADR-0003) titles.
    "chore(deps): bump the npm-minor-patch group across 1 directory with 5 updates",
    "chore(deps-dev): bump @commitlint/cli from 21.3.0 to 21.4.0",
    "ci(deps): bump actions/checkout from 7.0.1 to 7.0.2",
    // Dependabot's real titles start with a capital letter (#160, #161; #165).
    "chore(deps): Bump turbo from 2.11.13 to 2.11.14 in the npm-minor-patch group across 1 directory",
    "ci(deps): Bump actions/setup-node from 7.1.0 to 7.2.0 in the github-actions group across 1 directory",
    "chore(main): release 1.2.0",
    // Commits git writes itself are ignored, as by the CLI.
    'Revert "feat: demo"\n\nThis reverts commit ca4f140.',
    "fixup! feat: demo",
    "Merge branch 'main' into feat/demo",
    // Long lines in a body or footer (URLs, commands) are allowed.
    `feat: link the source\n\nSee ${"https://example.invalid/".padEnd(140, "x")}\n\nRefs: #101 ${"y".repeat(120)}`,
  ])("accepts %j", async (message) => {
    expect(await check(message)).toEqual({ valid: true, errors: [] });
  });

  it.each([
    ["no type", "add the join screen", "type-empty"],
    ["unknown type", "feature: add the join screen", "type-enum"],
    ["style is not used here", "style: reformat", "type-enum"],
    ["upper-case type", "Feat: add the join screen", "type-case"],
    ["empty subject", "feat: ", "subject-empty"],
    ["full stop at the end", "feat: add the join screen.", "subject-full-stop"],
    ["header over 100 characters", `feat: ${"a".repeat(95)}`, "header-max-length"],
  ])("rejects a message with %s", async (_case, message, rule) => {
    const result = await check(message);
    expect(result.valid).toBe(false);
    expect(result.errors).toContain(rule);
  });
});
