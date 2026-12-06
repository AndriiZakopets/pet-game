---
id: task-96
title: Make the word game's timing adjustable, pausable and accessible
status: To Do
phase: F
labels: [game, word-game, a11y, core, client]
dependencies: [task-92, task-95, task-44]
created: 2026-12-06
---

## Goal

A turn timer is the game's core tension, and also an accessibility barrier (WCAG 2.2 SC 2.2.1 Timing Adjustable). Give players ways to adjust it without breaking the game for others: longer turn lengths and an untimed mode, a per-player extra-time option, a pause, and a countdown that is perceivable without sight, without hearing and without motion. One vertical slice: core rules, settings, UI and tests.

## Context

- `docs/standards/accessibility.md` (Platform UI rules 4, 6, 7; Games baseline rules 1, 5, 6)
- WCAG 2.2 SC 2.2.1 Timing Adjustable and SC 2.2.2 Pause, Stop, Hide (the "real-time" and "essential" exceptions do not excuse offering no adjustment here)
- `docs/games/team-words/design.md` (turn length options)
- task-44 (player settings panel; a game can add its own section)

## Deliverables

- Core: settings `turnSeconds` including `null` (untimed: the explainer ends the turn; it also ends after 3 minutes without a mark or 10 minutes in total, so a turn is never open-ended and a draining room always reaches a safe point); per-player `extraTime: 1 | 1.5 | 2` applied to that player's turns as explainer; actions `pause` and `resume` storing the remaining time (pure, `ctx.now` only)
- Host setting "players may use extra time" (default on) and the player's own choice in the game's settings section; everyone sees when a turn uses extra time
- Countdown UI: remaining time as text, a non-flashing progress bar, live-region announcements at 30, 10 and 5 seconds (not every second), optional sound cue with a visual equivalent, reduced-motion respected
- Tests: core property tests, e2e for pause, untimed and extra time

## Acceptance criteria

- [ ] WHEN the host selects "untimed" THE SYSTEM SHALL run turns without a countdown and let the explainer end the turn (core test and e2e).
- [ ] WHEN an untimed turn has had no mark for 3 minutes, or has lasted 10 minutes THE SYSTEM SHALL end it with its marks kept (fake-clock test), so mid-turn never blocks a drain indefinitely.
- [ ] WHEN the explainer has extra time ×k THE SYSTEM SHALL scale that turn's final-word window and review timeout by k as well (core test).
- [ ] WHEN a player with extra time ×2 becomes explainer in a 60 s game THE SYSTEM SHALL give that turn 120 s and show "extra time" to every member (test).
- [ ] WHEN the explainer or the host pauses THE SYSTEM SHALL stop the clock for everyone, keep the word hidden from the guessing team, and resume with the same remaining time (fake-clock test; e2e).
- [ ] WHEN a screen reader is in use THE SYSTEM SHALL announce the remaining time at 30, 10 and 5 seconds and the turn end, and never every second (e2e asserts on the live region).
- [ ] Nothing in the timer flashes more than 3 times per second, and with reduced motion the bar does not animate (e2e with emulated `prefers-reduced-motion`).
- [ ] The pause holds at most 5 minutes, then the turn ends with its marks kept, so a forgotten pause never blocks a drain forever (test).

## Notes

- Who may pause: the current explainer and the host (decided by agent (2026-12-06), owner to confirm). Any player may ask for a pause through a "need a moment" button that notifies the host.
- Extra time is a personal setting that others see but cannot veto, because it is an accommodation, not a handicap (decided by agent (2026-12-06), owner to confirm).
