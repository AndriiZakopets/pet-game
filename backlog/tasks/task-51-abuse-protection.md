---
id: task-51
title: Rate-limit and fuzz the room server's public surface
status: To Do
phase: C
labels: [platform, security, testing]
dependencies: [task-47]
created: 2026-12-06
---

## Goal

A stranger with a script cannot enumerate codes, flood a room or crash the server. Put rate limits on room creation, joins, code resolution and control messages; size-limit every inbound message; and prove with property and fuzz tests that malformed or hostile input is dropped and logged, never crashes a room.

## Context

- `docs/standards/security-privacy.md` (Server authority 2–3, Anonymous access 1–2, Verification)
- `docs/adr/0017-platform-room-runtime.md` → Transport port (`control` is Zod-validated)
- `docs/adr/0007-runtime-and-deploys.md` → `max-instances = 1` per revision (in-process limits are enough)

## Deliverables

- Pure token-bucket limiter in core; shell keys it by client IP (hashed, short retention) and by `playerId`
- Limits as config: creates per IP per hour, joins and code resolutions per IP per minute, control messages per connection per second, max message bytes per channel
- Fuzz suite (fast-check) feeding random and hostile JSON to the `control` handler and random bytes to the game input codec boundary
- The retention of hashed IPs stated in config and in the privacy page (task-40)
- Structured log lines for drops (`roomId`, `playerId`, reason; never the token, IP only hashed)

## Acceptance criteria

- [ ] WHEN a client exceeds a limit THE SYSTEM SHALL refuse further requests of that kind with a localized "too many attempts" and keep serving other clients.
- [ ] WHEN the fuzz suite sends 10,000 random control messages and input packets to a room THE SYSTEM SHALL keep the room running and its state unchanged by invalid messages.
- [ ] An attempt to resolve more than the configured number of codes per minute from one IP is blocked (integration test), so 29.7 bits plus limits rule out enumeration in the room record's lifetime (calculation in Notes).
- [ ] No log line contains an `identityToken` or a raw IP (log capture test).

## Notes

- Per-instance limits are acceptable because each revision runs one instance; revisit if that changes.
