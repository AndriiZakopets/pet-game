---
id: task-67
title: Define the runtime level format and solid-tile collision
status: To Do
phase: D
labels: [game, engine]
dependencies: [task-66]
created: 2026-12-06
---

## Goal

The game core loads a level (tile grid, spawn points, exit zone, object list) from a validated, versioned runtime format and resolves axis-aligned collisions of bodies against solid tiles exactly and deterministically.

## Context

- `docs/adr/0005-netcode-model.md` (fixed-point, 256 Hz)
- `docs/standards/engineering.md` → Testing (property test "players never overlap solid tiles")
- task-65 (authored format decision; its converter targets this runtime format)

## Deliverables

- Runtime level types and a Zod schema at the shell edge; a pure `compileLevel(data) → Level` that rejects invalid levels with reasons
- Tile kinds for launch: empty, solid, one-way platform (decided by agent (2026-12-06), owner to confirm in the design document)
- Body vs tile collision: sweep per axis, fixed-point, no tunnelling at maximum speed
- Two test levels as data; golden replays of a body falling and sliding along walls

## Acceptance criteria

- [ ] WHEN a level has no spawn, no exit, overlapping objects or an unknown tile kind THE SYSTEM SHALL refuse to compile it and name the problem.
- [ ] For random levels and random body motions, a body never overlaps a solid tile after any tick (fast-check property).
- [ ] A body at maximum fall speed never passes through a one-tile floor (property test).
- [ ] The level format carries a `formatVersion`; an older version is migrated by a pure function (test with a v0 fixture).

## Notes

- The authored format and converter are task-65 and task-82; this task owns only the runtime format the core compiles.
- One-way platforms are part of launch scope only if the design document (task-62) keeps them.
