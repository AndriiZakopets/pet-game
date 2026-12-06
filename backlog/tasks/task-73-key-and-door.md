---
id: task-73
title: Add the shared key and the locked door
status: To Do
phase: D
labels: [game, mechanics]
dependencies: [task-69, task-71]
created: 2026-12-06
---

## Goal

A level may have one key and a locked door. One player carries the key at a time; it is passed on or dropped as the design document says, and the door opens when the carrier reaches it. The key makes the group escort one player through the level.

## Context

- `docs/games/skyline/design.md` (key rules: pickup, passing, drop on fall-out, task-62)
- task-55 (`seatVacated`), task-71 (codec extension)

## Deliverables

- Level objects `key` and `door`; key states: on the ground, carried by seat N
- Pickup on touch, the passing rule, drop at the last safe position when the carrier falls out or their seat is vacated
- The door stays open once unlocked (decided by agent (2026-12-06), owner to confirm in the design document)
- Codec fields; tests; golden replays; cue events

## Acceptance criteria

- [ ] WHEN a player touches the key on the ground THE SYSTEM SHALL give it to them; WHEN two players touch it on the same tick THE SYSTEM SHALL give it to the lower seat (deterministic rule, test).
- [ ] WHEN the carrier falls out of the level or their seat is vacated THE SYSTEM SHALL drop the key at the last position where it rested safely (test).
- [ ] WHEN the carrier touches the locked door THE SYSTEM SHALL open it and consume the key.
- [ ] The carrier is visible to every player by a non-colour marker (requirement passed to task-77).

## Notes

- If the design document makes the key passable by throwing rather than touch, update this task before starting.
