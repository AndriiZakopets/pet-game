---
id: task-65
title: Decide how levels are authored (hand-written data, an existing map editor, or our own)
status: To Do
phase: D
labels: [game, research, owner-decision, tooling]
dependencies: [task-62]
created: 2026-12-06
---

## Goal

Levels must be quick to make and change, reviewable in pull requests, and validated before they reach players. Decide whether levels are hand-written data files, made in an existing free map editor and converted, or made in our own in-browser editor, and fix the authored file format that the converter turns into the game's runtime level format (task-67).

## Context

- `docs/games/skyline/design.md` (mechanics and level count, task-62)
- `docs/standards/engineering.md` (functional core; deterministic simulation)
- `docs/VISION.md` → Non-goals (no user-generated content)

## Deliverables

- `docs/research/065-level-authoring.md` (numbered after this task): options compared on authoring speed, diffability, validation, linked objects (buttons to doors, platform paths), cost, agent-friendliness
- A Proposed ADR-0019 (reserved for this task) with the authored format and the conversion step
- A one-level example in the chosen format, converted and loaded by a throwaway script in `prototypes/` with a README

## Acceptance criteria

- [ ] The report shows the same small level (spawn, crate, button, door, exit) authored with each realistic option, with the time it took.
- [ ] The chosen format expresses links between objects (button → door, button → platform) and moving-platform paths.
- [ ] The ADR is `Proposed`; the owner's decision is recorded.

## Notes

Recommendation (decided by agent (2026-12-06), owner to confirm): author in the free Tiled map editor (TMJ JSON, diffable), convert with a pure, tested converter to the game's runtime level format, and do not build an in-game editor for launch.
