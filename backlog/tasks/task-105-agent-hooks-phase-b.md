---
id: task-105
title: Add the Phase B agent hooks and the tdd-core skill
status: To Do
phase: B
labels: [ai, tooling, phase-b]
dependencies: [task-11, task-100]
created: 2026-12-06
---

## Goal

Give agents fast feedback once the toolchain exists: format and lint each edited file, run affected checks before a turn ends, and a `tdd-core` skill with the real test, property and mutation commands. Part of the Phase B bootstrap (task-12 epic).

## Context

- ADR-0010 (Accepted 2026-12-06) section 4: Phase B hooks and `tdd-core`; `docs/standards/ai-agents.md` → Enforcement.
- `.claude/settings.json`, `.claude/hooks/` (the "Now" hooks from task-11).
- ADR-0014, ADR-0006 test stack; `engineering.md` → Testing.
- Claude Code hooks: https://code.claude.com/docs/en/hooks; best practices (a `Stop` hook is overridden after eight consecutive blocks): https://code.claude.com/docs/en/best-practices

## Deliverables

- `PostToolUse` hook on Edit and Write: `oxfmt` then `oxlint` on the edited file when it is a source file; silent on success, exit 2 with the findings on failure.
- `Stop` hook: affected `lint typecheck test` (Turborepo `--affected`), blocking the stop on failure. Measure its time and token cost on five real tasks first; ship it only if it stays under 60 seconds typical (owner decides otherwise).
- `.claude/skills/tdd-core/SKILL.md`: red, green, refactor on a core path; example-based plus fast-check property tests; the exact commands for one package, coverage and incremental mutation; how to read a surviving mutant.
- Terse test reporters (Vitest failures only) instead of an output-filtering hook (ADR-0010).
- Tests for each hook script, like `.claude/hooks/guard-bash.test.sh`.

## Acceptance criteria

- [ ] WHEN an agent writes a file with a lint error, THE `PostToolUse` hook SHALL return the finding to the agent (hook test).
- [ ] WHEN affected tests fail at the end of a turn, THE `Stop` hook SHALL block the stop with the failing test names (hook test), or Notes record why it was not shipped.
- [ ] `tdd-core` passes the skill lint (task-102) and names only commands that exist.
- [ ] `docs/standards/ai-agents.md` → Enforcement rows updated; docs sweep recorded.

## Notes

- ADR-0010 also lists a `PreToolUse` block on `tofu apply` and `gcloud` writes outside CI; that one belongs to task-9's identities (ADR-0012, Accepted 2026-12-06; its `deploy-*` impersonation deny rule is a task-11 follow-up) and is not in this task.

- Owner (2026-12-06, task-11 owner question 2, recommended option): ship the `Stop` hook here only if it stays under 60 s typical; measure first.
