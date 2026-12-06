---
name: work-task
description: Start work on a backlog task in the pet-game repository. Reads the task and every linked document, sets it In Progress, creates the topic branch, picks a lane (small change, feature, research) and states what done means. Use at the start of every chat that says "work on task-N".
---

# Work a task

Condenses `AGENTS.md` → "Working a task" and `backlog/README.md`. When they disagree, they win; fix this skill.

## 1. Read

1. `backlog/tasks/task-N-*.md` (or `backlog/completed/` if it is reopened).
2. Every document it links in Context, and the ADRs those cite for the area you touch.
3. `docs/GLOSSARY.md` before naming anything.
4. The standards for the areas you touch (`docs/standards/README.md` lists them).
5. Check each dependency task is Done. If one is not, say which and whether the work can still proceed (for example on a Proposed ADR); record that in Notes.

## 2. Branch

```sh
git fetch origin
git switch --no-track -c <type>/task-N-<slug> origin/main   # type: feat, fix, docs, chore, refactor, test, ci; no upstream until the first push
git config core.hooksPath .githooks              # once per clone
```

Never work on `main`; the git hooks and `.claude/hooks/guard-bash.sh` block it anyway.

## 3. Status

Set `status: In Progress` in the task file and update its row in `docs/ROADMAP.md`. Commit this with the first piece of work.

## 4. Pick a lane

| Lane | When | Steps after this one |
|---|---|---|
| **S**: small change | fits one chat, criteria already in the task | implement test-first → `review-change` (self-check) → `docs-sweep` → `open-pr` |
| **F**: feature | new behaviour, or criteria missing or vague | `write-spec` (first commit) → plan → implement test-first → `review-change` with the `reviewer` subagent → `docs-sweep` → `open-pr` |
| **R**: research or decision | the task asks for a report or ADR | `research-report` → `review-change` → `docs-sweep` → `open-pr`; later `accept-adr` |

If the work does not fit one chat, split it into tasks first (`backlog/README.md` → Rules). Ideas outside the scope become new tasks, not scope creep.

## 5. Define done

Write down, before starting, how each acceptance criterion will be shown: a file path, a test name, a command and its output. A task is Done only when every criterion is checked with that evidence in Notes, the docs sweep is recorded, and the status is `Done` (research tasks whose ADR awaits the owner stay `In Progress`).

## Decision policy

- Light and reversible (naming, layout, wording, one of two near-equal tools): decide, and record in Notes as "decided by agent (YYYY-MM-DD), owner to confirm".
- Costly to reverse, or touching budget, security, production or the owner's accounts: write an owner question with options and a recommendation; do not decide. Never create cloud resources, secrets or tokens, or change repository settings.

Model guidance (ADR-0010 section 5): keep the chat's model; Opus for specs, research and review, Sonnet for implementation from a clear spec.
