---
id: task-69
title: Implement player stacking: riders, towers and the no-lifting rule
status: To Do
phase: D
labels: [game, engine]
dependencies: [task-68]
created: 2026-12-06
---

## Goal

Players stand on each other and build towers that move as one, as the owner approved in the second live play: a rider moves with its carrier sideways and down, can walk and jump off, and nobody lifts anybody.

## Context

- `docs/research/001-netcode-architecture.md` → "Stacks and jump rules" (attached riders; no jump with someone on top; `FALL_BLOCK` 48 px; a rising player stops at a body above)
- `docs/adr/0005-netcode-model.md` (contacts must be exact on every screen; whole-world re-simulation)

## Deliverables

- Body-vs-body collision and a support graph in core, resolved in a deterministic order (by seat, then position)
- Rider attachment rules and the no-lifting rules
- Tests: a tower walking, a fall off a ledge sideways, no jump with a rider on top, no jump into a falling player, detaching; golden replays with 2, 4 and 8 players

## Acceptance criteria

- [ ] WHEN the bottom player of a tower walks THE SYSTEM SHALL move every rider with it by the same amount each tick (test with a 4-high tower).
- [ ] WHEN a player has someone standing on them THE SYSTEM SHALL ignore their jump (test).
- [ ] For random 8-player input sequences, no two bodies ever overlap and the result does not depend on the order seats are listed in the input (fast-check property).
- [ ] One 8-player tick stays within the server tick budget (benchmark ≤ 0.2 ms, recorded in Notes).

## Notes

- Record the 8-player tick benchmark result here.
- Resolution order must not depend on object insertion order or `playerId` string order beyond the seat index.
