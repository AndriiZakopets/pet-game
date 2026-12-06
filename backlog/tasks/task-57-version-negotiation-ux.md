---
id: task-57
title: Handle version negotiation in the client: upgrade now, at the next safe point, or reject
status: To Do
phase: C
labels: [platform, web, live-compat]
dependencies: [task-54]
created: 2026-12-06
---

## Goal

An open tab from an older release never crashes or hangs. On `hello` the server answers `welcome`, `upgrade { now | next-safe-point }` or `reject`; the client acts on each: a banner "a new version is ready — it loads after this level", an immediate reload with the room kept, or a clear message. A client on a different `simVersion` draws server state only until it reloads.

## Context

- `docs/standards/live-compatibility.md` rules 2–4
- `docs/adr/0017-platform-room-runtime.md` → Versions (`build`, `protocol`, `gameProtocol`, `simVersion`, handshake)
- `docs/adr/0005-netcode-model.md` → Client (mismatched `simVersion` draws server state only)
- `docs/adr/0007-runtime-and-deploys.md` → web keeps hashed assets of the last 3 releases

## Deliverables

- Pure negotiation function on the server (versions in, decision out) with an exhaustive table test
- Client handling: banner with live-region announcement, reload at the next safe point keeping locale and room, reject screen
- `sync-realtime` client switch to "server state only" drawing on `simVersion` mismatch
- e2e: an old bundle (previous build's assets) against a new server, for each outcome

## Acceptance criteria

- [ ] WHEN the client's protocol is N-1 THE SYSTEM SHALL admit it and send `upgrade { next-safe-point }`; the client SHALL reload at the next Intermission or Lobby and resume the same seat.
- [ ] WHEN the client's protocol is older than N-1 THE SYSTEM SHALL send `upgrade { now }` and the client SHALL reload straight into the room.
- [ ] WHEN a lazy chunk of the old bundle is requested after a release THE SYSTEM SHALL still serve it (asset retention test against a preview channel).
- [ ] No outcome leaves the tab blank or spinning (e2e asserts a visible localized state for each).

## Notes

- "next-safe-point" for event-driven games means the next `isSafePoint` (each turn).
