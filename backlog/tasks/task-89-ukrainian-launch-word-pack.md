---
id: task-89
title: Write and review the Ukrainian launch word pack
status: To Do
phase: F
labels: [game, word-game, content, i18n]
dependencies: [task-87, task-88]
created: 2026-12-06
---

## Goal

Ship the primary-locale word pack: enough original Ukrainian words in three difficulties that a group can play several games in a row without repeats, written and reviewed under the task-88 policy.

## Context

- `games/team-words/content/CURATION.md` and `PROVENANCE.md` (task-88)
- `games/team-words/content/` format and validator (task-87)
- `docs/games/team-words/design.md` (difficulty mix, turn length)

## Deliverables

- `games/team-words/content/uk-core.json`, version 1
- A provenance entry and a review record (who read it, date, words removed or changed and why)

## Acceptance criteria

- [ ] The pack passes the validator and the denylist check in CI.
- [ ] It holds at least 600 words, at least 150 in each difficulty (counts printed by the validator in Notes).
- [ ] A native-speaker review is recorded in the pack's review record, with the owner's sign-off.
- [ ] A sample of 50 random words read by someone who did not author the pack finds no excluded category (sample and result in Notes).

## Notes

- Size estimate (decided by agent (2026-12-06), owner to confirm): a room draws a deck of at most 300 words (task-87); a 60 s turn uses about 8–12 words, so a 12-player game of 2 rounds (24 turns) uses about 240. At least 150 words per difficulty lets an easy-only or hard-only room still draw a usable deck, and 600 in total keeps consecutive games' decks from overlapping much (no history is kept, so variety comes from pack size alone).
