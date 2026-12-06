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
- From ADR-0012 (Accepted 2026-12-06; carried from task-11, closed 2026-12-06): `permissions.deny` rules in `.claude/settings.json` for every GitHub MCP tool on ADR-0012's excluded list (`mcp__github__create_branch`, `mcp__github__create_or_update_file`, `mcp__github__push_files`, `mcp__github__delete_file`, `mcp__github__merge_pull_request`, `mcp__github__update_pull_request_branch`, `mcp__github__create_repository`, `mcp__github__delete_repository`, `mcp__github__fork_repository`) and for any `gcloud` command that impersonates a `deploy-*` service account (`--impersonate-service-account=deploy-*`, `auth/impersonate_service_account` config).
- From ADR-0012: a note in `docs/standards/ai-agents.md` (or `CONTRIBUTING.md` once task-26 adds it) telling collaborators how to turn off project MCP servers they do not use with `disabledMcpjsonServers` in their local settings.
- From ADR-0010 section 4 (its task-9 follow-up; task-9 is Done): a `PreToolUse` hook on Bash and PowerShell that blocks (exit 2) `tofu apply`/`destroy` and `gcloud` write commands outside CI, once task-12 has the project IDs and agent identities (ADR-0012: agents get only read-only `agent-reader` roles), with the hook's own test cases.

## Acceptance criteria

- [ ] WHEN an agent writes a file with a lint error, THE `PostToolUse` hook SHALL return the finding to the agent (hook test).
- [ ] WHEN affected tests fail at the end of a turn, THE `Stop` hook SHALL block the stop with the failing test names (hook test), or Notes record why it was not shipped.
- [ ] `tdd-core` passes the skill lint (task-102) and names only commands that exist.
- [ ] WHEN an agent calls a denied GitHub MCP tool (e.g. `mcp__github__merge_pull_request`) or runs `gcloud` impersonating `deploy-*`, THE session SHALL refuse it by a `permissions.deny` rule (settings checked in a test or a recorded manual run in Notes).
- [ ] WHEN an agent runs `tofu apply` or a `gcloud` write command outside CI, THE `PreToolUse` hook SHALL block it with exit 2 (hook test); read-only `gcloud` commands pass.
- [ ] The `disabledMcpjsonServers` note for collaborators exists (file path in Notes).
- [ ] `docs/standards/ai-agents.md` → Enforcement rows updated; docs sweep recorded.

## Notes

- ADR-0010's `PreToolUse` block on `tofu apply` and `gcloud` writes outside CI (its task-9 follow-up) and ADR-0012's deny rules and `disabledMcpjsonServers` note (its task-11 follow-ups) live here since task-9 and task-11 closed (moved by review r1 of PR #19, 2026-12-06). The `.mcp.json` literal-token check stays in task-102 item 9.

- Owner (2026-12-06, task-11 owner question 2, recommended option): ship the `Stop` hook here only if it stays under 60 s typical; measure first.
