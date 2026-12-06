---
id: task-48
title: Show the lobby with seats, members and live announcements
status: To Do
phase: C
labels: [platform, web, rooms, a11y]
dependencies: [task-47]
created: 2026-12-06
---

## Goal

The lobby is the same for every game: the room code and invite link, seats with nicknames and states (connected, away, ready), spectators, the host marker, the game's settings (read-only for non-hosts), and a "leave room" action. Changes are announced to screen readers.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Room runtime (Lobby state, members as players or spectators)
- `docs/research/013-platform-room-runtime.md` → section 2 (Lobby)
- `docs/standards/accessibility.md` (rule 6, live regions; rule 4, not by colour alone)

## Deliverables

- Lobby view model as a pure function of the room view sent on `control`
- Lobby page: seat list, spectator list, host badge, status icons with text, settings summary, leave button with confirm
- `leave` event handling end to end (seat freed, host passed on if the host leaves)
- Unit tests of the view model; e2e with three browser contexts, axe and keyboard

## Acceptance criteria

- [ ] WHEN a member joins, leaves, renames or changes state THE SYSTEM SHALL update every member's lobby within one second and announce the change politely.
- [ ] Every member state (connected, away, ready, host, spectator) is shown by icon plus text, never by colour alone.
- [ ] WHEN the host leaves THE SYSTEM SHALL pass host by the host-successor rule (task-49: the connected seated player who has held a seat the longest becomes host; if no seated player is connected, host stays unassigned and goes to the first seated player to reconnect) and announce it (property test in `room-core`, including the case with no connected seated player).
- [ ] WHEN the last member leaves THE SYSTEM SHALL close the room (closing timers in task-50).

## Notes

- The lobby on the realtime VM after a rematch (ADR-0017) uses the same page; only `location` differs.
