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

- Size (decided by agent (2026-12-06), owner to confirm in owner question 4): the room's deck is every pack word that fits its difficulty setting (task-87), so the pack size is the limit. A 60 s turn uses about 8–12 words, so a 12-player game of 2 rounds (24 turns) needs about 240 words at 60 s and 720 at 180 s. With these minimums a mixed game runs out only at long turns (around turn 20 of 24 at 180 s), but an easy-only or hard-only game of 12 players at 60 s runs out around turn 15 (150 words); the game then ends early by the deck-exhaustion rule (task-85). Reaching 240 words per difficulty (720 in total) removes that for 60 s turns; the owner decides.
