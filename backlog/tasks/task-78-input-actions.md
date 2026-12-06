---
id: task-78
title: Map keyboard and gamepad to input actions, with remapping
status: To Do
phase: D
labels: [game, client, input, a11y]
dependencies: [task-76, task-44]
created: 2026-12-06
---

## Goal

Players control the game with keyboard or gamepad through input actions mapped in one place, and can remap every action. New devices (touch, later) plug in without touching game logic.

## Context

- `docs/standards/engineering.md` → Architecture rule 6 (input as actions, mapped in one place)
- `docs/standards/accessibility.md` → Games baseline 2
- `docs/VISION.md` → Platform (keyboard and gamepad; touch later)
- task-44 (game settings section)

## Deliverables

- Pure mapping module: device events → action set per frame; default bindings (Left/Right arrows and A/D to move, Space, W or Up to jump, E to interact, Esc for the menu)
- Gamepad shell over the Gamepad API standard mapping: left stick and d-pad move, south button jumps, west button interacts, start opens the menu; dead zone; hot-plug
- Remapping section in the settings panel: listen-for-key flow, conflict warning, reset to defaults, stored per browser per game, operable by keyboard
- Tests of the mapping module; e2e remapping walkthrough with axe

## Acceptance criteria

- [ ] WHEN a player remaps jump to another key THE SYSTEM SHALL use the new key immediately and after a reload, and the old key SHALL no longer jump.
- [ ] WHEN a standard-mapping gamepad is connected mid-game THE SYSTEM SHALL accept its input without a reload and announce "gamepad connected".
- [ ] The game core never sees device codes, only the action bit set (type test or lint rule).
- [ ] The remapping UI is fully operable by keyboard and passes axe with zero AA violations.

## Notes

Gamepad scope (decided by agent (2026-12-06), owner to confirm): the browser's standard mapping only, one gamepad per browser, no vibration, no per-controller button glyphs at launch.
