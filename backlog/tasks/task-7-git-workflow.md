---
id: task-7
title: Finalize the git workflow
status: To Do
phase: A
labels: [research, process]
dependencies: [task-4]
created: 2026-12-05
---

## Goal

Review and finalize the proposed git.git-inspired workflow so it supports releases, hotfixes and testing on a product with one live version.

## Context

- `docs/adr/0003-git-workflow.md` (Proposed)
- `docs/standards/live-compatibility.md`
- ADR from task-4 (hosting determines what automation is available)

## Deliverables

- `docs/research/007-git-workflow.md`
- ADR-0003 updated to its final form (owner accepts)
- `docs/git-workflow.md`: a short how-to (commands for start topic, cook, graduate, hotfix, rebuild `next`)

## Acceptance criteria

- [ ] Report checks the proposal against `gitworkflows(7)` and against trunk-based development, with the trade-offs for a solo developer working through AI agents.
- [ ] Walks through scenarios end to end: normal feature, two features cooking at once, feature abandoned while in `next`, hotfix during a cooking feature, revert of a released feature, protocol-breaking change.
- [ ] Defines branch protection, required checks, merge methods, versioning/tagging and changelog generation for the chosen host.
- [ ] Owner's verdict recorded in ADR-0003.

## Notes

- From task-4 (ADR-0008, Proposed): GitHub Free has no branch protection for private repositories. `main` is guarded by local hooks in `.githooks/` and, later, a CI-side release gate. If ADR-0003 keeps `next`, add it to the hooks; label-driven merges into `next` must then run in CI, not from a local clone.
- ADR-0008 (Proposed) follow-ups for task-7: choose merge methods (GitHub setting applied after ADR-0008 is accepted); protect `next` with the same hooks if ADR-0003 keeps it; versioning and tags.
