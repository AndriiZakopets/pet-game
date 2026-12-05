---
id: task-5
title: Choose backlog tooling
status: To Do
phase: A
labels: [research, process]
dependencies: []
created: 2026-12-05
---

## Goal

Decide how tasks are stored and managed in the repository so both the owner and AI agents work with them cheaply.

## Context

- `backlog/README.md` (current hand-made convention)
- `docs/adr/0003-git-workflow.md`

## Deliverables

- `docs/research/005-backlog-tooling.md`
- `docs/adr/0009-backlog-tooling.md` (Proposed)
- If a tool is adopted: existing tasks migrated, `backlog/README.md` updated.

## Acceptance criteria

- [ ] Compares Backlog.md (CLI, board, MCP), Task Master, plain Markdown convention, and GitHub Issues/Projects (as the out-of-repo baseline).
- [ ] Evaluates: token cost per agent interaction, board/overview for the owner, works offline, merges cleanly across branches, MCP support, maintenance status.
- [ ] Defines how a task links to its branch/PR and how status updates on merge.
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

Starting hypothesis: Backlog.md; fall back to the plain convention if it adds friction.
