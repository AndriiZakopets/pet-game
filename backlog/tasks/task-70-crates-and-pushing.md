---
id: task-70
title: Add crates that players push together and stand on
status: To Do
phase: D
labels: [game, engine, mechanics]
dependencies: [task-69, task-71]
created: 2026-12-06
---

## Goal

Crates fall, stack, carry riders and can be pushed. A heavy crate needs several players pushing on the same side at once to move, which makes co-op pushing a puzzle element.

## Context

- `docs/VISION.md` (players push objects together)
- `docs/games/skyline/design.md` (crate kinds and scaling by player count, task-62)
- task-69 (support graph and deterministic resolution order), task-71 (codec extension)

## Deliverables

- Crate bodies in the level format with a `pushersNeeded` value (a number or a rule over player count, per the design document)
- Push resolution: count players pushing in the same direction against a crate, including chains of players pushing players
- Crates in the support graph (players on crates, crates on crates)
- Codec fields; tests and golden replays

## Acceptance criteria

- [ ] WHEN fewer players than `pushersNeeded` push a crate THE SYSTEM SHALL keep it still; WHEN enough push in the same direction THE SYSTEM SHALL move it at the push speed (tests for 1, 2 and 3 pushers).
- [ ] WHEN a player stands on a moving crate THE SYSTEM SHALL carry them (test).
- [ ] A crate never overlaps a tile, a body or another crate (fast-check property extended from task-69).
- [ ] The egress test of task-71 still passes with crates in the scripted run.

## Notes

- Whether a crate may rest on a player follows the design document (task-62); record the decision here.
