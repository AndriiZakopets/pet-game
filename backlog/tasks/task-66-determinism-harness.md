---
id: task-66
title: Set up the game core package with a determinism and replay harness
status: To Do
phase: D
labels: [game, engine, testing]
dependencies: [task-12]
created: 2026-12-06
---

## Goal

Before any game rule is written, the first game's `core` package can record input sequences, replay them, hash every state, and prove that replays produce identical hashes on Node and in all three browsers. Every later engine and mechanic task adds golden replays to this harness.

## Context

- `docs/adr/0005-netcode-model.md` → Decision item 2 (256 Hz, integer or fixed-point math, no approximated `Math`)
- `docs/adr/0006-stack.md` → Shared code (core purity enforcement), Consequences (25,600-tick replay hashed identically across engines)
- `docs/standards/engineering.md` → Testing (deterministic simulation level)

## Deliverables

- `games/skyline/core` package (pure, `types: []`, core lint bans) with a fixed-point math module (format chosen and documented) and its exhaustive tests
- Replay format `{ simVersion, levelId, seats, inputs per tick }` with encode and decode, plus a state hash function
- Vitest harness that runs every replay under `games/skyline/core/replays/` and compares hashes to goldens; a Playwright job that runs the same replays in Chromium, Firefox and WebKit
- README: how to record a replay from a local session and add it as a golden

## Acceptance criteria

- [ ] WHEN a replay runs twice THE SYSTEM SHALL produce the same hash at every tick (property test over random input sequences).
- [ ] WHEN the same replay runs on Node and in the three browsers THE SYSTEM SHALL produce identical final hashes (CI job output).
- [ ] A core file importing a Node module or using `Math.sin` fails lint (fixture proves it).
- [ ] The fixed-point module has 100% line and branch coverage and survives Stryker at the task-11 threshold.

## Notes

- Uses the working id `skyline` until task-63 renames it.
- Port useful ideas from `prototypes/netcode/src/sim.js` by rewriting, never importing (AGENTS.md → prototypes are never imported by product code).
- Can start right after task-12, in parallel with Phase C.
