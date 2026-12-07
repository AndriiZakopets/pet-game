# ADR-0021: Agents merge their own PRs after an independent review loop

- **Status:** Accepted (2026-12-07, the owner's decision in chat). Amended by [ADR-0022](0022-agents-use-owner-gh-login.md): no GitHub MCP server.
- **Date:** 2026-12-07
- **Research:** none; ADR-0012 → Options considered, item 6, lists the merge-gate options.
- **Changes:**
  - [ADR-0012](0012-mcp-automation.md) → merge gate: M1 ("the owner merges every PR") is replaced by M2 with an independent review loop. "Path from task to production" step 4 and verdict item 3 no longer hold for topic PRs. The merge bot (M3) stays deferred and not planned; the GitHub MCP server keeps `merge_pull_request` excluded, because agents merge with `gh`. ADR-0012's status line says `Amended by ADR-0021: agents merge topic PRs after an independent review`.
  - [ADR-0010](0010-ai-dev-framework.md) → lane steps: step 7 (review) runs after step 9 (PR) in every lane, always in a fresh context (lane S's self-check is gone), repeats until clean, and ends with the merge. ADR-0010's status line says `Amended by ADR-0021: review after the PR, then the agent merges`.
  - [ADR-0003](0003-git-workflow.md) → Graduate: "owner merges the PR with squash" becomes "the agent merges the PR with squash after the review loop". The Release PR (production) is unchanged: the owner merges it. ADR-0003's status line says `Amended by ADR-0021: agents merge topic PRs`.

## Context

The owner, 2026-12-07 (in Ukrainian, translated): "Nobody will review PRs. As a rule: the agent does the task, then a separate thread (without the execution context) reviews it, then fixes, in iterations until it is ready to merge, and the agent merges it itself (if there are no questions for me)." The owner also said the processes had become too heavy for a pet project.

Until now every PR waited for the owner's merge (ADR-0012, M1), which made the owner the bottleneck for docs and process changes they do not read line by line. GitHub Free has no required checks, so the gate is procedure, not platform.

## Options considered

1. **M1, the owner merges every PR** (status quo). Rejected by the owner: a manual step nobody performs as a real review.
2. **M2 with an independent review loop** (chosen). The agent merges after a fresh-context review finds nothing blocking. $0.
3. **M3 merge bot / M4 GitHub Pro.** Not wanted now (ADR-0012 verdict); unchanged.

## Decision

For every topic PR (rule text in [`docs/standards/ai-agents.md`](../standards/ai-agents.md) → Review and merge):

1. The task agent opens the PR (`open-pr`).
2. A reviewer in a **separate context** without the task's history reviews it: a fresh thread, or the `reviewer` subagent started with only the PR number, the issue number and the base. It reads the diff, the issue and the standards itself.
3. The task agent fixes every blocker and should-fix, or answers it with evidence in the PR, and asks for a new fresh review. At most **3 review rounds**; if blockers remain after the third, the agent stops and asks the owner.
4. When the last review has no blocker or should-fix left and the checks are green (when the PR has checks), the agent merges: `gh pr merge <n> --squash` (the PR title becomes the commit).
5. The agent does **not** merge, and leaves the PR to the owner, when the PR has an open owner question, an `owner-decision` or `owner-action` item, a Proposed ADR awaiting a verdict, a new paid resource or a cost increase, or a `do-not-merge` label.
6. **Dependabot PRs** ([ADR-0020](0020-dependency-updates.md)) go through the same loop; with no issue, the reviewer checks them against ADR-0020 and green CI.
7. **Release PRs** (release-please, promotion to production) stay owner-merged as ADR-0003 says. Decided by agent (2026-12-07), owner to confirm: the owner's rule speaks of task PRs, and production is the one place a human gate is still cheap.

Unchanged: pushes to `main` stay blocked by `.githooks/` and `.claude/hooks/guard-bash.sh`; the release gate in `release.yml` (ADR-0008) still deploys only PR-merged, green commits.

## Consequences

- Easier: PRs no longer wait for the owner; the owner sees merged work and is asked only for real decisions.
- Harder: nothing human reads a change before it reaches `main` and staging. The guards are the fresh-context review, CI, the release gate, and the owner-merged Release PR before production.
- Revisit when a bad change gets past the review loop, a collaborator joins, or the owner wants the Release PR merged by agents too.
