---
id: task-108
title: Trial GitHub Spec Kit on the first Phase C feature, then decide keep or drop
status: To Do
phase: C
labels: [process, ai, owner-decision]
dependencies: [task-12]
created: 2026-12-06
---

## Goal

ADR-0010 was accepted (2026-12-06) with the owner's option "trial Spec Kit on the first Phase C feature, then decide whether to keep it". Run that one feature through GitHub Spec Kit's flow instead of the in-house `write-spec` lane F, measure what it costs and gives, and let the owner decide whether Spec Kit stays.

## Context

- `docs/adr/0010-ai-dev-framework.md` → section 1 (Spec Kit trial), Owner's verdict, Revisit.
- `docs/research/006-ai-dev-framework.md` → Option A (Spec Kit) and its risks: Python/uv toolchain, `.specify/` overlapping the backlog and ADRs, near-daily releases.
- `docs/standards/ai-agents.md` (lanes, skills), `.claude/skills/write-spec/SKILL.md` (the in-house spec step to compare against).
- The first Phase C feature: task-45 (game contract v1), first in C1 per `docs/ROADMAP.md`; if the owner starts another C1 feature first, that one is the trial.

## Deliverables

- Spec Kit pinned to one release and set up for that feature only (its generated files committed in the feature's PR or a preceding one); nothing in the backlog, ADRs or standards replaced.
- A short comparison in this task's Notes: tokens or session usage, wall-clock, number of review findings, owner's impression, extra files and toolchain, compared with the in-house lane F on a similar task.
- The owner's keep/drop decision recorded: keep → a new ADR amends ADR-0010 section 1 (and the skills and standards follow); drop → Spec Kit files removed and ADR-0010 stays as written.

## Acceptance criteria

- [ ] The first Phase C feature was specified and planned with Spec Kit (PR link in Notes), with the backlog task still the task of record.
- [ ] The comparison above is in Notes with numbers or an explicit "not measurable" per item.
- [ ] The owner's keep/drop decision is quoted in Notes and the follow-up (amending ADR or removal) is done or filed as a task.

## Notes

- Filed on 2026-12-06 by the PR that accepted ADR-0010 (owner's verdict in chat). Spec Kit is $0; its toolchain (Python + uv) runs locally only, no CI or paid resource.
- task-107 migrates this file to an issue with the other open tasks (P3 with the Phase C tasks).
