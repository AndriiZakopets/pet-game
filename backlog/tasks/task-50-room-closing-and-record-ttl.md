---
id: task-50
title: Close empty and idle rooms and expire their records
status: To Do
phase: C
labels: [platform, rooms, privacy, budget]
dependencies: [task-46, task-48]
created: 2026-12-06
---

## Goal

Rooms never linger: an empty room closes after a short timeout, an idle room after a longer one, the host can close a room, and the room record is deleted within 24 hours of closing. This protects the budget (Cloud Run instance time, VM idle stop) and the privacy rule on nicknames.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Persistence (closing by `lastActivityAt`, TTL 24 h after closing)
- `docs/adr/0007-runtime-and-deploys.md` → Room record store (`expireAt`, TTL policy), Realtime pool (VM stops after 15 idle minutes)
- `docs/standards/security-privacy.md` → Anonymous access rule 4, Personal data rule 3

## Deliverables

- `room-core` timers as data: empty timeout (default 2 min) and idle timeout (default 30 min) by `lastActivityAt` (decided by agent (2026-12-06), owner to confirm), host "close room"
- Shell: timers scheduled and cancelled from effects; record written with `closedAt` and `expireAt`; process forgets the room
- TTL policy on the `rooms` collection group in OpenTofu (if task-12 did not already add it)
- Clients of a closed room see a localized "room closed" screen with a link to the catalog

## Acceptance criteria

- [ ] WHEN the last member leaves THE SYSTEM SHALL close the room after the empty timeout unless someone rejoins first (simulated-clock test).
- [ ] WHEN no member action has happened for the idle timeout THE SYSTEM SHALL close the room and notify connected members.
- [ ] WHEN a room closes THE SYSTEM SHALL write `expireAt = closedAt + 24 h`, and a closed room's code SHALL not be reissued while the record exists (integration test with the in-memory store).
- [ ] Timeouts are config values with env overrides, logged at start (as ADR-0005 → Decision item 8, Configuration, asks for tunables).

## Notes

- An Intermission or Ended room with connected members is not idle while players are on the results screen; use member actions and connections, not ticks, for activity.

From ADR-0013 (Accepted 2026-12-06):
- A third close cause: a cost guard's **wind-down** (VM-hour cap or cost brake) ends running rooms — a localized notice, the room ends at its next safe point after 20 minutes and at 30 minutes at the latest (Ended, reason `server-limit`). Pure state-machine rule in `room-core` with tests; ADR-0017 is amended accordingly.
