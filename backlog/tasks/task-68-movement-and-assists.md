---
id: task-68
title: Implement player movement, jumping and the jump assists
status: To Do
phase: D
labels: [game, engine]
dependencies: [task-67, task-62]
created: 2026-12-06
---

## Goal

A player runs, jumps and falls with tight, forgiving controls at 256 Hz: acceleration and friction, variable jump height, gravity with a terminal speed, and the assists the owner approved in the prototype (corner correction, jump buffer, coyote time), all as state in the pure core.

## Context

- `docs/research/001-netcode-architecture.md` → "Stacks and jump rules" → Assists (6 px corner correction and step-up, 100 ms jump buffer, 80 ms coyote time; timers are state and in the snapshot)
- `docs/adr/0005-netcode-model.md` (constants per second; tick rate is part of `simVersion`)
- `docs/games/skyline/design.md` (task-62; camera: the owner's decision in task-62 → Notes)

## Deliverables

- Input actions in core: `left`, `right`, `jump` (pressed/held), `interact` as a per-tick bit set
- Movement step with constants defined per second and converted once to per-tick fixed-point values
- Assists with their timers in state
- The shared camera in the core (owner, 2026-12-06): camera state stepped each tick by the model in the design document, part of the authoritative state and the snapshot; the movement step keeps every player inside the camera's bounds
- Tests per rule (each assist, variable jump, terminal speed); golden replays

## Acceptance criteria

- [ ] WHEN jump is pressed up to 100 ms before landing THE SYSTEM SHALL jump on landing; WHEN jump is pressed up to 80 ms after walking off an edge THE SYSTEM SHALL still jump (tests at 256 Hz).
- [ ] WHEN a rising head clips a ledge corner by up to 6 px THE SYSTEM SHALL slide the body around it (test).
- [ ] WHEN jump is released early THE SYSTEM SHALL cut the jump height (test of two heights).
- [ ] WHEN a player moves against the edge of the camera THE SYSTEM SHALL keep the player inside the camera's bounds, and the camera state SHALL be identical in server and client replays of the same inputs (property test, golden replay).
- [ ] All constants live in one table with per-second units; a test runs the movement at 128 and 256 Hz and finds the jump apex within 1 px, so a tick-rate change needs only a `simVersion` bump and re-tuning.

## Notes

- Constants start from the prototype's values (research 001) and are re-tuned by play; record the final values and the owner's feel verdict here.
