---
id: task-95
title: Build the explainer, guesser and watcher turn views, the review and the scoreboard
status: To Do
phase: F
labels: [game, word-game, client, a11y, i18n]
dependencies: [task-94, task-40, task-44, task-60]
created: 2026-12-06
---

## Goal

The heart of the game on screen. The explainer sees the word large, with "guessed" and "skip" controls and the clock; guessers see the clock, the count so far and "listen to your explainer"; watchers see the word (when allowed) to keep explanations fair. After the turn the review list lets the explainer fix marks; a scoreboard is always one key away; the round and game summaries render in the platform's results frame.

## Context

- `docs/games/team-words/design.md` (roles, final word, review, scoring)
- `docs/standards/accessibility.md` → Platform UI rules 1–9
- `docs/standards/i18n.md`
- task-60 (results frame), task-55 (away and spectator states)

## Deliverables

- Components: explainer view, guesser view, watcher view, final-word state, review list, scoreboard panel, round and game summary for the results frame
- Keyboard shortcuts for "guessed" and "skip" with visible labels, remappable through the game's settings section (task-44); buttons at least 44×44 CSS px for same-room play on a shared laptop
- Pending state on a mark until the next `view` arrives (no client prediction, ADR-0017)
- e2e with three roles in separate browser contexts, axe on every view

## Acceptance criteria

- [ ] WHEN the explainer marks a word THE SYSTEM SHALL disable both controls until the next view arrives, so a double press never sends two marks for one word (e2e).
- [ ] WHEN the turn ends THE SYSTEM SHALL show the review list to everyone, editable only by the explainer, and the score SHALL change only after confirm (e2e).
- [ ] The guesser view never shows the word, also in the DOM and accessible tree (e2e asserts on page content and accessibility snapshot).
- [ ] Every view passes axe with zero AA violations, is operable by keyboard alone, and announces turn start, final word, and turn end in a live region.
