---
id: task-86
title: Choose the second game's name in Ukrainian and English
status: To Do
phase: F
labels: [game, word-game, owner-decision, content, i18n]
dependencies: [task-85]
created: 2026-12-06
---

## Goal

The word game needs an original name that works in Ukrainian first and in English. The agent proposes a shortlist with a conflict check; the owner picks. Then the working id `team-words` is replaced everywhere before the game is registered in any production manifest.

## Context

- AGENTS.md → Conventions (original content only)
- `docs/standards/i18n.md` (the title is a message key per locale)
- `docs/games/team-words/design.md` (task-85)
- task-63 (the first game's naming task, same method)

## Deliverables

- A shortlist of 6–10 names: Ukrainian form first, English form (a translation or its own name), meaning, stress and pronunciation, in the task Notes
- Per name, a web search for games, apps and trademarks with the same or a confusingly similar name (Ukrainian and English stores, board-game databases), with the result noted
- The owner's choice recorded in the design document; a stable lowercase ASCII `id` for the package, protocol and URLs; the title only in message keys

## Acceptance criteria

- [ ] The owner's chosen name and the date are recorded in the design document.
- [ ] No name on the shortlist is an existing word-game brand or a confusingly similar one (search per name noted); no name reuses a term from an existing word-explaining game.
- [ ] WHEN the id changes from `team-words` THE SYSTEM SHALL keep working: `git grep team-words` finds no hit in living documents or code (sweep recorded in Notes).

## Notes

- `team-words` is a descriptive placeholder, not a candidate name (decided by agent (2026-12-06), owner to confirm).
- Do the rename before task-93 registers the game in a production manifest, so no room record or URL ever carries the working id (decided by agent (2026-12-06), owner to confirm).
- Directions to explore, all unverified until searched: a Ukrainian verb or noun about explaining or interpreting; a playful coined word that is easy to say in both languages; something about racing the clock with words.
