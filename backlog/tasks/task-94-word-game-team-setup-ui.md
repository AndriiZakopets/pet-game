---
id: task-94
title: Build the word game's team setup screen and settings presentation
status: To Do
phase: F
labels: [game, word-game, client, a11y, i18n]
dependencies: [task-93, task-48, task-49]
created: 2026-12-06
---

## Goal

After the host starts, players see the team-setup step: teams side by side, a "join this team" control per team, the host's shuffle and lock, and the room's game settings in plain words. The platform lobby already renders the settings form from the schema (task-48, task-49); this task gives the settings good labels and descriptions and builds the game-owned team step.

## Context

- `docs/games/team-words/design.md` (teams, settings)
- `docs/standards/accessibility.md` → Platform UI (the whole game is HTML, so WCAG 2.2 AA applies, not only the games baseline)
- `docs/standards/i18n.md` (game namespace, plurals)
- task-40 (UI kit), task-48 and task-49 (lobby and settings from the schema)

## Deliverables

- React components in `games/team-words/client`: team columns, join control, host controls, "waiting for the host to lock teams" state, settings summary
- Teams told apart by name and a shape icon as well as colour (original icons)
- Messages for every setting label and description in uk and en
- e2e with axe and a keyboard-only walkthrough

## Acceptance criteria

- [ ] WHEN a player joins a team THE SYSTEM SHALL move them in every member's view and announce it in a polite live region.
- [ ] WHEN the host locks teams THE SYSTEM SHALL show the first turn's team and explainer to everyone and move focus to the turn screen.
- [ ] Teams are distinguishable without colour (name and icon; greyscale screenshot in Notes).
- [ ] The screen passes axe with zero AA violations, works by keyboard alone, and keeps its layout at 200% zoom and 320 CSS px width.
