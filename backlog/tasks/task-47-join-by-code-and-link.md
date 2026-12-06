---
id: task-47
title: Join a room by code or invite link with clear errors
status: To Do
phase: C
labels: [platform, web, rooms, a11y]
dependencies: [task-46]
created: 2026-12-06
---

## Goal

A friend opens an invite link or types the code on the home page and lands in the lobby in a seat. Every failure (unknown or expired code, room full, room already in game without join-in-progress, server busy) is explained in the player's language with a next step.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Join by code, Game contract (`players.joinInProgress`), Reconnect (spectators)
- `docs/adr/0007-runtime-and-deploys.md` → rooms are pinned by URL (`location.hostUrl`); joiners during a drain get `migrating`
- `docs/standards/security-privacy.md` → codes not guessable, join rate limits

## Deliverables

- Code entry field on the catalog page: accepts lowercase, spaces and the dash display form, maps look-alike characters, validates length before calling the API
- `/<locale>/join/<code>` route that resolves the code and connects to `location.hostUrl`
- Join outcomes in `room-core`: seat, spectator (game full or in progress with `joinInProgress: 'spectate'`), rejected, with reasons as data
- Localized error screen per reason; e2e for each path including a keyboard-only join

## Acceptance criteria

- [ ] WHEN a player opens a valid invite link THE SYSTEM SHALL ask for a nickname if none is set, then seat them in the lobby, and every member SHALL hear "<nickname> joined" through the live region.
- [ ] WHEN the code is unknown or the room closed THE SYSTEM SHALL show a localized "room not found" with a link back to the catalog, without revealing whether the code ever existed.
- [ ] WHEN the room has no free seat THE SYSTEM SHALL join the player as a spectator if the game allows it, else explain that the room is full.
- [ ] WHEN a browser exceeds the join rate limit THE SYSTEM SHALL answer with a localized "try again in N seconds" (ICU plural) and log the event without the token.

## Notes

- Same-browser second tab is task-54 (takeover), not a second seat.
