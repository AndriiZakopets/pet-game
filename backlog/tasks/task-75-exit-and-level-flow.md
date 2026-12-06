---
id: task-75
title: Complete levels when everyone is at the exit, with respawn and the level sequence
status: To Do
phase: D
labels: [game, mechanics]
dependencies: [task-69, task-71]
created: 2026-12-06
---

## Goal

A level is complete when every seated player stands in the exit zone. Players who fall out respawn per the design document; the host can restart the level; completing a level moves the room to Intermission (a safe point) and then to the next level, and finishing the last level ends the game.

## Context

- `docs/games/skyline/design.md` (respawn, restart, level progression, task-62)
- `docs/adr/0017-platform-room-runtime.md` → Safe points and migration (Intermission always counts), Reconnect (spectators)
- task-60 (round results, next round, rematch)

## Deliverables

- Exit zone, respawn points and respawn in core; an "all seated players in the exit" check that ignores spectators (a vacated seat no longer blocks completion; a disconnected player inside the seat hold still does; decided by agent (2026-12-06), owner to confirm)
- Level sequence in the game state; `roundEnded(summary)` with level time and respawn counts; `gameEnded` after the last level
- `isSafePoint` true in Intermission and between levels
- Tests and golden replays of a full two-level run

## Acceptance criteria

- [ ] WHEN every seated player is inside the exit zone on the same tick THE SYSTEM SHALL complete the level and signal the end of the round.
- [ ] WHEN a player falls below the level bounds THE SYSTEM SHALL respawn that player per the design document without affecting others (test).
- [ ] WHEN a seat is vacated during a level THE SYSTEM SHALL remove that player's body and no longer require it at the exit (test with `seatVacated`).
- [ ] WHEN the host restarts the level THE SYSTEM SHALL reset the level state for everyone (test).

## Notes

- The exit rule for players inside the seat hold is an agent decision; revisit if play tests show groups waiting too long.
