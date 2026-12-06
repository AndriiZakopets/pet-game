---
id: task-97
title: Localize the word game, write its original rules text and separate pack language from UI language
status: To Do
phase: F
labels: [game, word-game, i18n, content]
dependencies: [task-95, task-96, task-41, task-89, task-90]
created: 2026-12-06
---

## Goal

Every string in the word game exists in Ukrainian first and in English, the in-game "how to play" text is our own wording, and the word-pack language is a room setting separate from each player's UI language, so a Ukrainian-speaking group can practise with English words and the UI can switch at any time without touching the words.

## Context

- `docs/standards/i18n.md` (rules 1–8, verification)
- `docs/adr/0006-stack.md` → i18n (FormatJS, `formatjs verify`)
- `docs/games/team-words/design.md` (rules)
- task-41 (locale routing and i18n checks)

## Deliverables

- `games/team-words` catalogs for uk and en: all UI, announcements, rejections, results summaries, catalog entry
- "How to play" panel reachable from team setup and from the turn screens, written fresh in Ukrainian and then in English
- Room setting `wordPack` defaulting to the pack matching the host's UI locale; the pack's language shown in the lobby and on the turn screen; the word element carries the pack's `lang` attribute
- Pseudo-locale run with screenshots of every screen

## Acceptance criteria

- [ ] CI passes `formatjs verify` for the game namespace with no missing or extra keys; every countable message (words, points, seconds, players) defines `one`, `few`, `many`, `other` for uk (test with 1, 2, 5, 21).
- [ ] WHEN a player switches UI language mid-turn THE SYSTEM SHALL re-render the UI in the new locale while the current word, clock and marks stay unchanged (e2e).
- [ ] WHEN the room plays an English pack with a Ukrainian UI THE SYSTEM SHALL mark the word with `lang="en"` so screen readers pronounce it correctly (e2e on the accessibility tree).
- [ ] A native Ukrainian speaker has reviewed the uk catalog and the rules text (review recorded in Notes); the rules text uses no wording from an existing game's rulebook.
