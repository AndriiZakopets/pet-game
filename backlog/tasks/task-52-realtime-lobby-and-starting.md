---
id: task-52
title: Pre-start the realtime VM and show the Starting state with its timeout
status: To Do
phase: C
labels: [platform, rooms, realtime, infra]
dependencies: [task-49]
created: 2026-12-06
---

## Goal

Players of a realtime game never wait blind. Creating a lobby for a realtime game starts the VM in the background; when the host presses start, the room enters Starting, everyone sees "preparing the game server…", and the room is handed off to the realtime pool. If the VM is not ready within 90 s, the room returns to Lobby with a localized error and the host can retry. Harden and test the path the walking skeleton built.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Room runtime (Starting, `RoomHandoff`, start failed)
- `docs/adr/0007-runtime-and-deploys.md` → Realtime pool → Starting the VM (start on realtime lobby create, start timeout 90 s), `RoomHandoff` through the room record
- `docs/research/003-gcp-runtime-and-deploys.md` → Spike results (43–46 s VM start)

## Deliverables

- `room-core`: Starting with `host ready`, `start failed` (timeout, hand-off error) and a cancel by the host; the lobby is frozen while Starting
- Shell: VM start on realtime lobby create (idempotent), readiness wait only if the VM is not ready at start, hand-off, timeout from config
- Starting UI: progress text with elapsed time, announced through the live region, cancel for the host
- Fake `HostPool` adapter for tests (ready now / after N s / never); one staging run with a stopped VM recorded in Notes

## Acceptance criteria

- [ ] WHEN a lobby is created for a game with `hosting.pool: 'realtime'` THE SYSTEM SHALL request the VM start once, without delaying the lobby (integration test with the fake adapter).
- [ ] WHEN the host presses start and the VM is already ready THE SYSTEM SHALL move the room to the VM and into InGame with no wait beyond the hand-off (measured in staging; target under 1 s).
- [ ] WHEN the VM is not ready within 90 s THE SYSTEM SHALL return the room to Lobby with every member and setting intact and show a localized error with "try again" to the host.
- [ ] WHEN a client misses the `migrate` message (closed tab, slow network) THE SYSTEM SHALL let it resume on the VM through the room record (e2e with a delayed client).

## Notes

- A lobby-only VM start costs about $0.05 an hour until the 15-minute idle stop (ADR-0007); no extra budget item.
