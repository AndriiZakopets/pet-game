---
id: task-27
title: Run a minimal docs and secrets CI on every pull request before Phase B
status: To Do
phase: A
labels: [ci, docs, security]
dependencies: [task-22, task-23]
created: 2026-12-06
---

## Goal

The repository is documents only, and doc drift is its most frequent defect (task-19 fixed a whole round of it). There is still no CI at all: ADR-0008 allows workflows now that it is accepted, but `ci.yml` waits for task-12. Add one small workflow that checks what exists today — links, task and ADR consistency, secrets — so the foundation docs stay correct until task-12 folds the same jobs into `ci.yml`.

## Context

- `docs/adr/0008-code-hosting-ci.md`: GitHub Actions only, Linux runners, light jobs on a 1-core runner, `cancel-in-progress`, require SHA-pinned actions with the first workflow, read-only default token, Actions allowance ≈ 2,000 2-core minutes.
- `docs/standards/engineering.md` → "Documentation stays current" (7: automated drift checks, defined in task-11).
- `backlog/README.md` (task file format), `docs/adr/README.md` (ADR index).
- task-22 (secret scanner and its CI spec), task-23 (allowed actions policy, SHA pinning setting).
- task-11 defines the full doc-drift rule set; task-12 writes `ci.yml`. This task is the first, smallest slice and must not pre-empt their choices beyond it.

## Deliverables

- `.github/workflows/docs.yml` on `pull_request` and `push` to `main`, with actions pinned by full SHA, `permissions: contents: read`, `concurrency` with `cancel-in-progress`, the smallest runner that works, and these jobs (one job with steps is fine):
  1. Relative Markdown links and anchors resolve (tool chosen and pinned; external URLs not checked on every PR to save minutes and avoid flakiness).
  2. Backlog consistency: every task file has the required front matter, ids are unique, `dependencies` point to existing tasks, every task linked from `docs/ROADMAP.md` exists at that path.
  3. ADR index consistency: every file in `docs/adr/` is in `docs/adr/README.md` with the same status line.
  4. Secret scan per task-22's spec.
- Any script the checks need lives in a tracked folder chosen with task-12's layout in mind (e.g. `scripts/checks/`), runs locally with one documented command, and has a test.
- `AGENTS.md` → Commands documents how to run the checks locally.

## Acceptance criteria

- [ ] WHEN a PR adds a broken relative link THE workflow SHALL fail and name the file and link (demonstrated on a throwaway branch, run URL in Notes).
- [ ] WHEN a task file's `dependencies` names a task that does not exist THE workflow SHALL fail (demonstrated, run URL in Notes).
- [ ] WHEN an ADR's status differs from its row in `docs/adr/README.md` THE workflow SHALL fail (demonstrated, run URL in Notes).
- [ ] The workflow passes on `main` after this task's PR merges (run URL in Notes).
- [ ] Measured minutes per run and the monthly estimate are in Notes and fit inside ADR-0008's budget.
- [ ] Every action is pinned by full commit SHA; the owner has turned on "require SHA-pinned actions" (owner action, recorded in Notes).
- [ ] Docs sweep recorded in Notes; task-11 and task-12 Notes name this workflow as the starting point (orchestrator or the worker of this task adds those lines when the files are free).

## Notes

- **Owner actions:** turn on "require SHA-pinned actions" and the allowed actions policy from task-23. No secrets needed; no paid resource ($0, Actions allowance only).
- Decided by agent (2026-12-06), owner to confirm: an early docs workflow is worth its minutes (estimate: under 1 minute per run on a 1-core runner, unverified) because doc drift is the main defect class before code exists.
- When the repository-readiness tasks are accepted, task-12 must be updated: its `dependencies` gain task-22, task-23, task-24, task-25 and task-27, and its line "Turn on 'require SHA-pinned actions' with the first workflow" changes, because this task adds the first workflow.
- Out of scope here (ADR-0008 places them in task-12): the release gate and the alarm on non-PR commits to `main`.
