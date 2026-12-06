---
id: task-88
title: Set the word-list licensing, provenance and curation policy
status: To Do
phase: F
labels: [game, word-game, content, owner-decision, i18n]
dependencies: [task-85]
created: 2026-12-06
---

## Goal

Every word in the game must be original to this project, safe to show to a group of friends, and right for its language. Write the policy the list authors (agents and the owner) follow: where words may come from, what is excluded, how Ukrainian and English lists are written, how a list is reviewed and who signs it off.

## Context

- AGENTS.md → Conventions (original content only)
- `docs/standards/i18n.md` (Ukrainian primary)
- `docs/standards/security-privacy.md` → Anonymous access and abuse (profanity filter for nicknames: reuse its denylist approach)
- `docs/games/team-words/design.md` (task-85: difficulty levels)
- task-87 (pack format and validator)

## Deliverables

- `games/team-words/content/CURATION.md`: allowed sources and provenance, exclusions, per-language style guide, difficulty guide with examples, review checklist, sign-off rule
- `games/team-words/content/PROVENANCE.md`: how each pack was produced (authored by agent, by the owner, generated then edited), with dates; no third-party list copied
- A denylist file per locale (profanity, slurs) used by the task-87 validator; where it comes from and its licence recorded
- Owner decisions on sensitive topics recorded in the design document

## Acceptance criteria

- [ ] CURATION.md forbids copying from any existing game's cards or word lists and from any compiled list whose licence does not allow it, and says how an author proves a list is original (provenance entry).
- [ ] The exclusions list covers at least: profanity and slurs, sexual content, real living people, brand and trademark names, political figures and parties, and the sensitive topics the owner decides (decision recorded with the date).
- [ ] The Ukrainian style guide covers: current orthography (2019), nominative singular nouns by default, no surzhyk or russisms, the apostrophe character to use, how to handle words with feminitives or several accepted forms.
- [ ] The review checklist has a native-speaker read-through per locale and an automated pass (validator plus denylist) before a pack version can merge.

## Notes

Recommendations (decided by agent (2026-12-06), owner to confirm):

- Lists are written for this project, Ukrainian first; the English list is authored separately, not translated, because translated pairs make poor explaining words.
- Default packs avoid war, death, disease and disaster terms: the players are mostly in or from Ukraine, and the game is meant to be light. An optional pack can change that later.
- Individual common words are not copyrightable, but a curated compilation may be; frequency dictionaries may be used only as a reference to check that a word is common, never copied as a list.
- The project owns the lists; licence wording for the packs is an owner question (the repository is private).
