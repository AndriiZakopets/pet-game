---
id: task-91
title: Build the word game's pure core for setup, teams and turn rotation
status: To Do
phase: F
labels: [game, word-game, core, testing]
dependencies: [task-85, task-61]
created: 2026-12-06
---

## Goal

Start the functional core of the word game as pure `sync-event` functions: `init` from seats, settings and the seeded RNG; the team-setup step (auto-balance, switch team, shuffle, lock); and the turn order that picks the next team and explainer. No timers or scoring yet. Exhaustively tested, so later slices build on rules that are already proven.

## Context

- `docs/games/team-words/design.md` (task-85: teams, rotation, round definition)
- `docs/adr/0017-platform-room-runtime.md` → Sync kits (`init`, `reduce`, `view`, `timers`, `isSafePoint`; `ActionCtx = { seat, now, rng }`)
- `docs/adr/0014-functional-core-imperative-shell.md`, `docs/standards/engineering.md` → Architecture and Testing
- `packages/sync-event` and `games/fixture-turns` (task-61) as the reference shape

## Deliverables

- `games/team-words/core`: state types, `init`, actions `joinTeam`, `shuffleTeams` (host), `lockTeams` (host), and the pure `nextTurn(state)` rotation
- Settings schema (Zod) and defaults for team count, rounds, turn length, skip penalty, difficulty, word-pack id, "teammates may mark", "watchers see the word"
- Unit and property tests (fast-check), Stryker on the package

## Acceptance criteria

- [ ] WHEN the game starts with N seated players and T teams THE SYSTEM SHALL use min(T, ⌊N/2⌋) teams, assign every seat to exactly one team, and team sizes SHALL differ by at most one (property test over N and T, including 4 players with 4 teams).
- [ ] WHEN a non-host sends `shuffleTeams` or `lockTeams` THE SYSTEM SHALL reject it with a message key and leave state unchanged (test).
- [ ] WHEN teams are locked THE SYSTEM SHALL reject `joinTeam` and refuse to lock if any team has fewer than 2 players (tests).
- [ ] Over a full game, every team takes the same number of turns and every player who stays seated explains at least once per round (a player whose seat was vacated is skipped until `seatTaken`, task-93); explainers rotate round-robin inside a team (property test over team sizes 2–6).
- [ ] The same seats, settings and seed produce the same state (property test); the package imports no clock, no I/O and no platform shell package (lint).
- [ ] Line and branch coverage ≈100% and the Stryker score meets the task-11 threshold (CI output in Notes).

- Owner decision 2026-12-06 (task-85 → Notes): the settings schema gains a target score (play to N points), time per round, and free skips (on/off plus a per-round count), next to max rounds and time per turn. Defaults and ranges come from task-85's refinement session.
