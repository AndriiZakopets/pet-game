---
name: work-task
description: Start work on a task issue in the pet-game repository, the first stage of run-task. Finds the next task or reads the given issue and every linked document, assigns it (In Progress), creates the topic branch, picks a lane (small change, feature, research) and states what done means. Use from run-task stage 1, or alone when the owner asks only to start a task.
---

# Work a task

Condenses `docs/standards/ai-agents.md` → Task lifecycle and `backlog/README.md`. When they disagree, they win; fix this skill. This is stage 1 of `run-task`, which chains the rest.

## 1. Read

1. No number given: run the next-task command in `backlog/README.md` and take the first row. Old documents say `task-N`: map it to `#M` with `backlog/MIGRATED.md`.
2. `gh issue view N` (add `--comments` if it has any), its parent epic and its blockers (`gh issue view N --json parent,blockedBy`).
3. Every document it links in Context, and the ADRs those cite for the area you touch.
4. `docs/GLOSSARY.md` before naming anything.
5. The standards for the areas you touch (`docs/standards/README.md` lists them).
6. Check each blocker is closed. If one is open, say which and whether the work can still proceed (for example on a Proposed ADR); record that in the PR body.

## 2. Status and branch

```sh
gh issue edit N --add-assignee @me                # In Progress
git fetch origin
gh issue develop N --name <type>/<N>-<slug> --base main --checkout   # type: feat, fix, docs, chore, refactor, test, ci; links the branch to the issue (#168)
git config core.hooksPath .githooks              # once per clone
git config user.email <id>+<login>@users.noreply.github.com   # once per clone: the pre-commit hook refuses any other author email
```

`gh issue develop` creates the branch on GitHub from `main` and shows it in the issue's Development panel; the PR opened from it is linked to the issue the same way. The `commit-msg` hook adds `Refs: #N` to each commit on the branch, so every commit shows on the issue's timeline. Already on a topic branch (a worktree the host made, a resumed task): rename it to `<type>/<N>-<slug>` if needed, `git fetch origin && git rebase origin/main` (the linked branch starts at `origin/main`'s head, so the first push must fast-forward it), then run `gh issue develop N --name <that name> --base main` without `--checkout` and `git push -u origin HEAD`; if the branch is already on GitHub, it stays unlinked and the PR body links it.

Never work on `main`; the git hooks and `.claude/hooks/guard-bash.sh` block it anyway.

## 3. Pick a lane

| Lane | When | Stages after this one (`run-task`) |
|---|---|---|
| **S**: small change | fits one chat, criteria already in the issue | plan → implement test-first → verify → `docs-sweep` → `open-pr` → CI → `review-change` (review loop, merge) |
| **F**: feature | new behaviour, or criteria missing or vague | plan → `write-spec` (into the issue body) → implement test-first → verify → `docs-sweep` → `open-pr` → CI → `review-change` (review loop, merge) |
| **R**: research or decision | the issue asks for a report or ADR | plan → `research-report` → `docs-sweep` → `open-pr` → CI → `review-change` (review loop; the Proposed ADR waits for the owner, no merge); later `accept-adr` |

If the work does not fit one PR, split it into several in the plan (`run-task` → Several PRs); if it does not fit one task, split it into issues first (`backlog/README.md` → Conventions). Ideas outside the scope become new issues, not scope creep.

## 4. Define done

Write down, before starting, how each acceptance criterion will be shown: a file path, a test name, a command and its output. A task is done when every criterion is checked off in the issue body with that evidence in the PR body, the docs sweep is recorded in the PR body, and the PR, merged by you after the review loop (`review-change`), says `Closes #N` (with several PRs, the last one) (research whose ADR awaits the owner: `Refs #N`, the issue stays open).

## Decision policy

- Light and reversible (naming, layout, wording, one of two near-equal tools): decide, and record in the PR body as "decided by agent (YYYY-MM-DD), owner to confirm".
- Costly to reverse, or touching budget, security, production or the owner's accounts: write an owner question with options and a recommendation; do not decide. Propose a new security or process control only if it passes `docs/VISION.md` → Proportionate security and process ("would a solo hobby developer do this?"); drop, not ask, one that fails the test and protects none of the listed harms. Never create cloud resources, secrets or tokens, or change repository settings.

Model and effort: keep the chat's model; the role for each kind of work (default or light) and the owner's `Model:` override are in `docs/standards/ai-agents.md` → Model and session 2.
