# ADR-0021: Agents merge their own PRs after an independent review loop

- **Status:** Accepted (2026-12-07, the owner's decision in chat). Amended by [ADR-0022](0022-agents-use-owner-gh-login.md) (Accepted 2026-12-07): no GitHub MCP server. Amended by [ADR-0025](0025-one-agent-runs-a-task-end-to-end.md) (2026-12-10): what later review rounds receive, CI before review, merge checklist, the loop after an owner answer, orchestrated mode. Amended 2026-12-11 (the owner's decision in chat, [#224](https://github.com/AndriiZakopets/pet-game/issues/224)): one review round by default, a second only after a blocker.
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
2. After the PR's checks are green, a reviewer in a **separate context** without the task's history reviews it: a fresh thread, or a new `reviewer` subagent call per round. Round 1 gets the PR number, the issue number, the base, the round number and the head SHA; round 2 and later also get the previous round's findings verbatim, each with the commit or PR comment that addresses it, to verify before reviewing the whole diff again. *(Amended 2026-12-11, #224: a round 2 happens only after a blocker in round 1.)* It reads the diff, the issue and the standards itself, and ends with `VERDICT: ready`, `VERDICT: fix` or `VERDICT: owner — <reason>`. *(Amended by ADR-0025, 2026-12-10: round inputs, verdict line, CI first.)*
3. The task agent fixes every blocker and should-fix, or answers it with evidence in the PR, and asks for a new fresh review. One review round by default; a second only if round 1 found a blocker, at most 2 rounds, and a blocker still open after round 2 stops the task for the owner. A should-fix is fixed and the merger reads the fix diff without a new round. *(Amended by ADR-0025, 2026-12-10: should-fix counts too, matching the standard. Amended 2026-12-11, the owner's decision in chat, [#224](https://github.com/AndriiZakopets/pet-game/issues/224): was at most 3 rounds, to cut the usage spent on reviews; rule text in `ai-agents.md` → Review and merge 4.)*
4. When the last review has no blocker or should-fix left, the agent runs the merge checklist: the closing references list exactly the issue this PR closes (or none), the head SHA is the one the last `ready` review saw (or differs only by a conflict-free rebase, or by fix commits for should-fix findings and nits that the merger has read; a blocker's fix needs round 2, amended 2026-12-11, #224), the checks are green on it, and no case of item 5 applies. Then it merges that head: `gh pr merge <n> --squash --match-head-commit <sha>` (the PR title becomes the commit). In orchestrated mode the orchestrator runs the reviews and the merge, and the task agent fixes. *(Amended by ADR-0025, 2026-12-10: merge checklist, orchestrated mode.)*
5. The agent does **not** merge, and leaves the PR to the owner, when the PR has an open owner question, an `owner-decision` or `owner-action` item, a Proposed ADR awaiting a verdict, a new paid resource or a cost increase, or a `do-not-merge` label. When the owner answers, the task agent applies the answer (for an ADR verdict, `accept-adr`) and the new head starts a new review loop under item 3; a task that says `Checkpoint: merge` also waits. *(Amended by ADR-0025, 2026-12-10.)*
6. **Dependabot PRs** ([ADR-0020](0020-dependency-updates.md)) go through the same loop; with no issue, the reviewer checks them against ADR-0020 and green CI.
7. **Release PRs** (release-please, promotion to production) stay owner-merged as ADR-0003 says. Decided by agent (2026-12-07), owner to confirm: the owner's rule speaks of task PRs, and production is the one place a human gate is still cheap.

Unchanged: pushes to `main` stay blocked by `.githooks/` and `.claude/hooks/guard-bash.sh`; the release gate in `release.yml` (ADR-0008) still deploys only PR-merged, green commits.

## Consequences

- Easier: PRs no longer wait for the owner; the owner sees merged work and is asked only for real decisions.
- Harder: nothing human reads a change before it reaches `main` and staging. The guards are the fresh-context review, CI, the release gate, and the owner-merged Release PR before production.
- Revisit when a bad change gets past the review loop, a collaborator joins, or the owner wants the Release PR merged by agents too.

## Revision log

- 2026-12-07, accepted (owner, in chat).
- 2026-12-10, amended by ADR-0025 (owner: accepted ADRs are updated in place to state the current rule): decision items 2, 3, 4 and 5.
- 2026-12-10, status line dates ADR-0022's amendment ([#155](https://github.com/AndriiZakopets/pet-game/issues/155)); no Decision change was needed, since ADR-0022 changed only this ADR's Changes line.
