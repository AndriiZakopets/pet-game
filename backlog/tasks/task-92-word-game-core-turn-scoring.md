---
id: task-92
title: Add the turn, marking, final word, review and scoring rules to the word game core
status: To Do
phase: F
labels: [game, word-game, core, testing, security]
dependencies: [task-91, task-87]
created: 2026-12-06
---

## Goal

Complete the rules of a turn as pure reducer cases: draw the deck at start, show the next word, mark it guessed or skipped, end the turn on the timer, run the final-word window and the review, apply the score, and end the game after the last round with the tie-break. Every server-validated line of the trust model (task-85) is enforced here and tested.

## Context

- `docs/games/team-words/design.md` → rules and trust model (task-85)
- `docs/standards/security-privacy.md` → Server authority (validate everything; scores never come from clients)
- `docs/adr/0017-platform-room-runtime.md` → Sync kits (`timers(state)` is declarative; `ctx.now` is data)
- task-87 (deck drawn into state, word ids)

## Deliverables

- Actions: `startTurn` (explainer), `mark { wordRef, result: guessed | skipped }`, `flipMark { wordRef }` and `confirmReview` (explainer in review), timer actions `turnEnd`, `finalWordEnd`, `reviewTimeout`
- `timers(state)` returning the turn deadline, the final-word deadline and the review timeout
- Round end signalled to the platform (`roundEnded` with a summary, task-60) and `gameEnded` with final scores
- `wordRef`: an opaque reference made per turn (for example the word's position in the turn), never the pack's word id, so ids never reach guessers
- Unit and property tests, Stryker

## Acceptance criteria

- [ ] WHEN a seat other than the current explainer (or, with "teammates may mark", a teammate) sends `mark` THE SYSTEM SHALL reject it and leave state unchanged (test per role: watcher (other team), guessing-team teammate with "teammates may mark" off, spectator).
- [ ] WHEN a `mark` names a word reference that is not the current word's THE SYSTEM SHALL reject it, so a repeated or delayed message never scores twice or scores the next word (property test with duplicated and reordered actions).
- [ ] WHEN the turn timer fires THE SYSTEM SHALL keep the current word for the final-word window, and WHEN that window ends THE SYSTEM SHALL drop the unmarked word and enter review (fake-clock test through `timers`).
- [ ] WHEN the explainer confirms the review, or the review times out THE SYSTEM SHALL add +1 per guessed word and the configured skip penalty per skipped word to the active team exactly once (property test: a team's score always equals the sum of its confirmed marks).
- [ ] No word is shown twice within a game (property test over long games).
- [ ] WHEN the deck runs out mid-turn THE SYSTEM SHALL end the turn without a final word and end the game after that turn's review, with a "words ran out" summary (test with a 12-player game, untimed turns and a small deck).
- [ ] WHEN the last turn of the last round is confirmed THE SYSTEM SHALL end the game, or play one extra turn per tied team when the top score is tied (tests).
- [ ] The core reads time only from `ctx.now`, coverage ≈100%, Stryker meets the threshold (CI output in Notes).

- Owner decision 2026-12-06 (task-85 → Notes): the game ends at max rounds OR when a team reaches the target score; free skips (on/off, a per-round count) come before any skip penalty. Defaults and how the settings combine come from task-85's refinement session.
