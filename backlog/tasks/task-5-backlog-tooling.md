---
id: task-5
title: Choose backlog tooling
status: In Progress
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

- [x] Compares Backlog.md (CLI, board, MCP), Task Master, plain Markdown convention, and GitHub Issues/Projects (as the out-of-repo baseline).
- [x] Evaluates: token cost per agent interaction, board/overview for the owner, works offline, merges cleanly across branches, MCP support, maintenance status.
- [x] Defines how a task links to its branch/PR and how status updates on merge.
- [ ] Proposed ADR drafted; owner's verdict recorded. (ADR drafted; owner's verdict pending.)

## Notes

Starting hypothesis: Backlog.md; fall back to the plain convention if it adds friction.

### Work log (2026-12-06, research agent)

Evidence for the checked criteria:

- Criterion 1: `docs/research/005-backlog-tooling.md` → Options A–D and the comparison table.
- Criterion 2: same report → per-option "Fit" and the comparison table rows (token cost, owner board, offline, merges, MCP, maintenance). Token figures measured in a local spike: Backlog.md 1.57.4 on a scratch copy of `backlog/` (`task list --plain` 876 bytes; MCP `tools/list` 24 tools, 21.2 KB); current convention 1.1–4.5 KB per task, README 1.6 KB.
- Criterion 3: report → "Linking a task to its branch and PR, and status on merge"; ADR-0009 Decision sections 2–4.
- Criterion 4: `docs/adr/0009-backlog-tooling.md` drafted as Proposed; owner's verdict pending, so the criterion stays unchecked and the task stays In Progress.

No migration done (instructed). The migration is described as a follow-up task in ADR-0009 → Follow-ups; no task file was created for it, so no task number is taken while other agents add task-21 and up in parallel.

Decided by agent (2026-12-06), owner to confirm:

- Recommendation in ADR-0009: keep the plain convention; Backlog.md board only as an owner-chosen follow-up.
- Corrected the claim in `backlog/README.md` that adopting Backlog.md is "a rename at most" (the spike showed it is not); the format itself is unchanged.
- Left the "ADRs 0009–0013 are reserved" lines in `docs/ROADMAP.md` and `docs/adr/README.md` as they are: still true, and other parallel PRs edit the neighbouring rows.

Owner questions (also in the report and ADR): board via Backlog.md migration or not; Backlog.md MCP on or off; who hands out task numbers during parallel work; filename style if migrating.

Docs sweep:

- `git grep -n -i -e "backlog\.md" -e "rename at most" -e "backlog tooling" -e "0009" -e "task-5\b"`: fixed `backlog/README.md` line 3 (tool claim) and the ROADMAP A5 row; added the ADR index row. Other hits need no change: `task-12` dependency list, `task-9` criterion "backlog (if task-5 adopts a tool)" (ADR-0009 follow-up for task-9 says no tool is adopted by default; copy on acceptance), completed task-3 (history), reserved-range lines (see above).

From ADR-0012 (Accepted 2026-12-06, task-9): if the Backlog.md migration task (ADR-0009) runs, it decides between Backlog.md's CLI and its MCP server; ADR-0012 adds no backlog server.
