---
name: run-task
description: Carry one task issue of the pet-game repository from start to merge on your own. Chains the stages (start, plan, spec, implement test-first, verify, docs sweep, PR, CI, fresh-context review rounds, merge) through the other skills, stops at the owner's checkpoints, and resumes an interrupted task from its stage comment. Runs the same whether the owner or an orchestrator starts it. Use when a chat says "work on" an issue number, "take the next task" or "continue" a task, or picks a task up after an interruption.
---

# Run a task end to end

Restates `docs/standards/ai-agents.md` → Task lifecycle and Review and merge (ADR-0025). When they disagree, the standard wins; fix this skill.

## Modes

| | Solo: the owner started you ("work on #N") | Orchestrated: an `orchestrate` brief started you |
|---|---|---|
| Stages you run | 0–10 | 0–8, then reply to the orchestrator and wait |
| Review rounds and merge | you (`review-change`) | the orchestrator; it sends you each round's findings, you fix, push, run stage 8 and reply with the new head SHA and, per finding, the commit or PR comment that addresses it |
| Owner checkpoints and questions | the owner talks to you; you report to the owner | the orchestrator relays both ways; your replies use the Report format, in English |

Everything else (plan, stage comments, PR body, the review record in it) is yours in both modes. The brief says which mode; no brief means solo.

## Stages

You run every stage of your mode yourself. Each stage ends on its **done when** line; leave it only when that holds. Between stages, look for owner messages: the chat, and new comments (`gh issue view N --comments`, `gh pr view <n> --comments`). An owner message wins over the next stage (see Owner checkpoints).

## 0. Resume or start

```sh
gh issue view N --comments                               # latest "Stage:" comment, plan, owner messages
gh pr list --state all --search "#N in:body" --json number,state,headRefName,title
git fetch origin && git branch -r --list "origin/*/N-*"
```

- A stage comment and a branch on `origin`: `git switch <branch>`, check it against the PR (head SHA, checks, review rounds in the body) and continue at the stage after the one the latest stage comment records (stage 4 when the branch has commits past a plan-only record). Trust GitHub's state over the comment when they differ.
- A stage comment but no branch on `origin` (the work was never pushed): assign yourself if needed, create the branch from `origin/main` (`work-task` step 2), re-read the plan comment and continue at stage 4 (lane F with no spec in the issue body yet: stage 3).
- None: stage 1.

**Done when:** you know the stage to run next.

## 1. Start

Follow `work-task`: read, assign, branch, lane, definition of done.

**Done when:** the issue is assigned, the topic branch exists, the lane is picked and each acceptance criterion has its planned evidence.

## 2. Plan

Write the plan to a temporary file outside the checkout and post it: `gh issue comment N --body-file <tmp>/plan.md`. Lane S fits in five lines.

```markdown
## Plan

Stage: plan — <goes ahead | waits for the owner: why>

- Lane: S | F | R
- Model role: default | light (`docs/standards/ai-agents.md` → Model and session 2; a `Model:` line in Notes wins)
- Approach: <how, in a few lines>
- PRs: <one, or the split: 1. <title> (Refs #N), 2. <title> (Closes #N); sequential or stacked and why>
- Criteria → evidence: <criterion → test name, command or file>
- Risks: <what could go wrong, and the fallback>
- Owner questions: <each with options and a recommendation; say whether the approach depends on it>; or none
```

Stop here and report (see Report) when the issue's Notes say `Checkpoint: plan`, the owner asked for it, or an owner question decides the approach. Otherwise go on at once.

Push the branch so another clone or tool can resume it: `git push -u origin HEAD`.

**Done when:** the plan comment is posted, the branch is on `origin`, and it goes ahead or the owner said "continue".

## 3. Spec (lane F)

Follow `write-spec`.

**Done when:** EARS criteria with a test level each are in the issue body, and the decisions and questions in its Notes.

## 4. Implement test-first

Lane R: follow `research-report` instead of stages 4 and 5.

