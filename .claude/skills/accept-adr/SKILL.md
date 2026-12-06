---
name: accept-adr
description: Record the owner's verdict on a Proposed ADR. Updates the ADR status and verdict, the ADR index, amended ADRs' status lines, the ROADMAP row, copies follow-ups into the tasks they name, runs the docs sweep and closes the task. Use only when the owner has given a verdict in chat or on the PR.
---

# Record an ADR verdict

Only the owner accepts or rejects an ADR (`docs/adr/README.md`). Act only on a verdict the owner gave; quote it.

## 1. The ADR

- Status line: `Accepted (YYYY-MM-DD)` or `Rejected (YYYY-MM-DD): <reason>`; with changes the owner asked for, apply them first and add a revision-log line.
- "Owner's verdict" section: the verdict, each owner question with the chosen option.
- If it has a `Changes` line: add `Amended by ADR-NNNN: <what>` to each older ADR's status line (or `Superseded by` when it replaces one).

## 2. Indexes and roadmap

- `docs/adr/README.md`: the row's status matches the status line exactly.
- `docs/ROADMAP.md`: the step's row, for example "Done — ADR-NNNN Accepted".

## 3. Follow-ups

Copy each follow-up into the Notes of the task it names, prefixed "From ADR-NNNN (Accepted YYYY-MM-DD):". Owner actions go into the task that needs them and into the PR body. "When accepted, also update …" lists in the task are done now.

## 4. Sweep

Run `docs-sweep` for every value the verdict changed: `Proposed` → `Accepted` for this ADR in open tasks and standards, chosen options, prices. Standards sections marked "rests on ADR-NNNN, Proposed" drop that note or change to match the verdict.

## 5. Close the task

Check each acceptance criterion with evidence, set `status: Done`, move the file to `backlog/completed/`, fix links to its old path (`git grep -n "tasks/task-N-"`), then `open-pr`.
