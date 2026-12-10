# ADR-0025: One agent runs a task end to end, with owner checkpoints and an optional orchestrator

- **Status:** Accepted (2026-12-10)
- **Date:** 2026-12-09
- **Research:** none; the practice of #138–#151, recorded in [#152](https://github.com/AndriiZakopets/pet-game/issues/152) → Context.
- **Changes:**
  - [ADR-0010](0010-ai-dev-framework.md) → section 3 (feature lifecycle): a plan step posted on the issue, a verify step, CI before review, review after the PR in every lane; `run-task` chains the steps and `orchestrate` runs several tasks. Section 4: the `review-change` row and new `run-task` and `orchestrate` rows; the subagent table names model roles. Section 5 (model per step): three roles replace the per-step models: default (Opus, medium effort), light (Sonnet, medium effort) and heavy (Opus, high effort, rare, small context). ADR-0010's status line: `Amended by ADR-0025 (2026-12-10): plan step, the run-task and orchestrate skills, model roles`.
  - [ADR-0021](0021-agent-merges-after-review-loop.md) → decision items 2–5: CI before review, what later review rounds receive and the `VERDICT:` line (2), should-fix counts toward the round-3 stop (3), the merge checklist and orchestrated mode (4), the loop after an owner answer and `Checkpoint: merge` (5). ADR-0021's status line: `Amended by ADR-0025 (2026-12-10): what later review rounds receive, CI before review, merge checklist, the loop after an owner answer, orchestrated mode`.

## Context

