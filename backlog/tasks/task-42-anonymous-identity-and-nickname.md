---
id: task-42
title: Complete the anonymous browser identity and the nickname flow
status: To Do
phase: C
labels: [platform, web, identity, security]
dependencies: [task-40]
created: 2026-12-06
---

## Goal

A player who opens the site gets a browser identity and picks a nickname once; it follows them into every room and survives renames, reloads and up to 30 days of absence. Implement the full lifecycle of ADR-0017's browser identity behind the `IdentityProvider` port, and a nickname picker that enforces the security standard's rules.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Identity is bound to the browser (`Principal`, `playerId`, 128-bit `identityToken`, 30 days from last use, `setNickname`)
- `docs/standards/security-privacy.md` → Anonymous access and abuse (nickname rules, token rules)
- `docs/standards/engineering.md` → functional core (identity rules are pure; storage and crypto are shell)

## Deliverables

- Pure identity module: create, touch (last use), expire after 30 days, rotate; nickname normalization and validation (NFC, trim, collapse spaces, 2–20 characters (decided by agent (2026-12-06), owner to confirm), profanity filter for uk and en)
- Shell adapter over `localStorage` and `crypto.getRandomValues`, plus an in-memory adapter for tests
- Nickname picker: asked on first create or join, editable later from the header; localized validation errors
- `setNickname` sent to every room the browser is in; the server applies the same validation
- Unit and property tests; e2e for first visit, rename mid-lobby, expired identity

## Acceptance criteria

- [ ] WHEN a browser has no identity or its identity was last used more than 30 days ago THE SYSTEM SHALL create a new random `playerId` and `identityToken` and ask for a nickname before the player enters a room.
- [ ] WHEN the player renames during a lobby or game THE SYSTEM SHALL keep `playerId` and token, and every other member SHALL see the new nickname without the player losing the seat.
- [ ] WHEN a nickname is empty, too long, or fails the profanity filter THE SYSTEM SHALL reject it on the client and on the server with the same localized reason.
- [ ] The token never appears in a URL, a log line or an error message (a test greps captured logs and requests in e2e).
- [ ] Nicknames render as text only (a property test feeds HTML and bidi control characters; output is escaped).

## Notes

- Profanity lists: pick a small maintained open-source list for uk and en; record the source and licence in the module README.
- Accounts are Phase E; keep `Principal = anonymous | account` in the types so adding `account` is additive.
