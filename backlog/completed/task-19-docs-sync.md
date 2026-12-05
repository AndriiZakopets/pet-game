---
id: task-19
title: Sync living docs with accepted ADRs and make the docs-current rule concrete
status: Done
phase: A
labels: [docs, chore]
dependencies: []
created: 2026-12-05
---

## Goal

A consistency audit on 2026-12-05 found that ADR-0005 (256 Hz), ADR-0006 and ADR-0017 (room runtime, browser identity) never fully reached the standards, ROADMAP, open tasks and prototype READMEs, even though "documentation is always current" is a non-negotiable. Fix the drift and change the rule so it does not happen again.

## Context

- `docs/standards/engineering.md` → Documentation stays current
- `docs/adr/0005-netcode-model.md`, `docs/adr/0006-stack.md`, `docs/adr/0017-platform-room-runtime.md`
- `backlog/completed/task-1-netcode-architecture.md` → "When ADR-0005 is accepted, also update"

## Deliverables

- Living docs match the accepted ADRs.
- A concrete, checkable docs-current procedure in `engineering.md`, `AGENTS.md`, `backlog/README.md`, `docs/adr/README.md` and the ADR template.

## Acceptance criteria

- [x] No living document contradicts an accepted ADR (sweep below).
- [x] Partial changes between accepted ADRs are marked both ways (`Changes` / `Amended by`).
- [x] task-1's promised standards updates are done.
- [x] The rule says how to keep docs current (sweep, ADR markers, follow-ups copied into tasks, history vs living docs), and the task workflow requires recording the sweep.

## Notes

### Why the drift happened

The rule said "update every document that describes it" but gave no procedure. Each task updated the docs it knew about; nobody searched for the old values (128/64 Hz, session token, `Proposed`), ADR follow-ups stayed inside ADRs instead of reaching the tasks they named, and task-1's "when accepted, also update" list was left undone when the task closed.

### Rule changes

- `docs/standards/engineering.md` → Documentation stays current: propagation sweep with `git grep`, `Changes`/`Amended by` markers, follow-ups copied into named tasks, history vs living docs, sweep listed in the PR.
- `AGENTS.md` → Working a task, steps 5–6; `backlog/README.md` → Rules; `docs/adr/README.md`; `docs/adr/template.md` (`Changes` line, follow-ups copied into tasks).

### Fixes

- ADR-0006 status: `Amended by ADR-0017` (storage); ADR-0017: `Changes: ADR-0006 → Storage`. ADR-0005 owner's-verdict note no longer claims item 2 says 128/64.
- `engineering.md`: netcode summary, measured performance budgets (256/256, ≈ 6% of a core per player-pair, egress 1.7 GB/room-hour), logs use `playerId`/`build`, never the token.
- `live-compatibility.md`: rule 1 links ADR-0005/0017, rule 3 adds the handshake and the `simVersion` server-state fallback, rule 5 uses the browser identity, seat hold and spectators.
- `security-privacy.md`: `playerId` + `identityToken` instead of session ids.
- `ROADMAP.md`: identity and spectators in Phase C/E, the `gcp.sh` path, reserved ADR numbers 0007–0013, recommended order includes A0b/A0c and A1a–A1d, row A0c. `docs/adr/README.md`: reserved range.
- task-3: ADR statuses, 256/256 egress and the CPU-per-room concern, VM started at game start (not in the lobby), room-record store criterion, standard pool is not a realtime fallback.
- task-8 (WebKit deps on Linux CI), task-10 (room codes decided), task-12 (ADR-0017 packages, prototype cleanup), task-15 (per-peer upload at 256/256).
- Prototypes: `stack-spike` is deleted by task-12; `netcode` stays until task-15 is done or dropped (task-15 builds on it), then task-12 deletes or archives it. AGENTS.md now says prototypes are removed by the task their ADR names.
- AGENTS.md: ADR-0003 is Proposed; until task-7, topic branches with PRs into `main`, no `next`.

### Not changed

- task-4 (ADR-0017 still "Proposed" at line 41; Stryker incremental file from ADR-0006 not listed): task-4 is in progress on its own branch, so its worker fixes these.
- Accepted ADR bodies (e.g. ADR-0005 item 6 and ADR-0017 option 1 quoting ≈ $0.70/month without 256/256 egress), research reports and completed tasks are history.
- ADR-0014 status stays with task-18.

### Sweep

`git grep -n -I -E "session token|sessionId|session id|128 ?Hz|64 Hz|128/64|0\.70|ADR-00(05|06|17)[^|]{0,3}Proposed|ADR-0017 \(Proposed|realtime fallback|deploy/gcp\.sh|no database"`, excluding `node_modules`, `backlog/completed/` and `docs/research/`: the remaining hits are ADR-0005's comparison tables and revision log, the ADR-0005/0017 option texts above, prototype-local `deploy/gcp.sh` paths, bench results, the new outdated-value notes in task-3 and `engineering.md`, and task-4 line 41 (left to task-4).
