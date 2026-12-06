---
id: task-55
title: Turn absent players into spectators after the seat hold and give seats back
status: To Do
phase: C
labels: [platform, rooms, game-contract]
dependencies: [task-54]
created: 2026-12-06
---

## Goal

A player who is gone longer than the game's `seatHoldMs` stops blocking the others: they become a spectator, their seat is free, and the game gets `seatVacated`. When they return they get the old seat back if it is still free, otherwise any free seat the game allows, otherwise they watch. Nobody is removed from the room except by leaving, a kick or the room closing.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Reconnect (seat hold, spectators, `seatVacated`), Game contract (`players.joinInProgress`, `seatHoldMs`)
- `docs/standards/live-compatibility.md` rule 5
- `docs/standards/accessibility.md` → Games baseline rule 6 (stepping away does not break the round)

## Deliverables

- `room-core`: seat hold timer per member, transition to spectator, `seatVacated` and `seatTaken` signals to the game, seat return rules
- Contract: games declare how they handle `seatVacated` / `seatTaken` (pure functions in the sync kit)
- Lobby and HUD show "away (seat held 0:42)" and spectators; a spectator sees "take a seat" when one is free and the game allows it
- Property tests: no member is ever removed by a timeout; seat count never exceeds `players.max`

## Acceptance criteria

- [ ] WHEN a seated player stays disconnected past `seatHoldMs` THE SYSTEM SHALL make them a spectator, free the seat, and send the game `seatVacated` exactly once.
- [ ] WHEN that player returns and the old seat is free THE SYSTEM SHALL give it back with the same `playerId`-keyed game state; if it is taken, any free seat the game allows; else they stay a spectator.
- [ ] WHEN a spectator presses "take a seat" during a game whose `joinInProgress` is `'never'` THE SYSTEM SHALL refuse and explain they can play from the next round.
- [ ] The remaining hold time is shown as text and announced once when the seat is released.

## Notes

- Spectating as a feature (joining only to watch) is Phase E; this task only covers members who became spectators.
