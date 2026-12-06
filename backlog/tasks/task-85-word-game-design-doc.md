---
id: task-85
title: Write the second game's design document and rules with the owner
status: To Do
phase: F
labels: [game, word-game, design, owner-decision]
dependencies: []
created: 2026-12-06
---

## Goal

Fix what the second game is before any code: a team party game where one player explains a hidden word without saying it and their teammates guess aloud before the turn timer runs out. The agent drafts the rules with a recommendation per open question; the owner decides. The rules, their wording, the name and the word lists are original (AGENTS.md → Conventions): the game shares a genre with existing word-explaining party games but no brand, card, word list, board, scoring wording or look.

## Context

- `docs/VISION.md` (event-driven games, ~8 players guideline, budget, non-goals)
- `docs/adr/0017-platform-room-runtime.md` → Sync kits (`sync-event`), Game contract, Reconnect; `docs/research/013-platform-room-runtime.md` → section 7 (an event-driven word game walkthrough: teams and roles are game rules chosen after start, not platform concepts)
- `docs/standards/accessibility.md`, `docs/standards/i18n.md`, `docs/standards/live-compatibility.md`, `docs/standards/security-privacy.md` → Server authority
- task-60 (round end, results, rematch) and task-61 (`sync-event` kit) in Phase C

## Deliverables

- `docs/games/team-words/design.md` (living document; renamed with the game in task-86) with:
  - pillars, core loop, glossary of game terms (team, explainer, guesser, watcher, turn, round, word pack, final word, review) and how they map to platform terms (a game **round** ends in the platform's Intermission; a **turn** is game-internal)
  - rules: team count and sizes, turn order and explainer rotation, turn length, marking guessed and skipped, skip penalty, final word, end-of-turn review, scoring, game end, word difficulty mix, tie-break
  - **trust model**: a table of what the server validates and what is honor-based (see Notes)
  - absences and late joiners: explainer leaves mid-turn, a team drops below two players, join in progress
  - remote play over a voice call (out of platform scope) and same-room play, each on one device per player
  - visual and audio direction in a paragraph: HTML UI on the platform UI kit, no canvas, original icons, a few sound cues with visual equivalents
  - launch scope and out of scope
- Owner's answers in an "Owner decisions" section with dates
- A `docs/games/` entry in the AGENTS.md map if task-62 has not added one, and the second game named in VISION.md → "What we are building" once the owner accepts the document
- New backlog tasks for any rule or system the owner adds beyond tasks 86–99

## Acceptance criteria

- [ ] The document answers, each with the owner's decision and date: team count and sizes; players min and max; turn length options and default; round or target-score ending and its default; skip penalty; final-word rule; who marks words; whether other teams see the word; difficulty mix; tie-break.
- [ ] The trust-model table lists every player action and says for each whether the server validates it (and how) or it is honor-based.
- [ ] Every rule maps to a task among 91–97, and every one of those tasks maps back to a rule.
- [ ] The document states the originality rule and contains no brand name, card text, word list, scoring wording or layout from an existing game.

## Notes

No code dependency: this task can start any time, also during Phase C.

Recommendations to put to the owner (decided by agent (2026-12-06), owner to confirm):

- **Teams:** 2 to 4 teams of 2 to 6 players; `players { min: 4, max: 12 }`. Teams are formed in the game's own team-setup step after start (research 013 → section 7), auto-balanced, players may switch, the host may shuffle.
- **Turn:** default 60 s; host options 30, 45, 60, 90, 120, 180 s and untimed (task-96). Teams alternate; explainers rotate round-robin inside each team.
- **Game end:** by rounds, default 2. In a round every team takes as many turns as its largest team has players, so every team gets the same number of turns and every player explains at least once. A target-score mode is a later setting.
- **Scoring:** +1 per guessed word; skips are free by default, the host may set −1 per skip. A tie after the last round plays one extra turn per tied team.
- **Final word:** when the timer ends the current word stays up for a final 10 s; it counts if the explainer marks it guessed in that window, otherwise it is dropped (not scored, not reused).
- **Who marks:** the explainer marks guessed or skip. A host setting lets the explainer's teammates mark too (one device on the table in same-room play).
- **Review:** after each turn the explainer sees the turn's words and may flip any mark before confirming; everyone sees the list live; the score changes only on confirm. Confirm times out after 30 s (auto-confirm), so a vanished explainer never stalls the game.
- **Watchers:** members of the other teams see the current word by default (to keep explanations fair: no saying the word or its root); the guessing team never does. Spectators see what watchers see.
- **Difficulty:** each word is easy, medium or hard; room setting easy, mixed (default, about 40/40/20) or hard.
- **Trust model (starting point):** server-validated — only the current explainer (or, with the setting, a teammate) can mark; a mark names the word id it applies to, so a duplicate or late message cannot score twice or score the next word; marks after the final-word window are rejected; the turn clock lives on the server; words come from the room's seeded deck without repeats; hidden words go only to the seats allowed to see them; scores are computed by the reducer, never sent by clients. Honor-based — whether the word was really guessed aloud, whether the explainer broke the explaining rules (said the word, a same-root word, a translation, spelled it), and voice itself: the platform never hears the players.
- **Possible later mode** (owner question, not v1): typed guesses matched by the server, which also helps players who cannot use voice.
