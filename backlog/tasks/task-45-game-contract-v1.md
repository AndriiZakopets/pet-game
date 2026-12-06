---
id: task-45
title: Turn the game contract into code with a conformance test kit
status: To Do
phase: C
labels: [platform, game-contract, testing]
dependencies: [task-12]
created: 2026-12-06
---

## Goal

Replace the walking skeleton's minimal contract with the full `GameDefinition` and game `manifest` of ADR-0017 (as amended by ADR-0007), and give every game a conformance test kit it runs in its own tests. After this task, a game is a package that passes the kit and is registered in the right entry apps; the platform never imports a game.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Game contract, Sync kits, Packages and dependencies
- `docs/adr/0007-runtime-and-deploys.md` → Deploy only what changed (`manifest` vs `definition`, which app imports what)
- `docs/research/013-platform-room-runtime.md` → section 4 (the contract sketch)
- `docs/standards/engineering.md` → Platform core is game-agnostic; testing

## Deliverables

- `packages/game-contract`: types for the three entry points ADR-0007 splits a game into:
  - `GameManifest` (lobby-facing, no simulation import): id, versions, players, settings schema and defaults, `messages` (Zod schema of the game's control messages, used by task-51 and task-61), `hosting.pool`, catalog keys, i18n namespace and lazy catalogs, and a lazy `client` loader (`() => import('games/<id>/client')`), so `apps/web` needs only manifests
  - `GameDefinition` (imported by the room servers only): the manifest plus `sync` (one kit's pure functions, including `isSafePoint`) and `snapshot { encode, decode, migrate }`
  - `GameClientModule` (the lazily loaded `client` package): renderer, HUD, settings section, results summary
- `packages/game-contract/testing`: a fast-check-based conformance suite (pure functions are deterministic, `decode(encode(s))` equals `s`, the `migrate` chain reaches the current snapshot version, settings defaults pass the schema, every catalog and settings message key exists in uk and en, `players.min ≤ max`)
- Registries that list games in one place each: manifests in `apps/web` and `apps/room-server-standard`; definitions in the room server of the game's pool (ADR-0007 → Deploy only what changed)
- The walking-skeleton game ported to the new contract and passing the kit
- Lint rules from task-11 (a manifest never imports its core; the platform never imports a game) active and proven by a failing fixture

## Acceptance criteria

- [ ] WHEN a game package runs the conformance kit with a broken `decode` or a missing uk key THE SYSTEM SHALL fail its tests (fixture games in the kit's own tests prove both).
- [ ] WHEN `room-core` handles join and start THE SYSTEM SHALL enforce the game's `players.min` and `players.max`; there is no platform-wide player cap (property test).
- [ ] `room-core`, `room-protocol`, `game-contract` and `packages/room-server` import no game package (dependency check in CI), and `apps/web` imports no game `definition` or `core`.
- [ ] The contract is documented in `packages/game-contract/README.md` with a "how to add a game" checklist.

## Notes

- The definition object is shell glue and holds no logic (research 013 → section 4); every function it references is pure and covered by Stryker.
