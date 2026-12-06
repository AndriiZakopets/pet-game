---
id: task-41
title: Finish locale routing, persistence and the i18n checks
status: To Do
phase: C
labels: [platform, web, i18n]
dependencies: [task-40]
created: 2026-12-06
---

## Goal

Make every rule of the i18n standard hold for the platform, not just the skeleton's switcher: locale-prefixed routes, first-visit detection, a choice that persists per browser, switching at any time without losing the room or the socket, `<html lang>`, and the CI and dev tooling that keep catalogs complete.

## Context

- `docs/standards/i18n.md` (all rules and verification)
- `docs/adr/0006-stack.md` → i18n (FormatJS, react-intl, `@formatjs/intl`, `formatjs verify`, `eslint-plugin-formatjs` via oxlint)
- `docs/adr/0017-platform-room-runtime.md` → identity (the locale is kept in `localStorage` with the browser identity); invite links `/<locale>/join/<code>`

## Deliverables

- Router setup where every platform route lives under `/uk/…` or `/en/…`; `/` redirects by stored choice, else browser language, else `uk`
- Language switcher that changes the route's locale prefix in place, names languages through `Intl.DisplayNames`, and persists the choice
- Pseudo-locale (accented, ~30% longer) available in dev builds only
- CI: missing and unused keys fail; lint flags hard-coded user-facing literals
- e2e: switch language on the catalog, in a lobby and in a running game; the room connection stays up

## Acceptance criteria

- [ ] WHEN a first-time visitor's browser prefers English THE SYSTEM SHALL open `/en/`; for any unsupported language it SHALL open `/uk/`.
- [ ] WHEN the player switches language THE SYSTEM SHALL re-render in the new locale without a page reload, update `<html lang>`, keep the room's WebSocket open (e2e asserts no reconnect), and remember the choice on the next visit.
- [ ] WHEN an invite link carries a locale different from the stored one THE SYSTEM SHALL keep the stored choice and rewrite the URL (decided by agent (2026-12-06), owner to confirm).
- [ ] A countable message in `uk` without `one`, `few`, `many` and `other` fails CI (a fixture proves it).
- [ ] The pseudo-locale is absent from production bundles (build test).

## Notes

- Game catalogs are lazy per game namespace (ADR-0017 `i18n` field); the switcher must load the game namespace for the new locale before re-rendering the game HUD.
