# Backlog

Tasks live in `backlog/tasks/` as one Markdown file each; finished tasks move to `backlog/completed/`. The format resembles [Backlog.md](https://github.com/MrLesk/Backlog.md): the tool reads these files, but adopting it would need a scripted format migration (sections, acceptance-criteria markers, `created_date`, archive folder); see `docs/research/005-backlog-tooling.md` and ADR-0009 (Proposed).

## File name

`task-N-short-slug.md`, N sequential across the whole backlog. The next free N is one above the highest existing number in `tasks/` and `completed/`.

## Format

```markdown
---
id: task-N
title: Short imperative title
status: To Do            # To Do | In Progress | Done
phase: A                 # roadmap phase
labels: [research]
dependencies: [task-M]   # tasks that must be Done first
created: YYYY-MM-DD
---

## Goal
One paragraph: what and why.

## Context
Links to VISION, ADRs, standards, research the worker must read.

## Deliverables
Files that must exist when done.

## Acceptance criteria
- [ ] Checkable, specific condition (e.g. "WHEN … THE SYSTEM SHALL …" for behaviour)

## Notes
Starting hypotheses, gotchas, decisions made while working.
```

## Rules

- A task is small enough for one focused chat. Split anything bigger.
- Acceptance criteria are checkable by someone who did not do the work.
- Discoveries outside scope become new tasks, not scope creep.
- When done: check every criterion with evidence in Notes, run the docs sweep (`docs/standards/engineering.md` → Documentation stays current) and record it in Notes, set `status: Done`, move the file to `completed/`, and update the matching row in `docs/ROADMAP.md`.
- An accepted ADR's follow-ups are copied into the Notes of the open tasks they name.
