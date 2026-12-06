---
id: task-83
title: Let bots play real levels in release smoke and the deploy-mid-game test
status: To Do
phase: D
labels: [game, testing, live-compat, release]
dependencies: [task-76, task-82]
created: 2026-12-06
---

## Goal

Headless bots join a room of the first game like players, replay level solutions against the real server over the real transports, and replace the walking-skeleton squares in the release smoke test and the deploy-mid-game test, so every release proves the actual game survives it.

## Context

- `docs/adr/0006-stack.md` → Tests (bots are Node scripts reusing our client, protocol and simulation packages)
- `docs/standards/live-compatibility.md` → Verification
- `docs/runbooks/release-and-rollback.md` (stage 2 smoke, stage 3 canary bots)
- task-82 (solution replays)

## Deliverables

- Bot client: identity, join by code, ready, play a solution replay through scheduled inputs, report level completion and connection events
- Release smoke and the deploy-mid-game test switched to this game, with a level that spans the release and a migration at the next Intermission
- The walking-skeleton game removed from the realtime image and catalog once the switch is green (decided by agent (2026-12-06), owner to confirm), with a docs sweep for its name

## Acceptance criteria

- [ ] WHEN a release happens while 4 bots play a level THE SYSTEM SHALL keep them connected, let them finish the level, and migrate the room to the new build at Intermission (release job output).
- [ ] WHEN smoke runs on a new build THE SYSTEM SHALL complete a scripted level with bots or fail the release.
- [ ] The monthly cost of bot runs in CI (nonprod VM minutes and egress) is measured and stated in the PR.

## Notes

- Record release-job output, smoke result and measured CI cost here.
- Removing the walking-skeleton game is the owner-confirmable part; keep it as a test fixture if the owner prefers.
