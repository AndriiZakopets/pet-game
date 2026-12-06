---
id: task-87
title: Define the word-pack format, its validator and how packs ship without breaking live rooms
status: To Do
phase: F
labels: [game, word-game, content, live-compat, research]
dependencies: [task-85]
created: 2026-12-06
---

## Goal

Word lists are game content that changes more often than code: words get added, fixed or withdrawn. Define one file format for a word pack, a validator that runs in CI, and the rule that lets a new build ship new pack versions while rooms that started on an older build keep playing and migrate safely (live-compatibility.md rules 1 and 6). Draft a Proposed ADR, because snapshot shape and pack identity are costly to change later.

## Context

- `docs/standards/live-compatibility.md` (rooms pinned to a build, N reads N+1 snapshots, expand/contract)
- `docs/adr/0017-platform-room-runtime.md` → Safe points and migration, Persistence (room record written at every safe point)
- `docs/adr/0006-stack.md` → Zod at the shell boundary; tests
- `docs/standards/security-privacy.md` → Server authority (hidden information)
- `docs/standards/i18n.md` (packs are content, not UI messages)
- `docs/research/README.md` (report format)

## Deliverables

- `games/team-words/content/` layout: one pack per file, for example `uk-core.json`, `en-core.json`
- A Zod schema for a pack: `id`, `locale`, `version` (integer, bumped on every change), `title` message key, and words `{ id, text, difficulty: easy | medium | hard, tags?, withdrawn? }`
- A validator script and a CI check: schema, no duplicate `text` after normalization (NFC, case fold, the Ukrainian apostrophe variants ʼ ' ’ treated as one), no reused or deleted `id` across versions (compared with `main`), length limits, per-difficulty counts, the denylist check from task-88
- Property tests of the normalizer and the id-stability check
- `docs/research/NNN-word-packs.md` (next free research number) comparing at least three ways to ship packs without breaking live rooms, and a Proposed ADR (next free ADR number)

## Acceptance criteria

- [ ] WHEN a pack change deletes a word or reuses an id THE SYSTEM SHALL fail CI with the offending id (fixture test).
- [ ] WHEN two words normalize to the same text THE SYSTEM SHALL fail CI naming both (fixture with ʼ and ' variants).
- [ ] WHEN a room that started on build N migrates to build N+1 whose pack withdrew a word still in the room's deck THE SYSTEM SHALL drop that word from the deck and keep the room running (snapshot migration test).
- [ ] Word packs are not in the web client bundle; a client receives a word only through its seat's `view` (bundle check recorded in Notes).
- [ ] The ADR is `Proposed` and the owner's decision is recorded.

## Notes

Recommendation for the ADR (decided by agent (2026-12-06), owner to confirm):

- Packs are bundled into the standard-pool server image with the game's `definition`; there is no runtime content store, so a pack change ships through the normal pipeline like code.
- At game start `init` draws the room's whole deck from the seeded RNG: word ids and their text, capped (for example 300 words). The deck lives in game state and in the room snapshot, so a later pack version never changes a live room and no old pack version has to stay deployed. Measure the snapshot size against the room-record write budget.
- `withdrawn: true` marks a word removed for content reasons; ids are never deleted or reused. `migrateSnapshot` removes withdrawn ids from a migrating room's deck.
- Rematch draws from the same deck minus used words, so a room never repeats a word. No cross-room history is kept (privacy, cost).
