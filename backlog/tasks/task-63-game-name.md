---
id: task-63
title: Choose the first game's name in Ukrainian and English
status: To Do
phase: D
labels: [game, owner-decision, content, i18n]
dependencies: [task-62]
created: 2026-12-06
---

## Goal

The game needs an original name that works in Ukrainian and English. The agent proposes a shortlist with a quick conflict check; the owner picks. Then the working id `skyline` is replaced everywhere the name or id appears.

## Context

- AGENTS.md → Conventions (original content only)
- `docs/standards/i18n.md` (the title is a message key per locale)
- `docs/games/skyline/design.md` (task-62)

## Deliverables

- A shortlist of 6–10 names (uk and en form, meaning, pronunciation) with a web search per name for existing games and trademarks, in the task Notes
- Owner's choice recorded in the design document
- A stable `id` (lowercase ASCII) for the package, protocol and URLs; the title lives only in message keys

## Acceptance criteria

- [ ] The owner's chosen name and the date are recorded in the design document.
- [ ] No game with the same or a confusingly similar name is found in the main web stores (search results noted).
- [ ] WHEN the id changes from `skyline` THE SYSTEM SHALL keep working: `git grep skyline` finds no hit in living documents or code (sweep recorded in Notes).

## Notes

- Do the rename before task-76 registers the game in production manifests, so no room record or URL ever carries the working id (decided by agent (2026-12-06), owner to confirm).
