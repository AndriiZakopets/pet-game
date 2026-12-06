---
id: task-72
title: Add buttons, pressure plates and gates
status: To Do
phase: D
labels: [game, mechanics]
dependencies: [task-70, task-71]
created: 2026-12-06
---

## Goal

A pressure plate is held down by a player or a crate standing on it; a button toggles when a player presses interact on it. Plates and buttons drive linked gates (and later moving platforms) by id, so levels ask players to hold positions for each other.

## Context

- `docs/games/skyline/design.md` (button and plate rules, task-62)
- task-65 (links between objects in the authored format)
- task-71 (codec extension)

## Deliverables

- Level objects `plate`, `button`, `gate` with `links`; a pure signal step each tick (plates and buttons → signals → targets), cycle-free by level validation
- Gates as solid bodies that open and close over a short time and never crush a player (they stop and wait)
- Codec fields; tests; golden replays
- Cue events for the renderer and audio (tasks 77 and 80)

## Acceptance criteria

- [ ] WHEN a player or crate stands on a plate THE SYSTEM SHALL open its linked gates; WHEN the plate is freed THE SYSTEM SHALL close them.
- [ ] WHEN a closing gate meets a body THE SYSTEM SHALL stop and not push the body into a tile (test).
- [ ] WHEN a level links objects in a cycle or to a missing id THE SYSTEM SHALL refuse to compile it (test).
- [ ] The egress test still passes with plates and gates in the scripted run.

## Notes

- Toggle buttons vs momentary plates: both are in scope; a level picks per object.
