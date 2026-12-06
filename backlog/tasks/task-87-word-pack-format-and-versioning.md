---
id: task-87
title: Define the word-pack format, its validator and how packs ship without breaking live rooms
status: To Do
phase: F
labels: [game, word-game, content, live-compat, research]
dependencies: [task-85, task-12]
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
- [ ] The ADR states how a withdrawn word leaves a live room's deck on migration and that packs never reach the web client; task-93 implements and tests both.
- [ ] The ADR is `Proposed` and the owner's decision is recorded.

## Notes

Recommendation for the ADR (decided by agent (2026-12-06), owner to confirm):

- Packs are bundled into the standard-pool server image with the game's `definition`; there is no runtime content store, so a pack change ships through the normal pipeline like code.
- At game start `init` shuffles, with the seeded RNG, every pack word that fits the room's difficulty setting into the deck: word ids and their text. There is no fixed cap: a fixed cap would end long games early, and a pack-sized deck (about 600 words, roughly 10 KB in the room snapshot's binary encoding (ADR-0017), at about 2 B per Cyrillic letter; about 3× that as JSON) is small next to Firestore's 1 MiB document limit (decided by agent (2026-12-06), owner to confirm; lighter and more reversible than a cap formula). The deck lives in game state and in the room snapshot, so a later pack version never changes a live room and no old pack version has to stay deployed. Measure the snapshot size against the room-record write budget; if it ever matters, store the deck as ids plus the pack version instead.
- `withdrawn: true` marks a word removed for content reasons; ids are never deleted or reused. `snapshot.migrate(from, bytes)` (ADR-0017) runs only when the snapshot version changes, so the ADR chooses one of: filter withdrawn ids out of the deck when a room resumes on the new build, or bump the game's snapshot version with every pack change that withdraws a word, so `migrate` removes them.
- No word repeats within a game. A rematch is a new game (task-60) with a new draw, so words may repeat across rematches; no cross-game or cross-room history is kept (privacy, cost). Deck exhaustion is a game rule (task-85, task-92).
