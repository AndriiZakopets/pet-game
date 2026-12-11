---
name: orchestrate
description: Drive several pet-game tasks toward a goal the owner gives, such as working on an epic or "do the next tasks of milestone B". Picks the tasks (and, on every run, the open Dependabot PRs), starts one task agent per task on run-task (in parallel where they do not conflict), runs the fresh-context review rounds, merges or stops per the rules, and asks the owner only what the owner must decide, in a short Ukrainian batch summary. Never writes the code itself. Use when the owner names a goal bigger than one task or asks you to orchestrate.
---

# Orchestrate a batch of tasks

Restates `docs/standards/ai-agents.md` → Task lifecycle 8 (orchestrated mode) and Review and merge (ADR-0025). When they disagree, the standard wins; fix this skill. The owner starting this skill is the opt-in to parallel agents (`ai-agents.md` → Model and session 4).

You plan, brief, review, merge and report. A new request from the owner in chat becomes an issue at once, without asking first (`ai-agents.md` → Task lifecycle 6). Every change to a branch, an issue's plan or a PR body is made by the task agent that owns it.

## What you need from the host

| Need | Best | With less |
|---|---|---|
| One task agent per task, each in its own checkout | a subagent or delegated thread with its own git worktree (Claude Code `Agent` with worktree isolation, a host's delegate or thread tool) | no separate agents: run the tasks one by one in this chat with `run-task` in solo mode; keep step 6 (one batch summary and batched owner questions) and step 8 |
| A fresh context per review round | a new `reviewer` subagent call, or a new thread that reads `.claude/agents/reviewer.md` | ask the task agent to run its own `review-change` rounds (solo mode for that task) |
| Waiting without busy loops | the host's notification when an agent or a background command finishes; `gh pr checks <n> --watch --fail-fast` as a background command | `gh pr checks <n> --watch --fail-fast` in the foreground, one PR at a time |

Say at the start which row applies, in the first report to the owner.

## 1. Pick the batch

```sh
gh issue view <epic> --json subIssues --jq '.subIssues.nodes[] | select(.state == "OPEN") | "#\(.number) \(.title)"'
gh issue list --milestone <M> --search "is:open -is:blocked no:assignee -type:Epic" --json number,title,labels
```

Or the next-task command in `backlog/README.md`. Keep open, unblocked, unassigned tasks; read each issue. Run two tasks in parallel only when they touch different packages and different living docs; tasks that both edit `AGENTS.md`, `docs/ROADMAP.md` or one package run one after the other, or with "keep your edits there minimal" in both briefs. Two or three parallel agents unless the owner said otherwise.

**Every run also takes the open Dependabot PRs** (ADR-0020), whatever the goal, so the owner never has to watch for them:

```sh
gh pr list --author app/dependabot --state open --limit 100 --json number,title,headRefOid,mergeStateStatus
```

There is no issue, no task agent and no `run-task`. Check `gh pr checks <n>` first:

- `mergeStateStatus` `BEHIND` or `DIRTY`, or a check red only because `main` moved since: comment `@dependabot rebase` and wait for the new head.
- Pending: wait for the checks (`gh pr checks <n> --watch --fail-fast` as a background command), then read this list again. A pending head never goes to a reviewer.
- Green: step 4.
- Red for a real reason (a major that breaks the code): no review round; the step 4 Dependabot item below.

Report the batch to the owner in two lines and go ahead; the owner can stop or change it at any time.

**Done when:** every task in the goal and every open Dependabot PR is in the batch, queued after a named task, or left out with the reason.

## 2. Brief each task agent

The task agent reads `AGENTS.md` and the skills itself. The brief carries only what it cannot know:

```text
Work on task issue #N in github.com/AndriiZakopets/pet-game. Follow AGENTS.md and the run-task skill in orchestrated mode:
run stages 0–8, then stop and reply with the PR URL, head SHA, CI state, decisions to confirm and owner questions.
I run the review rounds and the merge: do not merge and do not start reviewers.
Running in parallel: #M (touches <paths>); keep your edits to <shared files> minimal so rebases stay easy.
<The owner's answers or scope changes from this chat that are not in the issue yet.>
<"Stop after the plan and reply with it." when the owner asked for a plan checkpoint.>
```

Start each task agent on its role's model and effort (`ai-agents.md` → Model and session 2) when the host lets you pick them: light for a docs-only or chore task as that section defines it, default otherwise, or what the issue's `Model:` line says. A host without the option runs it on the session model.

**Done when:** every task in the batch has a running agent, or a reason it waits.

## 3. When a task agent replies

Wait for the host's notification; do not poll the agent. Then check the PR yourself:

```sh
gh pr checks <n>
gh pr view <n> --json closingIssuesReferences,headRefOid --jq '{closes: [.closingIssuesReferences[].number], head: .headRefOid}'
```

Red checks, a wrong `closes`, or a head that differs from the one reported: send that back to the task agent and wait again. Owner questions the approach depends on: collect them for the owner (step 6) and tell the agent to wait.

## 4. Review rounds

Run `review-change` steps 1–2 yourself: a reviewer with the round-1 prompt (a round 2 only after a blocker, `review-change` step 4), on the light model for a low-risk PR as `ai-agents.md` → Model and session 2 defines it (`gh pr diff <n> --name-only`) and the default otherwise, and read its `VERDICT:` line. Then:

- `VERDICT: fix`: relay the findings to the task agent:

  ```text
  Review round <k> of PR #<n>, head <sha>: VERDICT fix. Findings, verbatim:
  <findings>
  Fix every blocker and should-fix or answer it on the PR with evidence; fix quick nits, list the rest in one follow-up issue; record the round in the PR body;
  push, wait for green checks, and reply with the new head SHA and, per finding, the commit or PR comment that addresses it.
  ```

  Its reply is what the round-2 prompt lists after each finding, when there is a round 2.
- **Blocker in round 1:** a round 2 on the fixed head, the last one. **Should-fix only:** no new round; once the checks are green on the new head, read `git diff <reviewed-sha>..<head>` yourself and merge when it addresses each finding.
- After round 2 with a blocker open: owner question (step 6).
- **Dependabot PR:** the reviewer gets "task issue: none, check it against ADR-0020 and green CI". On `VERDICT: fix`, or red CI from step 1, either create an issue for the fix and start a task agent on it (step 2); it takes the update in its own `run-task` PR and, after that PR merges, closes the Dependabot PR with a comment naming it; or, when the update is not worth taking now, close the PR with `@dependabot ignore this major version` (or `minor`) and say why in the summary (ADR-0020 → Decision 6).
- `ready` or `owner — …`: step 5.

## 5. Merge or hold

Run `review-change` step 5 (merge checklist, `gh pr merge <n> --squash --match-head-commit <sha>`) or step 6 (hold for the owner). Ask the task agent to record it with a `Stage:` comment, and to continue with the next PR when the plan splits the task. Once it replies that the task is finished (no further PR), run `pnpm worktrees:prune --apply` from your own worktree (`ai-agents.md` → Task lifecycle 9): it removes the worktrees of tasks and reviews idle for the idle window (24 hours), so this task's go in a later run. While the task continues with another PR, do not run it for that task. When `main` moves under other open PRs, tell their agents to rebase; a rebase with conflicts costs a round 2.

A Dependabot PR has no task agent: merge it yourself as above, with no `Stage:` comment and no reply to wait for, and give it its line in the batch summary. Its review worktrees go with the prune at the end of the batch.

## 6. The owner

Ask the owner only for: owner questions, `owner-decision` and `owner-action` items, new paid resources or cost increases, verdicts on Proposed ADRs, a blocker left open after round 2, Release PRs. Decide alone, and list in the summary: which tasks and in what order, parallelism, triage of nits, out-of-scope findings turned into issues, when to merge, restarting a stuck agent.

Batch summary, in chat, short, in Ukrainian (the repository stays English), when the batch ends or every running task waits for the owner:

1. One line per task: issue, PR, state (merged, waiting for the owner and why, in progress). Dependabot PRs get one line each too.
2. Decisions taken without the owner, each to confirm, and each use of the heavy role (`ai-agents.md` → Model and session 2): the question and who asked it.
3. Owner questions, numbered, each with options and a recommendation.

Relay each answer to the task agent that needs it: it records the answer in the issue's Notes, applies it (for an ADR verdict, `accept-adr`), pushes and replies; then step 3, and step 4 starts a new review loop under `review-change` step 4.

## 7. Resume

- A task agent stopped (usage limit, host restart): continue the same agent if the host can; otherwise start a new one with the step 2 brief plus "resume: run-task stage 0".
- This chat stopped: rebuild the state from GitHub: the goal's assigned open issues (milestone: `gh issue list --assignee @me --milestone <M>`; epic: the step 1 `subIssues` query, keeping the assigned ones), their `Stage:` comments, open PRs and the review rounds in their bodies. Then continue at step 3 for each.

## 8. Finish

**Done when:** every task of the goal and every Dependabot PR found in step 1 is merged, or closed with the reason (`@dependabot ignore`, or by the `run-task` PR that took the update), or waits for the owner with the reason in its PR, and the final batch summary is sent.
