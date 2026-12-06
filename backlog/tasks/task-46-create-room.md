---
id: task-46
title: Create a room from a game page with a settings form from the game's schema
status: To Do
phase: C
labels: [platform, web, rooms]
dependencies: [task-42, task-43, task-45]
created: 2026-12-06
---

## Goal

From a game's page, a player presses "Create room", optionally adjusts the game's settings, and lands in the lobby as host with a room code and invite link to share. The settings form is generated from the game's Zod settings schema and message keys, as ADR-0017 asks for Phase C.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Join by code (code format), Room record, Game contract (`settings`)
- `docs/adr/0007-runtime-and-deploys.md` → Standard pool (new rooms are born on the main URL), Room record store (`exists = false` precondition)
- `docs/standards/security-privacy.md` → room codes, rate limits

## Deliverables

- Form renderer in `apps/web` for the settings schema subset games may use (boolean, enum, bounded integer), labels and help from the game's message keys
- `POST /api/rooms { gameId, settings }` hardened: validates settings with the game's schema, creates the room record, returns `{ code, hostUrl }`
- After create: navigate to `/<locale>/rooms/<code>` (lobby route), copy-invite-link button
- Unit tests of the schema-to-form mapping; integration test of the endpoint with the in-memory `RoomStore`; e2e create → lobby

## Acceptance criteria

- [ ] WHEN the host submits settings THE SYSTEM SHALL validate them on the server with the game's schema and reject invalid ones with a localized error, never trusting the client form.
- [ ] WHEN a room is created THE SYSTEM SHALL issue a 6-character code from the 31-character alphabet that no room record still holds (property test against the store's precondition).
- [ ] WHEN the host presses "copy invite link" THE SYSTEM SHALL copy `/<locale>/join/<code>` and announce "link copied" through the live region.
- [ ] A schema with an unsupported field type fails the game's conformance kit, not the lobby at runtime.

## Notes

- Realtime games also trigger the VM start at create; that is task-52. Capacity checks at create are task-53.
