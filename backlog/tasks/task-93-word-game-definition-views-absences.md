---
id: task-93
title: Register the word game on the standard pool with per-seat views, absences and snapshots
status: To Do
phase: F
labels: [game, word-game, game-contract, live-compat, security]
dependencies: [task-92, task-45, task-55, task-60, task-61]
created: 2026-12-06
---

## Goal

Make the word game a real platform game: a `GameDefinition` on the standard pool with `sync-event`, per-seat `view`s that never leak the word to the guessing team, handlers for absent and returning players, safe points between turns, and a versioned snapshot with its migration chain. After this task a group can create, join, start and finish a game on preview with a debug UI.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Game contract, Reconnect (`seatVacated`, `seatTaken`), Safe points and migration
- `docs/adr/0007-runtime-and-deploys.md` → `games/<id>/{core,client,manifest,definition}`; `apps/room-server-standard` imports standard-pool definitions
- `docs/standards/live-compatibility.md` (rules 1, 5, 6)
- `packages/game-contract/README.md` (task-45 checklist and conformance kit)
- `docs/games/team-words/design.md` → absences and late joiners (task-85)

## Deliverables

- `manifest`: id, versions, `players { min: 4, max: 12, joinInProgress: 'seat', seatHoldMs: 60000 }` (owner may change in the design document), settings schema from task-91, `hosting.pool: 'standard'`, catalog keys; catalog entry `hidden` in production until task-99
- `definition`: `sync-event` functions, `view(state, seat)`, `isSafePoint` (team setup and between turns), `seatVacated` / `seatTaken` handlers, snapshot encode/decode/migrate
- Registration in `apps/web` and `apps/room-server-standard`
- A minimal debug client (buttons and text) behind a dev flag, replaced by task-95
- Contract and integration tests; e2e on preview with four browser contexts

## Acceptance criteria

- [ ] WHEN a turn is running THE SYSTEM SHALL send the current word only to the explainer and, if "watchers see the word" is on, to other teams and spectators; the guessing team's views SHALL never contain it (property test over all seats and states).
- [ ] WHEN the explainer disconnects mid-turn THE SYSTEM SHALL pause the turn clock for the seat hold; WHEN the hold runs out THE SYSTEM SHALL end the turn, keep marks made so far, and skip that player in rotation until they return (tests with a fake clock).
- [ ] WHEN a team has fewer than 2 seated players at a turn boundary THE SYSTEM SHALL skip its turn and show why; WHEN a player joins in progress THE SYSTEM SHALL put them on the smallest team at the next turn boundary (tests).
- [ ] WHEN a release drains the room THE SYSTEM SHALL migrate it only at a safe point and resume on the same turn number with the same scores and deck (integration test with the in-memory `RoomHandoff`).
- [ ] The package passes the conformance kit; the platform packages are unchanged except for the registries (diff recorded in Notes); the game never requests the realtime VM (`HostPool` fake asserts no start request).
