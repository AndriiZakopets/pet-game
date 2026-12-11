---
name: review-change
description: Review an open pull request in a fresh context, fix the findings, then merge it. Waits for green CI, hands the PR to a new reviewer with none of the task's history (one round by default; a second, which also gets the previous findings to verify, only when round 1 found a blocker), triages and fixes, reads the fix diff for should-fix findings itself, runs the merge checklist and merges with gh pr merge --squash unless the PR waits for the owner. Use after open-pr in every lane (run-task stages 9 and 10).
---

# Review and merge a change

Restates `docs/standards/ai-agents.md` → Review and merge (ADR-0021, ADR-0025). When they disagree, the standard wins; fix this skill.

Who runs it: the task agent in solo mode; in orchestrated mode the orchestrator runs steps 1, 2, 5 and 6 and the task agent runs step 3 on the findings it relays (`orchestrate` step 4).

## 1. Green CI first

`run-task` stage 8: `gh pr checks <n> --watch --fail-fast` passes on the head you will have reviewed. Note that head: `gh pr view <n> --json headRefOid --jq .headRefOid`.

## 2. Ask a fresh reviewer

A reviewer handed your conclusions tends to confirm them, so it gets only the inputs below: never your reasoning, a summary of the task, or what you think is fine.

- **Claude Code:** a new `reviewer` subagent call every round, never a continued one. Its file sets the default role; for a low-risk PR (docs-only as `ai-agents.md` → Model and session 2 defines it, or config that takes effect only when the owner applies it) pass the light model (`model: sonnet`) on the call. Security, live sessions and infrastructure that CI applies keep the default.
- **Other tools, or when the owner asks for a thread:** a fresh chat that reads `.claude/agents/reviewer.md` and follows it, on the role's model when the tool lets you pick one.

Round 1 prompt:

```text
Review PR #<n> for issue #<N> against base main. Round 1. Head <sha>.
```

Round 2 (only after a blocker in round 1):

```text
Review PR #<n> for issue #<N> against base main. Round <k>. Head <sha>.
Findings of round <k-1>, verbatim, each followed by what addresses it:
1. <finding as the reviewer wrote it> — fixed in <sha> | answered: <PR comment URL>
2. …
Verify each one, then review the whole diff again.
```

The reviewer's last line is `VERDICT: ready`, `VERDICT: fix` or `VERDICT: owner — <reason>`. No verdict line: ask a new reviewer again.

## 3. Triage and fix

For each finding:

- **Blocker or should-fix:** fix it, or answer it on the PR with evidence (`gh pr comment <n>`).
- **Nit:** fix it in the same push if it takes a minute; otherwise collect it with the other nits into one follow-up issue (`backlog/README.md` → Commands) and mention it in the PR body.
- **Out of scope:** create an issue (`backlog/README.md` → Commands) and mention it in the PR body.

Re-run the checks the reviewer cited, re-run `docs-sweep` for values the fix changed, push, and add the round to the PR body (`gh pr edit <n> --body-file`): "Review round N (date, head `<sha>`): VERDICT fix; X findings, Y fixed, Z answered with reason".

## 4. Second round or not

One round is the default (ADR-0021, owner's decision 2026-12-11, #224). After a push:

- **Round 1 found a blocker** (a bug the change adds that breaks a non-negotiable, security, live sessions or data loss): back to step 1, then a new reviewer with the round-2 prompt. This is the last round; a blocker still open after it goes under Owner questions in the PR, with the comment `Stage: waiting for the owner — review round 2 left a blocker open` on the issue, and a report to the owner.
- **Only should-fix findings and nits:** no new round. Wait for green checks on the new head (step 1), then read the fix yourself: `git diff <reviewed-sha>..<head>` must address each finding and change nothing else. A fix that is wrong, or too big to check at a glance, gets round 2.

## 5. Merge checklist

```sh
gh pr view <n> --json closingIssuesReferences,headRefOid,labels,isDraft,mergeStateStatus \
  --jq '{closes: [.closingIssuesReferences[].number], head: .headRefOid, labels: [.labels[].name], draft: .isDraft, state: .mergeStateStatus}'
gh pr checks <n>
gh pr view <n> --json title --jq .title | pnpm exec commitlint   # the title becomes the commit on main
```

Every line must hold:

- **Closes:** exactly `[N]` on the PR that finishes the task, `[]` on a `Refs #N` PR. Wrong: rewrite the body so `close`, `fix` or `resolve` (any form) is followed by `#M` only for the issue it should close, even inside backticks, then check again. `[N]` on a `Refs #N` PR whose body has no closing keyword means the branch was still linked when the PR opened (`open-pr` step 5); merge it anyway and reopen as below.
- **After a `Refs #N` merge:** `gh issue view N --json state --jq .state`. `CLOSED` means a branch link closed it: `gh issue reopen N --comment "Reopened: <PR> was partial work (Refs)."`.
- **Head:** the SHA the last review saw, or one that differs from it only by a conflict-free rebase onto `origin/main` or by fix commits for its should-fix findings and nits that you read (step 4); a fix for a blocker needs round 2. If `main` moved, rebase first (`git fetch origin && git rebase origin/main && git push --force-with-lease`; orchestrated: the task agent rebases), then step 1 again; a rebase with conflicts needs a round 2.
- **Checks:** all green on that head.
- **Title:** commitlint passes on it. `pr.yml` skips body-only edits (#202), so after a body-only edit `gh pr checks` shows `pr` as skipping, which can hide an earlier failed title check.
- **Not draft**, and no case from step 6.

Then merge that exact head:

```sh
gh pr merge <n> --squash --match-head-commit <sha>       # the PR title becomes the commit on main
```

A merge with `Closes #N` closes the issue. Record it: `run-task` stage 10.

Then, once the task is finished (orchestrated: after the task agent has recorded the merge and has no further PR), remove the worktrees that are no longer used (`ai-agents.md` → Task lifecycle 9). It sweeps every worktree of the repository on this machine and keeps any used within the idle window (24 hours), so this PR's worktrees go in a later run:

```sh
pnpm worktrees:prune            # dry run: each worktree with remove or keep and the reason
pnpm worktrees:prune --apply    # never --force; keeps recently used, dirty, unpushed, open-PR worktrees and ones with ignored files other than build output
```

## 6. Leave it for the owner

Do not merge, and say why in the PR body and in a `Stage:` comment on the issue, when the PR has an open owner question, an `owner-decision` or `owner-action` item, a Proposed ADR awaiting a verdict, a new paid resource or cost increase, the `do-not-merge` label, the task says `Checkpoint: merge`, or it is a Release PR. Then report to the owner (`run-task` → Report).

When the owner answers, the task agent applies the answer (for an ADR verdict, `accept-adr`), commits and pushes (`run-task` stage 10). The new head is not a rebase, so back to step 1: a new review loop under step 4, with the round numbers in the PR record going on.
