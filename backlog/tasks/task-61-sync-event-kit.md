---
id: task-61
title: Build the sync-event kit and prove it with a hidden fixture game
status: To Do
phase: C
labels: [platform, sync-event, game-contract]
dependencies: [task-45, task-49]
created: 2026-12-06
---

## Goal

The platform must serve event-driven games without realtime infrastructure (VISION → Game categories). Build `sync-event` (ADR-0017: deferred from the walking skeleton) and a tiny hidden fixture game on the standard pool that exercises it end to end: lobby, start, turns with a timer, per-seat views, round end, migration at a safe point.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Sync kits (`sync-event`: `init`, `reduce`, `view`, `timers`, `isSafePoint`), Infrastructure (standard pool)
- `docs/adr/0007-runtime-and-deploys.md` → `apps/room-server-standard` imports `sync-event` and standard-pool definitions
- `docs/research/013-platform-room-runtime.md` → section 3 and section 7 (word-game walkthrough)

## Deliverables

- `packages/sync-event`: shell driver (validate with the game's Zod `messages`, rate-limit, reduce, send each seat its view with `seq`, wall-clock timers in the shell only)
- `games/fixture-turns/{core,client,manifest,definition}`: a two-to-four-player turn game with hidden information per seat and a turn timer, `hidden` in the catalog (decided by agent (2026-12-06), owner to confirm the name and that it stays test-only)
- Fixture passes the conformance kit; bots play it in CI; the release test of task-58 includes it

## Acceptance criteria

- [ ] WHEN a seat sends an action THE SYSTEM SHALL validate it with the game's schema, reduce it, and send every seat only its own `view` (test proves a seat never receives another seat's hidden data).
- [ ] WHEN a turn timer expires THE SYSTEM SHALL apply the game's timeout action from the shell clock; the core stays free of time (lint check plus test with a fake clock).
- [ ] The fixture game never touches the realtime VM (integration test with the `HostPool` fake asserts no start request).
- [ ] Adding the fixture changed no file in `room-core`, `room-protocol` or `packages/room-server` beyond registration (diff check recorded in Notes).

## Notes

- A real second game is planned for a later phase (Phase F, planned); the fixture can grow into one if the owner wants.