For each criterion of this PR: write the test at the lowest level that can catch the failure (`docs/standards/engineering.md` → Testing), see it fail, make it pass, refactor (`tdd-core` once [#103](https://github.com/AndriiZakopets/pet-game/issues/103) adds it). Commit in small Conventional Commits and push after each one (`git push`), so the work survives an interruption.

**Done when:** every criterion this PR claims has a passing test or check, and `pnpm verify` passes (docs-only: `sh scripts/checks/all.sh`).

## 5. Verify

Run the change in a real environment where tests do not cover the behaviour (`ai-agents.md` → Verifying a change). Note the environment, steps and observations for the PR body.

**Done when:** the behaviour was seen working, or the change is docs only.

## 6. Docs sweep

Follow `docs-sweep`.

**Done when:** every old value is searched in the repository and open issues, the hits fixed, the searches written down for the PR body.

## 7. Open the PR

Follow `open-pr`. Then `gh issue comment N --body "Stage: PR #<n> opened (<k> of <m>)"`.

**Done when:** the PR exists and its `closingIssuesReferences` is right (`open-pr` → Create).

## 8. CI

```sh
gh pr checks <n> --watch --fail-fast
gh pr view <n> --json headRefOid --jq .headRefOid        # the head the checks ran on
```

Right after a push GitHub may report no checks yet; wait a minute and run it again. Still none after about five minutes: treat the PR as having no checks and say so in the PR body. A failing check: `gh run view <run-id> --log-failed`, fix, push, and run this stage again.

**Done when:** every check passed on the current head SHA. Orchestrated mode: reply to the orchestrator (PR URL, head SHA, CI state, decisions to confirm, owner questions) and wait for its next message.

## 9. Review rounds

Follow `review-change` steps 1–4: a fresh reviewer with the round inputs it lists (one round by default, a second only after a blocker), triage, fix, record the round, back to stage 8 after every push; for should-fix findings alone you read the fix diff yourself instead of a new round.

**Done when:** the last round says `VERDICT: ready` or `VERDICT: owner — …` on the current head, or round 2 left a blocker open (then stop for the owner).

## 10. Merge or stop

Follow `review-change` step 5 (merge checklist) or step 6 (leave it for the owner). After a merge:

```sh
gh issue view N --json state --jq .state                 # CLOSED after the PR that says Closes #N
gh issue comment N --body "Stage: merged — PR #<n> (<k> of <m>)"
pnpm worktrees:prune --apply                              # solo, task finished: review-change step 5; removes worktrees idle 24 h+, this task's in a later run
```

The owner answered a held PR (a verdict, an owner question, an `owner-action` done): apply it yourself in both modes (for an ADR verdict, `accept-adr`), record the answer in the issue's Notes, commit, push, then stage 8 and, in solo mode, stage 9 (orchestrated: reply to the orchestrator). That review starts a new loop under `review-change` step 4; the round numbers in the PR record go on counting.

More PRs in the plan: back to stage 4 on a new branch from `origin/main` (sequential), or rebase the stacked one (Several PRs). Waiting for the owner: comment `Stage: waiting for the owner — <why>`, then report.

**Done when:** the issue is closed by the last PR, or the PR waits for the owner with the reason in the PR body and a stage comment. Report either way.

## Owner checkpoints

The owner can speak in the chat or comment on the issue or the PR, at any stage.

| Owner says | You |
|---|---|
| `Checkpoint: plan` in Notes, "stop after the plan" | stop after stage 2, report, wait |
| "pause" | finish the current step, commit and push, `Stage: paused at <stage>`, report, stop |
| "continue", or answers your questions | apply the answers (record them in the issue's Notes), then stage 0 |
| `Checkpoint: merge` in Notes, "I'll review this one myself" | add `Checkpoint: merge` to the issue's Notes if it was said in chat, run stages 8–9, then leave the PR open for the owner |
| "stop" | `Stage: stopped at <stage>`, leave the branch and PR, report |

A new request from the owner in chat: extend this task's issue if it belongs there, otherwise create one at once (`ai-agents.md` → Task lifecycle 6).

A choice the decision policy marks costly to reverse may get one heavy-role consult first: a separate subagent or thread with only the question and the few files it needs (`ai-agents.md` → Model and session 2); name it in the PR body.

An owner question you find: if the approach depends on it, stop and ask; otherwise continue with your recommendation and list it under the PR's Owner questions, which makes the PR wait at stage 10.

## Report

At each checkpoint and at the end, in chat, short, in Ukrainian (the repository stays English):

1. The stage reached, with links to the issue, PR and head SHA.
2. What changed, in two to five lines.
3. Decisions taken by you, each to confirm.
4. Owner questions: options and your recommendation.
5. What you wait for, or "done".

## Several PRs

- Branch per PR: `<type>/<N>-<slug>` with a different slug each, for example `feat/139-realtime-cores`.
- Every PR runs stages 4–10. Body: `Refs #N` (part k of m) on the earlier ones, `Closes #N` only on the last; Merge order names the PR it depends on.
- Stacked: create the upper branch from the lower one and open its PR with `--base <lower-branch>`. After the lower PR merges (its branch is deleted on merge, so use its last head SHA, which your branch contains):

```sh
git fetch origin
old=$(gh pr view <lower-pr> --json headRefOid --jq .headRefOid)
git rebase --onto origin/main "$old"
git push --force-with-lease
gh pr edit <n> --base main
```

Then stage 8 again; the rebase was conflict-free only if git stopped for nothing, otherwise run a round 2.
