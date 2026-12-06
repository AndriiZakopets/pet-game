---
id: task-56
title: Recover a room from its last safe-point snapshot after a crash
status: To Do
phase: C
labels: [platform, rooms, live-compat]
dependencies: [task-54]
created: 2026-12-06
---

## Goal

If the process holding a room dies, players lose at most the current turn or level. A client that cannot resume calls `POST /api/rooms/{code}/recover`; the API restores the room from the record's safe-point snapshot on a live process in its pool, updates `location`, and clients resume there.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Persistence (crash recovery)
- `docs/adr/0007-runtime-and-deploys.md` → `RoomHandoff` (one claim path by `epoch`), Standard pool (second instances, `location.instance`)
- `docs/runbooks/release-and-rollback.md` → Rollback scenario B (a crashed room restores from its snapshot)

## Deliverables

- Recover endpoint using the same claim path as hand-offs, idempotent under concurrent callers
- Client: after resume fails for a configured time, call recover once, then resume at the returned `hostUrl`
- Integration test: kill the in-memory process mid-level; the room comes back at the last safe point with all members
- Staging drill (kill a container on the VM, kill a Cloud Run instance) recorded in Notes

## Acceptance criteria

- [ ] WHEN the room's process is gone and a member calls recover THE SYSTEM SHALL restore the room from its last snapshot on a live process and every member SHALL resume there.
- [ ] WHEN several members call recover at once THE SYSTEM SHALL restore the room exactly once (epoch claim; property test with interleavings).
- [ ] WHEN a room has no snapshot yet (crash in Lobby) THE SYSTEM SHALL restore the lobby from the record's members and settings.
- [ ] Recoveries are logged with `roomId`, `build` and the lost interval.

## Notes

- Release runbook: add the recover step to scenario B if the wording there no longer matches.
