---
id: task-76
title: Register the first game on the realtime pool through the game contract
status: To Do
phase: D
labels: [game, game-contract, realtime]
dependencies: [task-45, task-55, task-63, task-75]
created: 2026-12-06
---

## Goal

The first game is playable through the platform: a player creates its room from the catalog, friends join, the host starts, the room is handed off to the realtime VM, and the group plays the test levels with real netcode. The game is a package (`core`, `client`, `manifest`, `definition`) that passes the conformance kit and touches no platform code beyond registration.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Game contract, `sync-realtime`, Reconnect
- `docs/adr/0007-runtime-and-deploys.md` → `games/<id>/{core,client,manifest,definition}`, which app imports what
- `docs/research/013-platform-room-runtime.md` → section 6 (walkthrough of this game)
- `packages/game-contract/README.md` (task-45 checklist)

## Deliverables

- `manifest`: id, versions, `players { min: 2, max: 8, joinInProgress: 'spectate', seatHoldMs: 60000 }` (min, max and seat hold from research 013 → section 6; `joinInProgress: 'spectate'` decided by agent (2026-12-06), owner to confirm in the design document), settings (start level; assist toggles if the design document asks), `hosting.pool: 'realtime'`, catalog keys
- `definition`: `step`, `tickHz: 256`, codecs (task-71), snapshot encode/decode/migrate, `isSafePoint`, `seatVacated`/`seatTaken` handlers
- Seat-to-character mapping stable per `playerId` for the room's life
- Registration in `apps/web` and `apps/room-server-realtime`; catalog entry `hidden` in production until task-84
- e2e on preview: create, join, start, play a test level to the exit with two browser contexts

## Acceptance criteria

- [ ] WHEN the host starts a room of this game THE SYSTEM SHALL hand it off to the realtime pool and every player SHALL control their own character within the Starting timeout (e2e on preview).
- [ ] WHEN a player reconnects mid-level THE SYSTEM SHALL give them the same character and a keyframe, and the level continues for others (e2e).
- [ ] The package passes the conformance kit, and the platform packages are unchanged except for the registries (diff recorded in Notes).
- [ ] Measured egress on the live VM for a 4-player test room is recorded and extrapolated against the budget.

## Notes

- Record the platform diff check and the egress measurement here.
- Register only after task-63's rename, so no room record or URL carries the working id.
