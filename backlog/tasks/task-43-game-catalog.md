---
id: task-43
title: Show the game catalog and a page per game
status: To Do
phase: C
labels: [platform, web, a11y, i18n]
dependencies: [task-41, task-45]
created: 2026-12-06
---

## Goal

The home page lists the games a player can start, each with its localized title, description, player range and tags; each game has its own page with a "Create room" action. The catalog is built only from game manifests, so adding a game never touches platform code.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Game contract (`catalog` metadata as message keys, `players`)
- `docs/adr/0007-runtime-and-deploys.md` → `games/<id>/manifest` (no simulation import), `apps/web` imports manifests
- `docs/standards/accessibility.md`, `docs/standards/i18n.md`

## Deliverables

- Catalog page at `/<locale>/` and game page at `/<locale>/games/<id>` rendered from the list of registered manifests
- Manifest field for a catalog image with localized `alt`, and a `hidden` flag for fixture or unreleased games (checked against the feature-flag rule)
- Player range formatted with ICU plurals ("2–8 players" in en, with all four plural forms in uk)
- Unit tests of the catalog view model; e2e with axe and keyboard walkthrough

## Acceptance criteria

- [ ] WHEN a manifest is registered THE SYSTEM SHALL list it on the catalog with title, description, player range and tags from its message keys, in the active locale.
- [ ] WHEN a manifest is marked `hidden` THE SYSTEM SHALL leave it off the catalog in production while its game page stays reachable in preview and staging.
- [ ] `apps/web` contains no game id literal outside the manifest registry (lint or grep check in CI).
- [ ] The catalog is a list of links with accessible names; it is usable by keyboard alone and passes axe with zero AA violations.

## Notes

- Until the first game launches (task-84), the walking-skeleton game is the only entry; mark it `hidden` in production (decided by agent (2026-12-06), owner to confirm).