The owner, 2026-12-09 (#152): one agent should take a task issue through the whole lifecycle by following the skills, and the owner should be able to step in at any stage without an orchestrator relaying messages. The same day the owner added an orchestrator mode for goals bigger than one task ("work on epic #N"), written down as a skill too, with the single-task skill unchanged inside it.

For #138–#151 an orchestrator chat did by hand what no document says: it launched every review in a fresh thread and gave rounds 2 and 3 the previous findings to verify, waited for CI before each review and before the merge, checked `closingIssuesReferences` before merging (PR #121 closed #28 by accident; a closing phrase inside backticks counted in #148), split #139 into three PRs with only the last closing it, resumed work after usage limits and restarts, and stopped for owner questions with a short summary in Ukrainian. ADR-0021 says the reviewer gets "only the PR number, the issue number and the base", which the later rounds did not follow.

## Options considered

1. **Keep the orchestrator.** Works, but the owner relays or watches two chats per task, and the practice lives in nobody's instructions. $0.
2. **One entry skill that chains the existing skills, with the rules in the standard** (chosen). The task agent runs every stage itself, records the stage on the issue and stops only at owner checkpoints. $0; one docs task.
3. **Option 2 plus an `orchestrate` skill for goals over several tasks** (chosen, the owner's addition). The orchestrator starts task agents on the same single-task skill, runs reviews and merges, and batches owner questions. On a host without separate agents it falls back to option 2, one task at a time.
4. **A scripted workflow or bot** (GitHub Actions or an agent SDK loop driving the stages). More moving parts, tool-specific, and a token or account to manage; out of proportion for a pet project.

Later review rounds:

- **A. Only the PR, issue and base in every round** (ADR-0021 as written). The reviewer cannot tell a fixed finding from a forgotten one without re-deriving it, and rounds drift to new nits.
- **B. Rounds 2 and later also get the previous round's findings verbatim, each with the commit or PR comment that addresses it** (chosen). The findings are the earlier reviewer's own words, not the author's reasoning, so the review stays independent; the reviewer verifies each and then reviews the whole diff again.

## Decision

Rule text: [`docs/standards/ai-agents.md`](../standards/ai-agents.md) → Task lifecycle and Review and merge. Procedures: the `run-task` and `orchestrate` skills.

1. One agent runs the stages: start, plan, spec (lane F), implement test-first, verify, docs sweep, PR, CI, review rounds, merge, or a stop for the owner.
2. The plan is an issue comment written before code. The agent goes ahead without waiting unless a checkpoint applies: the owner asked for it (`Checkpoint: plan` in the issue, or in chat), or the plan has an owner question the approach depends on.
3. The owner's checkpoints are plan approval, pause, continue, stop, and "the owner reviews or merges this one" (`Checkpoint: merge`). The default for every task is no checkpoint; the owner changes the default in the standard.
4. The current stage is recorded as `Stage:` comments on the issue and the review record in the PR body, so any chat or tool resumes from them.
5. A task split into several PRs: sequential by default, stacked only when waiting would block; each goes through the full loop; only the last says `Closes #N`.
6. Review rounds as option B; every reviewer ends with `VERDICT: ready`, `VERDICT: fix` or `VERDICT: owner — <reason>`. A review round is spent only on a head with green checks. Applying an owner's answer to a held PR (for example `accept-adr`) makes a new head, which starts a new loop of at most 3 rounds.
7. Two modes. Solo: the owner starts a task agent, which runs its own reviews and merges. Orchestrated: the owner starts `orchestrate` with a goal; it picks tasks (and, on every run, the open Dependabot PRs: #171, 2026-12-10), starts one task agent per task on `run-task` (in parallel only where they do not conflict), runs the review rounds and merges; task agents stop at green CI and fix the relayed findings. The orchestrator never changes a branch itself, and asks the owner only what checkpoints and the owner-wait cases reserve for the owner, in one Ukrainian batch summary.
8. Before merging: the closing references list exactly the issue this PR should close (or none), the head SHA is the one the last `ready` review saw (or differs only by a conflict-free rebase), checks are green on it, no owner-wait case applies; then `gh pr merge <n> --squash --match-head-commit <sha>`.
9. Model and effort by role (owner, 2026-12-09 and 2026-12-10, to save tokens): default (`opus`, `medium`), light (`sonnet`, `medium`) and heavy (`opus`, `high`; rare, one short self-contained question behind a costly-to-reverse choice, in a separate subagent or thread with only the files it needs, never a chat's or the orchestrator's model), mapped to kinds of work in `ai-agents.md` → Model and session 2 and applied in the subagent files, the per-call model option and the orchestrator's choice of model for task agents and reviewers. The owner overrides per task with a `Model:` line in Notes or in chat.
10. A new request from the owner in chat becomes an issue at once, or extends the open issue it belongs to, without asking first; real owner decisions still stop the agent (owner, 2026-12-10; `ai-agents.md` → Task lifecycle 6).
11. Reviews of PRs that touch agent instructions or rules (`AGENTS.md`, `docs/standards/`, `docs/adr/`, `.claude/`, `.githooks/`, `.github/`) use the default role; the light review is for other Markdown only (orchestrator's decision, 2026-12-10, delegated by the owner).

## Consequences

- Easier: "work on #N" is the whole prompt; the owner talks to one chat; an interrupted task resumes from the issue and the PR.
- Harder: the task agent must remember to record its stage; a missed stage comment costs a slower resume, not a wrong merge, because the merge checklist reads GitHub's state.
- Follow-ups: the skill lint and PR-body checks in #100 cover `run-task` like any skill; `tdd-core` (#103) plugs into the implement stage when it exists.
- Revisit when the dry run or the next three tasks show a stage the skill does not cover, or the owner wants a checkpoint by default.

## Owner's verdict

- **2026-12-10: accepted** (owner, on PR #153), with one addition: the ADRs must not contradict each other or carry outdated wording, so ADR-0010 and ADR-0021 are updated in place to state the current rules, each with a dated `Amended by ADR-0025 (2026-12-10)` note, and `docs/adr/README.md` now allows that for an amended ADR. Answers to the owner questions on PR #153:
  1. ADR-0025: accepted as written, plus the addition above.
  2. Dry run on a real small issue: after this PR merges, the owner starts it in a fresh thread on #101 (with `Checkpoint: plan`) and records the result on #152; this PR says `Refs #152`.
  3. Default checkpoint: none by default (the recommended option); `Checkpoint: plan` only on #101 for the dry run.
- **2026-12-10, additions** (owner, in chat, applied in the same PR): a third model role, heavy (decision item 9); and a new request from the owner in chat becomes an issue right away, or extends the open issue it belongs to, without asking first (decision item 10).

## Revision log

- 2026-12-09, first draft (#152); the same day the owner added the orchestrator mode and the model roles (decision items 7 and 9); review round 1 added the loop after an owner answer.
- 2026-12-10, accepted; ADR-0010 and ADR-0021 updated in place; `docs/adr/README.md` rule on amended ADRs changed (owner).
- 2026-12-10, review round 2: Changes line matches the edits made and the three roles; decision items 10 and 11.
- 2026-12-10, item 7: every `orchestrate` run also takes the open Dependabot PRs (owner, #171).
