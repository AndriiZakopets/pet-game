---
id: task-44
title: Add the player settings panel (motion, theme, language, sound)
status: To Do
phase: C
labels: [platform, web, a11y]
dependencies: [task-41]
created: 2026-12-06
---

## Goal

Give players one settings panel, reachable from every page and from inside a game, where they set the platform-wide preferences: reduced motion (follow system / on / off), colour scheme (follow system / light / dark), language, master volume and mute. Games read these preferences through the platform; game-specific settings (key remapping, input delay) plug into the same panel as sections a game contributes.

## Context

- `docs/standards/accessibility.md` → Platform UI rule 7, Games baseline rules 2 and 4
- `docs/adr/0005-netcode-model.md` → Inputs ("A player may choose a lower D in settings")
- `docs/adr/0017-platform-room-runtime.md` → Game contract (the client module is lazy)

## Deliverables

- Pure settings model with defaults, validation and versioned storage shape (expand/contract-safe)
- `localStorage` adapter; settings exposed to the game client module through the contract
- Settings dialog (React Aria) with sections; a game client may register its own section
- Unit tests; e2e with axe and keyboard walkthrough

## Acceptance criteria

- [ ] WHEN the player sets reduced motion to "on" THE SYSTEM SHALL disable platform transitions and pass `reducedMotion: true` to the running game, even if the system preference is off.
- [ ] WHEN the player changes a setting inside a running game THE SYSTEM SHALL apply it immediately without leaving the room.
- [ ] WHEN stored settings have an older or unknown shape THE SYSTEM SHALL read what it can and fall back to defaults for the rest (unit test with a v0 and a v2 fixture).
- [ ] The dialog traps focus while open, returns focus on close, and passes axe with zero AA violations.

## Notes

- Settings are per browser, like the locale (decided by agent (2026-12-06), owner to confirm). Accounts may sync them later (Phase E).
