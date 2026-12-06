---
id: task-82
title: Build the launch levels with a solution replay for each
status: To Do
phase: D
labels: [game, content, levels, testing]
dependencies: [task-65, task-73, task-74, task-75]
created: 2026-12-06
---

## Goal

Author the launch level set from the design document, in the authoring format the owner chose, each introducing or combining mechanics in order. Every level ships with recorded solution replays for its minimum and maximum player counts, so CI proves each level stays solvable after any engine change.

## Context

- `docs/games/skyline/design.md` (level count, progression, scaling, task-62)
- task-65 (authoring tool and converter), task-66 (replay harness)
- AGENTS.md → Conventions (original levels)

## Deliverables

- The level converter from task-65's decision as a pure, tested module, and a `pnpm` script that converts and validates all levels
- The launch levels in `games/<id>/levels/` with titles as message keys in uk and en
- Solution replays per level for `minPlayers` and `maxPlayers` under `games/<id>/core/replays/solutions/`; CI asserts each reaches level complete
- A short play note per level from the owner

## Acceptance criteria

- [ ] WHEN CI runs THE SYSTEM SHALL replay every solution and fail if any level does not complete (CI job).
- [ ] Each level declares the mechanics it uses; the first use of every mechanic is in a level that teaches it alone (table in the design document).
- [ ] Every level is solvable with its declared minimum and maximum player counts (replays).
- [ ] The owner played every level and approved the set (Notes).

## Notes

- Split into one task per level group if authoring turns out bigger than one focused chat.
