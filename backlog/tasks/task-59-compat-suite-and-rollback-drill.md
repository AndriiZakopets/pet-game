---
id: task-59
title: Add the N-1 compatibility suite and the staging rollback drill
status: To Do
phase: C
labels: [platform, live-compat, testing, release]
dependencies: [task-57]
created: 2026-12-06
---

## Goal

Make the live-compatibility verification automatic: every PR proves the previous client works with the new server and that version N reads N+1's snapshots and room records; a scheduled rollback drill on staging proves a failing canary is rolled back without bots noticing.

## Context

- `docs/standards/live-compatibility.md` → rules 2, 6, 8 and Verification
- `docs/runbooks/release-and-rollback.md` (canary, rollback scenarios B–F)
- `docs/adr/0007-runtime-and-deploys.md` → start hand-off snapshot follows N/N-1; rollback per service
- `docs/standards/engineering.md` → Testing (contract level, current and N-1)

## Deliverables

- Fixtures captured on every release: protocol messages, game snapshots, room records (stored with the release, or committed under `fixtures/compat/<build>/`)
- Contract tests: N-1 client codecs against the current server codecs, current decoders on N+1 fixtures from the previous PR's build
- A drill workflow (scheduled weekly and on demand) that releases a deliberately failing canary to staging while bots play and asserts automatic rollback
- Docs: runbook section "Rollback drill"

## Acceptance criteria

- [ ] WHEN a PR changes a protocol message or snapshot shape incompatibly with N-1 THE SYSTEM SHALL fail CI with the message name (fixture PR proves it).
- [ ] WHEN the drill releases a canary that fails health signals THE SYSTEM SHALL roll it back and the bots SHALL stay connected throughout (drill log linked in Notes).
- [ ] The drill's monthly cost is measured and stated (nonprod VM minutes, Cloud Run time).

## Notes

- If task-12's pipeline already contains an automatic rollback test, this task only adds the scheduled drill and the N-1 suite.
