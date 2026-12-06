---
id: task-60
title: Show round results and support rematch and back-to-lobby
status: To Do
phase: C
labels: [platform, rooms, game-contract]
dependencies: [task-49]
created: 2026-12-06
---

## Goal

Every game can end a round or a game in the same platform-wide way: the room enters Intermission or Ended, the platform shows a results screen the game fills with its own summary, and the host can start the next round, rematch or return everyone to the lobby. A realtime room stays on the VM for its rematch.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Room runtime (InGame ⇄ Intermission → Ended, rematch), "The room stays on the VM until it closes, rematches included"
- `docs/research/013-platform-room-runtime.md` → section 2 lifecycle diagram
- `docs/standards/accessibility.md` (live regions, keyboard)

## Deliverables

- Contract: game signals `roundEnded(summary)` and `gameEnded(summary)`; summary is game data rendered by the game's lazy client module in a platform-owned frame
- `room-core`: Intermission and Ended transitions, `nextRound`, `rematch`, `backToLobby` (host only)
- Results screen frame (HTML) with announcement; host actions; non-hosts see "waiting for the host"
- Tests: property tests of transitions; e2e with the walking-skeleton game ending a round by a debug signal

## Acceptance criteria

- [ ] WHEN the game signals the end of a round THE SYSTEM SHALL enter Intermission, show the results to every member and announce them.
- [ ] WHEN the host chooses rematch in a realtime room THE SYSTEM SHALL start a new game on the same VM without a new hand-off.
- [ ] WHEN the host chooses "back to lobby" THE SYSTEM SHALL keep members, seats and settings and clear ready marks.
- [ ] Intermission counts as a safe point for every game (test).

## Notes

- The results summary is game data; the frame, host actions and announcements are platform code and stay game-agnostic.
- Rematch on the realtime pool must not trigger a new VM start or hand-off.
