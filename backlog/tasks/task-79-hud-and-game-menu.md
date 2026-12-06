---
id: task-79
title: Build the game HUD and in-game menu in HTML, including step-away
status: To Do
phase: D
labels: [game, client, a11y, i18n]
dependencies: [task-77, task-60, task-44]
created: 2026-12-06
---

## Goal

Over the canvas, an HTML HUD shows the level name, the players (nickname, shape marker, away or spectator state, key carrier) and connection quality; an in-game menu offers resume, settings, restart level (host), step away and leave. Level complete and game end use the platform's results screen with this game's summary. All of it follows the platform UI rules.

## Context

- `docs/standards/accessibility.md` → Games baseline 6 and 7 (step away; HUD as HTML)
- `docs/standards/i18n.md` rule 8 (game namespace)
- `docs/adr/0017-platform-room-runtime.md` → Game contract (`i18n`, lazy `client`)
- task-60 (results frame), task-55 (away and spectator states)

## Deliverables

- HUD and menu React components in `games/skyline/client`, messages in the game's namespace for uk and en
- Step away: the player's character idles and stays standable, the menu shows "you are away", others see the away marker (the shared world does not pause)
- Results summary component for level complete and game end
- Live-region announcements: level complete, player joined or left, key picked up
- e2e: menu by keyboard and gamepad, axe on HUD and menu, locale switch mid-level

## Acceptance criteria

- [ ] WHEN a player opens the menu THE SYSTEM SHALL keep the game running for everyone else and stop sending that player's movement actions.
- [ ] WHEN the level completes THE SYSTEM SHALL show the game's summary in the platform results screen and announce it.
- [ ] WHEN the language is switched mid-level THE SYSTEM SHALL re-render HUD and menu in the new locale without interrupting play.
- [ ] HUD and menu pass axe with zero AA violations and are operable by keyboard alone.

## Notes

- The world is shared, so there is no room-wide pause; "step away" is the baseline rule 6 answer.
