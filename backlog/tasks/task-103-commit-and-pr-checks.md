---
id: task-103
title: Enforce Conventional Commits, PR titles and pre-commit format and lint
status: To Do
phase: B
labels: [tooling, git, ci, phase-b]
dependencies: [task-11]
created: 2026-12-06
---

## Goal

Make the commit and PR conventions mechanical: a `commit-msg` hook, a `pre-commit` hook that formats and lints staged files, and CI jobs `pr-title` and `do-not-merge`, with the `main` guard moved into the hook runner unchanged. Part of the Phase B bootstrap (task-12 epic).

## Context

- `docs/standards/ai-agents.md` → Branches and pull requests, Enforcement; `docs/standards/engineering.md` → Change management.
- ADR-0008 (`.githooks/` guard; task-12 may move it into a hook runner, same rules); ADR-0003 final draft (PR #10, Proposed): squash merges, PR title becomes the commit, `pr-title` and `do-not-merge` checks, release-please.
- ADR-0010 (PR #9, Proposed) section 4: `commit-msg` and `pre-commit` rows.
- task-22 (PR #7): gitleaks in `pre-commit` and `pre-push`; it moves with the hooks.
- Conventional Commits: https://www.conventionalcommits.org/en/v1.0.0/; commitlint: https://commitlint.js.org/guides/getting-started.html; lefthook: https://github.com/evilmartians/lefthook

## Deliverables

- Hook runner chosen and pinned (starting hypothesis: lefthook, an npm package installed by `pnpm install`, with `{staged_files}`), with:
  - `pre-commit`: block on `main` (as today), `oxfmt` and `oxlint` on staged files, gitleaks (task-22);
  - `pre-merge-commit` and `pre-push`: the `main` guard as today;
  - `commit-msg`: commitlint with `@commitlint/config-conventional`; types `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `revert`, `perf`, `build`.
- CI `pr-title` job: the PR title passes the same commitlint config.
- CI `do-not-merge` job: fails while the label is set.
- `.githooks/` removed only after the runner's hooks pass the checks recorded in task-4 / ADR-0008; AGENTS.md → Commands and README → Setup updated.
- `.claude/hooks/guard-bash.sh` keeps blocking the hook bypass flags and `core.hooksPath` changes; update its `core.hooksPath` rule if the runner uses another mechanism.

## Acceptance criteria

- [ ] WHEN a commit message is not a Conventional Commit, THE `commit-msg` hook SHALL reject it (command output in Notes).
- [ ] WHEN a PR title is not a Conventional Commit, THE `pr-title` job SHALL fail (demonstrated run).
- [ ] WHEN a PR carries the `do-not-merge` label, THE `do-not-merge` job SHALL fail (demonstrated run).
- [ ] The `main` guard still blocks commits, local merges, pushes, force-pushes and deletion on `main` (re-run task-4's checks).
- [ ] `pre-commit` adds under 2 seconds for a typical commit on the owner's machine (measured).
- [ ] Docs sweep recorded.

## Notes

- Rests on ADR-0003's final draft and ADR-0010, both Proposed; if the owner keeps merge commits instead of squash, every topic commit must be Conventional and `pr-title` matters less.
