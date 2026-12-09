// Conventional Commits (ADR-0003, docs/standards/ai-agents.md → Branches and pull requests 4).
// Used by the `commit-msg` git hook (.githooks/commit-msg) and the CI `pr-title` job
// (.github/workflows/pr.yml): with squash merges the PR title becomes the commit on main.
// Tests: scripts/commitlint/config.test.ts (also Dependabot's and release-please's titles, ADR-0020).
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    // The types this repository uses (#101); `style` is left out, formatting is oxfmt's job.
    "type-enum": [2, "always", ["feat", "fix", "docs", "chore", "refactor", "test", "ci", "revert", "perf", "build"]],
    // Bodies and footers may hold long URLs and command lines; only the header is limited (100).
    "body-max-line-length": [0],
    "footer-max-line-length": [0],
    // Dependabot writes "chore(deps): Bump …" with a capital letter whatever the prefix (#165), so
    // the summary's case is not checked. Lower case stays the convention (open-pr skill).
    "subject-case": [0],
  },
};
