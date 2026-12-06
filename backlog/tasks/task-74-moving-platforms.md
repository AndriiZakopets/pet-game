---
id: task-74
title: Add moving platforms that carry players and crates
status: To Do
phase: D
labels: [game, mechanics]
dependencies: [task-72]
created: 2026-12-06
---

## Goal

Platforms move along authored paths, always or while a linked plate or button is active, and carry everything standing on them, including whole towers of players and crates, without jitter or desync.

## Context

- `docs/games/skyline/design.md` (platform kinds, task-62)
- task-69 (support graph), task-72 (signals)
- `docs/adr/0005-netcode-model.md` (exact contacts on every screen)

## Deliverables

- Level object `platform` with a waypoint path, speed, mode (loop, ping-pong, on-signal), solid or one-way
- Carry rule through the support graph; platforms push bodies sideways but never into tiles (they stop instead)
- Codec fields; tests; golden replays including an 8-player tower riding a platform

## Acceptance criteria

- [ ] WHEN a tower of players and crates stands on a moving platform THE SYSTEM SHALL move every member by the platform's displacement each tick (test).
- [ ] WHEN a platform would crush a body against a tile THE SYSTEM SHALL stop the platform until the way is clear (test).
- [ ] WHEN a linked plate is released mid-path THE SYSTEM SHALL behave as the design document says (return or stop), covered by a test.
- [ ] The egress test still passes with moving platforms in the scripted run.

## Notes

- Platforms are the hardest determinism case (carry plus crush); add golden replays for every crush edge case found.
