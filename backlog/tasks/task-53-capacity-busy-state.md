---
id: task-53
title: Enforce pool capacity limits with an "all game servers are busy" state
status: To Do
phase: C
labels: [platform, rooms, infra, i18n]
dependencies: [task-46]
created: 2026-12-06
---

## Goal

Capacity limits are shown, never hit as errors (owner, 2026-12-06). Creating a room checks the free capacity of the game's pool first; when the pool is full the player sees a localized "all game servers are busy" state with a retry, and a room never fails at start or drops mid-game because of capacity.

## Context

- `docs/adr/0007-runtime-and-deploys.md` → Capacity (realtime: 4 rooms of 8 players per t2d-standard-1; standard: configured limit)
- `docs/adr/0017-platform-room-runtime.md` → Room record (rooms span pools)
- `docs/standards/accessibility.md` (live regions), `docs/standards/i18n.md`

## Deliverables

- Pure capacity rule: reserved room capacity per pool, counted from room records (a lobby for a realtime game already counts against the VM)
- Check at create and re-check at start; limits as config per pool
- Busy screen and an inline lobby notice with retry, announced through the live region
- Integration tests with the in-memory store; e2e with the limit set to 1

## Acceptance criteria

- [ ] WHEN the realtime pool already holds its configured number of rooms THE SYSTEM SHALL refuse to create another realtime room and show "all game servers are busy" with a retry button.
- [ ] WHEN a room was admitted at create THE SYSTEM SHALL keep its reserved capacity until it closes, so its start never fails for capacity (property test over create/start/close sequences).
- [ ] WHEN capacity frees up and the player presses retry THE SYSTEM SHALL create the room.
- [ ] Event-driven games stay unaffected by a full realtime pool (test).

## Notes

- More room processes per build are a task-12 follow-up ("if a VM needs more than about four 8-player rooms"); this task only enforces the configured limit.

From ADR-0013 (Accepted 2026-12-06):
- "Busy" also has guard reasons: VM-hour cap (from cap − 0.75 h), egress guard, cost brake (`lobby_busy_total{pool,reason}`); a guard-caused "busy" logs an `ERROR`.
- The wind-down banner: a countdown announced through an ARIA live region; i18n strings in uk and en — "The game servers are pausing to stay within budget. This game ends in N minutes." and "ended: server limit reached".
