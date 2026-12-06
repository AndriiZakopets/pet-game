---
id: task-98
title: Add word-game bots to CI and to the standard-pool release tests
status: To Do
phase: F
labels: [game, word-game, testing, live-compat, release]
dependencies: [task-93, task-58, task-59]
created: 2026-12-06
---

## Goal

Headless bots play the word game like players against a real server: they join by code, form teams, explain (marking words at random intervals), confirm reviews, disconnect and come back. They prove full games end to end in CI and join the standard-pool release smoke and deploy-mid-game test next to the task-61 fixture, so every release proves a real event-driven game survives it.

## Context

- `docs/adr/0006-stack.md` → Tests (bots are Node scripts reusing our client and protocol packages)
- `docs/standards/live-compatibility.md` → Verification
- `docs/runbooks/release-and-rollback.md`
- task-58 (lobbies and joiners during a drain), task-59 (N-1 suite and rollback drill), task-61 (fixture game in the release test)

## Deliverables

- Bot client in `games/team-words/testing`: identity, join, team choice, explainer policy (seeded random marks), review confirm, scripted disconnects
- CI job: 4–8 bots play a full game with short turns against the in-memory shell and against a preview revision
- Release smoke and the deploy-mid-game test include a word-game room with bots
- Snapshot compatibility tests: N reads N+1 snapshots of this game (task-59 suite)

## Acceptance criteria

- [ ] WHEN a release happens while 6 bots play mid-turn THE SYSTEM SHALL let the turn finish, migrate the room at the next turn boundary, and continue with the same scores and deck (release job output).
- [ ] WHEN a bot disconnects as explainer and returns within the seat hold THE SYSTEM SHALL resume its turn with the remaining time (CI test).
- [ ] WHEN smoke runs on a new build THE SYSTEM SHALL complete a short word-game round with bots or fail the release.
- [ ] Bot runs add no paid resource beyond existing preview revisions; their monthly cost is stated in the PR.
