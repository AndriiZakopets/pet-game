---
id: task-58
title: Keep lobbies and joiners working while a build drains
status: To Do
phase: C
labels: [platform, rooms, live-compat, release]
dependencies: [task-57]
created: 2026-12-06
---

## Goal

The walking skeleton proved a running realtime game survives a release. Extend that guarantee to everything else a release can catch: lobbies on a draining Cloud Run revision migrate at once (a lobby is a safe point), rooms in Starting finish their hand-off, event-driven rooms move at their next safe point, and joiners who arrive during a drain get `migrating` and resolve again.

## Context

- `docs/standards/live-compatibility.md` rules 1, 5, Verification
- `docs/adr/0007-runtime-and-deploys.md` → Releases, drain and lineages (manifest poll every 30 s, joiners get `migrating`)
- `docs/adr/0017-platform-room-runtime.md` → Safe points and migration (Intermission always counts)
- `docs/runbooks/release-and-rollback.md`

## Deliverables

- `room-core`: drain flag behaviour per state (Lobby migrates now; Starting completes, then the VM build rules apply; InGame waits for `isSafePoint`; Ended migrates now)
- Drain deadline and emergency drain as config
- Release test in CI: bots sit in a lobby, in Starting and in an event-driven fixture game (task-61, once available) while staging releases; all stay connected
- Runbook update if the steps change

## Acceptance criteria

- [ ] WHEN a release starts while a room is in Lobby THE SYSTEM SHALL migrate it to the new build within one manifest poll and keep every member, setting and ready mark.
- [ ] WHEN a player resolves a code whose room is mid-migration THE SYSTEM SHALL answer `migrating` and the client SHALL retry until it reaches the new host, without an error screen.
- [ ] WHEN a release happens during Starting THE SYSTEM SHALL complete the hand-off and the game SHALL begin (release test).
- [ ] The release test runs in `release.yml` against staging and fails the release if any bot disconnects for more than its resume time.

## Notes

- The release test of task-12 is the base; add scenarios rather than a second harness.
