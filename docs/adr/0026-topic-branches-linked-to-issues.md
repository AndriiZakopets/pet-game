# ADR-0026: Topic branches are created linked to their issue

- **Status:** Accepted (2026-12-10, the owner's decision in chat, #173)
- **Date:** 2026-12-10
- **Research:** none; GitHub Docs, "Linking a pull request to an issue" and "Creating a branch for an issue" (read 2026-12-10, #168).
- **Changes:**
  - [ADR-0022](0022-agents-use-owner-gh-login.md) → Decision 1: branch writes go through `git`, except that `gh issue develop` creates the topic branch through the GitHub API. ADR-0022's status line says `Amended by ADR-0026 (2026-12-10): gh issue develop creates the topic branch`.
  - [ADR-0012](0012-mcp-automation.md) → Decision, "Branch writes go through `git`": the same exception. ADR-0012's status line says `Amended by ADR-0026 (2026-12-10): gh issue develop creates the topic branch`.

## Context

The owner saw that issues were not tied to their branches, commits and PRs (#168). GitHub shows a branch in an issue's Development panel only when the branch was created from the issue (`gh issue develop`, or the issue's "Create a branch"); an existing branch can be linked only by hand in the web UI. `gh issue develop` creates the branch through the GitHub API, which ADR-0022 Decision 1 and ADR-0012 ruled out for branch writes, so that the local hooks (ADR-0008) check every commit.

## Options considered

All $0.

1. **A. `gh issue develop` creates the topic branch** (chosen). The branch is linked from the start and its PR is linked automatically. The API call only points a new branch at `main`'s head: it adds no commit, so no hook is skipped.
2. **B. Keep `git switch -c`.** No exception; the issue shows nothing until the PR, and `Refs #N` PRs never reach Development.
3. **C. Link branches by hand in the web UI.** Not possible for an agent, easy for the owner to forget.

## Decision

1. Topic branches, hotfix and revert branches included, are created with `gh issue develop N --name <type>/<N>-<slug> --base main --checkout` (`work-task`, `docs/git-workflow.md`). This is the one branch write through the GitHub API; every commit and push still goes through `git`, so the hooks run.
2. A PR that should leave its issue open (`Refs #N`) drops the branch link before it opens (`open-pr`), because a linked PR closes the issue when it merges; if one still closes it, the agent reopens it (`review-change`, `docs/standards/ai-agents.md` → Review and merge 5).
3. The `commit-msg` hook adds a `Refs: #N` trailer to each commit on a `<type>/<N>-<slug>` branch, so the commits show on the issue's timeline.

## Consequences

- Easier: every issue shows its branch, then its PR, in Development, and its commits on the timeline.
- Harder: `Refs #N` PRs need the unlink step; the issue timeline gets an entry for every pushed commit, again after a rebase.
- Revisit if GitHub drops the public-preview "create a branch for an issue" feature or changes how linked PRs close issues.

## Owner's verdict

- **2026-12-10: accepted** (owner, in chat): the `gh issue develop` exception, unlinking `Refs #N` PRs before they open, and the `Refs: #N` trailer form, as proposed on #168 and PR #169.

## Revision log

- 2026-12-10, accepted (owner, in chat); ADR-0022 and ADR-0012 updated in place (#173).
