---
id: task-49
title: Add the ready-check and host controls
status: To Do
phase: C
labels: [platform, web, rooms]
dependencies: [task-48]
created: 2026-12-06
---

## Goal

Players mark themselves ready; the host changes settings, kicks, transfers host and presses start. Start rule: start is allowed only when at least `players.min` players are seated and every seated player is ready. Host-successor rule, used whenever host passes on (host leaves, 30 s away): the connected seated player who has held a seat the longest becomes host; if no seated player is connected, host stays unassigned and goes to the first seated player to reconnect. The server checks host privileges on every action. A host who is away for 30 s passes the role on automatically.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Room runtime events (ready, settings, kick, host transfer, start), Reconnect ("The host passes on after 30 s away")
- `docs/standards/security-privacy.md` → Server authority rule 3

## Deliverables

- `room-core` events and rules: `ready`, `unready`, `setSettings` (resets everyone's ready), `kick` (with a reason-free rejoin block for that `playerId` in this room, decided by agent (2026-12-06), owner to confirm), `transferHost`, `start`, host away timer
- Lobby UI: ready toggle, start button with the reason it is disabled, host menu per member, settings form for the host
- Property tests: only the host can kick, transfer, change settings or start; the start rule and the host-successor rule (including the unassigned case) hold for random event sequences
- e2e: ready, settings change resets ready, kick, transfer, start

## Acceptance criteria

- [ ] WHEN a non-host sends `kick`, `transferHost`, `setSettings` or `start` THE SYSTEM SHALL reject it on the server and leave the room unchanged (property test over random event sequences).
- [ ] WHEN fewer than `players.min` players are seated, or any seated player is not ready, THE SYSTEM SHALL keep start disabled and say why ("waiting for 2 more players" or "waiting for 1 player to get ready", ICU plurals).
- [ ] WHEN the host changes a setting THE SYSTEM SHALL clear every ready mark and announce the change.
- [ ] WHEN the host has been disconnected for 30 s THE SYSTEM SHALL pass host by the host-successor rule (the connected seated player who has held a seat the longest becomes host).
- [ ] WHEN a kicked player tries to rejoin the same room THE SYSTEM SHALL refuse with a localized message.

## Notes

- Start for event-driven games goes straight to InGame; for realtime games through Starting (task-52).
