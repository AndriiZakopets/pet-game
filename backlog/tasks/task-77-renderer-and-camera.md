---
id: task-77
title: Draw the game with PixiJS, a shared camera and placeholder art
status: To Do
phase: D
labels: [game, client, rendering, a11y]
dependencies: [task-76, task-44]
created: 2026-12-06
---

## Goal

The game client draws the present state from `sync-realtime` at the display's refresh rate with interpolation between ticks, through a thin render port over PixiJS. It draws the shared camera from the authoritative state (task-68, owner decision in task-62) and computes no camera of its own, so every player sees the same view. Placeholder art already meets the accessibility baseline: every player and object is distinguishable by shape or pattern, not colour alone.

## Context

- `docs/adr/0006-stack.md` → Game client (PixiJS 8 pure renderer, `autoStart: false`, our own loop)
- `docs/adr/0005-netcode-model.md` → Client (interpolate between ticks, correction smoothing)
- `docs/standards/accessibility.md` → Games baseline 1, 3, 4
- `docs/games/skyline/design.md` (camera, task-62); task-62 → Notes, owner's camera decision (2026-12-06)

## Deliverables

- Render port and PixiJS adapter in `games/skyline/client`; a pure view model (`state, previous, alpha, viewport → draw list`) tested without a GPU
- The view follows the simulation's camera state (task-68), interpolated between ticks like other state; the screen size only scales the view (for example letterboxing), so no player sees more or less of the level than the others
- Placeholder art: tile set, 8 player shapes with patterns, key-carrier marker, gate and plate states
- Reduced-motion setting removes render-side camera smoothing, screen shake and particles; the camera's authoritative path is unchanged
- Performance check: 60 fps with 8 players in a test level on a mid-range laptop (recorded)

## Acceptance criteria

- [ ] WHEN eight players are in the level THE SYSTEM SHALL draw the camera's view of the authoritative state, with every player inside it, at any screen size (property test of the view model over task-68's camera state).
- [ ] A greyscale screenshot of 8 players and every object kind keeps them distinguishable (screenshot in Notes).
- [ ] WHEN reduced motion is on THE SYSTEM SHALL draw without render-side camera smoothing, screen shake or particles (test of the view model).
- [ ] Nothing in the renderer flashes more than 3 times per second (frame-diff check in an e2e run over a scripted run).

## Notes

- Record the 60 fps check (machine, browser, players) and the greyscale screenshot here.
