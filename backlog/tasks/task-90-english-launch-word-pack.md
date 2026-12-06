---
id: task-90
title: Write and review the English launch word pack
status: To Do
phase: F
labels: [game, word-game, content, i18n]
dependencies: [task-87, task-88]
created: 2026-12-06
---

## Goal

English ships alongside Ukrainian (i18n.md). Write an original English pack under the task-88 policy, authored on its own rather than translated from the Ukrainian pack.

## Context

- `games/team-words/content/CURATION.md` and `PROVENANCE.md` (task-88)
- `games/team-words/content/` format and validator (task-87)

## Deliverables

- `games/team-words/content/en-core.json`, version 1
- A provenance entry and a review record

## Acceptance criteria

- [ ] The pack passes the validator and the denylist check in CI.
- [ ] It holds at least 400 words, at least 100 in each difficulty (counts in Notes).
- [ ] A fluent-speaker review is recorded with the owner's sign-off.
- [ ] At most 20% of the words are direct translations of words in the Ukrainian pack (sampled check of 100 words; method and result in Notes).

## Notes

- Smaller than the Ukrainian pack because Ukrainian is primary (decided by agent (2026-12-06), owner to confirm); it grows by later pack versions.
- Early-end limit at these minimums (the deck is the whole eligible pack, task-87): a 12-player game of 2 rounds needs about 240 words at 60 s, so a mixed game (400) runs out around turn 20 of 24 at 120 s and turn 13 at 180 s, and a single-difficulty game (100) around turn 10 at 60 s. The game then ends by the deck-exhaustion rule (task-85); the owner decides whether to start bigger.
