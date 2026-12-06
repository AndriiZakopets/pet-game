---
id: task-11
title: Finalize AI rules and stack-specific standards
status: To Do
phase: A
labels: [ai, process]
dependencies: [task-2, task-6, task-8]
created: 2026-12-05
---

## Goal

Turn the principles in `AGENTS.md` and `docs/standards/` into concrete, stack-specific rules backed by automated checks, using current best practices from primary sources.

## Context

- `AGENTS.md`, `docs/standards/*`
- ADRs from task-2, task-6, task-8

## Deliverables

- Updated `AGENTS.md` (still short; commands section filled once Phase B exists)
- Updated standards files with concrete tools, lint rules, budgets (e.g. bundle KB)
- Skills/hooks defined by the task-6 ADR, created or specified as Phase B tasks

## Acceptance criteria

- [ ] Every rule is either enforced by a tool (lint, typecheck, test, CI check, hook) or explicitly marked as review-only.
- [ ] Sources listed for the best-practice claims (official framework docs, style guides).
- [ ] `AGENTS.md` stays lean: anything only some tasks need lives behind a pointer.
- [ ] Coverage thresholds and mutation-testing scope set; lint forbids I/O and framework imports in core packages (ADR-0014).
- [ ] Doc-drift checks defined: broken links, commands in docs that no longer exist, PR template with "docs touched" section.
- [ ] Owner has reviewed the result.

## Notes

- From ADR-0007 (Accepted 2026-12-06): lint rule: a game's `manifest` never imports its `core`; only `apps/room-server-realtime` imports `transport-webrtc`. Wire-size budget checks for `sync-realtime` (`engineering.md` → Netcode).
- From task-6 (ADR-0010, Proposed 2026-12-06): the skills, subagents, hooks and checks to create are listed in ADR-0010 section 4, split into "Now" (create here) and "Phase B" (specify as tasks under task-12). Recheck against the owner's verdict before closing.
- From ADR-0011 (Proposed 2026-12-06, task-8; final follow-ups are copied on acceptance): core-path globs for the coverage and mutation gates and the I/O lint rule; proposed starting thresholds (core: 100% lines, functions, statements, ≥ 95% branches; Stryker `break: 80`, `high: 90`, incremental on PRs, full `--force` weekly); jsx-a11y and formatjs rule lists; the pseudo-locale (`en-XA`, `xx-LS`) allowlist; the flaky-test rule (Playwright `retries: 1` in CI only); which checks run where (ADR-0011 → "Which checks run where").
