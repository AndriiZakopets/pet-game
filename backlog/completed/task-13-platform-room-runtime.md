---
id: task-13
title: Design the platform room runtime and per-game sync models
status: Done
phase: A
labels: [research, architecture]
dependencies: [task-1]
created: 2026-12-05
---

## Goal

Split what every game shares (rooms, connections, reconnect, versioning) from what only some games need (realtime netcode), so that one game's requirements never become the whole platform's infrastructure.

The catalog will hold two kinds of games (`docs/VISION.md` → "Game categories"):

- **Realtime** — the co-op platformer: 128 Hz ticks, 64 Hz snapshots, input delay with client re-simulation, possibly UDP (ADR-0005).
- **Event-driven** — Codenames-style party games: state changes only on player actions or timers, a few messages per minute.

## Context

- `docs/VISION.md`, `docs/standards/engineering.md` (game-agnostic core, functional core / imperative shell)
- `docs/standards/live-compatibility.md`
- ADR-0005 (netcode of the platformer) and `docs/research/001-netcode-architecture.md`

## Deliverables

- `docs/research/013-platform-room-runtime.md`
- `docs/adr/0017-platform-room-runtime.md` (Proposed)

## Acceptance criteria

- [x] Defines the **platform room runtime** shared by all games: room lifecycle, join by code, identity, transport, reconnect, protocol and simulation versioning, safe-point snapshots and migration between versions, persistence.
- [x] Defines **sync models** as reusable kits a game opts into, at least: event-driven (pure `reduce(state, action) → state`, broadcast of events or state patches) and realtime tick (pure `step(state, inputs) → state`, ADR-0005). Both keep the game logic in the functional core; only the shell's clock and transport differ.
- [x] Sketches the game contract: how a game declares its sync model, player limits, settings, messages and safe points.
- [x] States which infrastructure the platform needs by default (expected: WebSocket on Cloud Run) and which is opt-in per game (e.g. a UDP/WebRTC game server on a VM), with the cost of each.
- [x] Walks through two examples end to end: the platformer and a Codenames-like game.
- [x] Proposed ADR drafted; owner's verdict recorded. *(ADR-0017 Accepted 2026-12-05, after three review rounds; ADR → "Owner's verdict")*

## Notes

Starting hypothesis: a shared room runtime and WebSocket transport for every game; the realtime kit (tick loop, prediction, delta snapshots, optional UDP) is a separate package that only realtime games depend on. Event-driven games run on the cheapest default infrastructure.

### Evidence (2026-12-05)

- **Room runtime:** research → "Recommendation" section 2 (lifecycle, join by code, identity, transport, reconnect, versioning, safe points and migration, persistence); ADR-0017 → "Room runtime".
- **Sync models:** research section 3 (`sync-event` with pure `reduce`/`view`/`timers`, per-player view broadcast; `sync-realtime` with pure `step`, ADR-0005); ADR-0017 → "Sync kits".
- **Game contract:** research section 4 (`GameDefinition` sketch: sync model, player limits, settings, messages, safe points, hosting); ADR-0017 → "Game contract".
- **Infrastructure and cost:** research section 5 and "Cost by host pool": standard pool on Cloud Run (WebSocket, default, ≈ $0–1.7 at 20 room-hours), realtime pool on an on-demand VM (opt-in, ≈ $1.5–4.7). Cloud Run facts sourced from Google docs (websockets, timeout, session affinity, container contract, free tier); price tables marked unverified.
- **Walkthroughs:** research sections 6 (platformer) and 7 (Codenames-like `clue-grid`).
- **Options:** five options compared (research → "Options", "Comparison table").

### Decisions made while working

- Per-player views, not an event stream, for the event kit: hidden information makes a shared event stream unsafe, and resume becomes "send the latest view".
- The control channel is always a WebSocket for every game; WebRTC only upgrades the realtime game channel.
- One server image for both pools; the realtime pool is a config switch, not a separate app.
- Identity is bound to the browser (owner, first review): a `playerId` and secret `identityToken` in `localStorage`; rooms store only the token's hash, so no signing secret is needed. This replaced revision 1's per-tab seat token.
- Firestore-backed event shell (option C) kept as a later alternative shell, not built.

### Owner's first review (2026-12-05)

- Option B accepted.
- Platformer on UDP from the start (task-14 already proved it on a Google Cloud VM); the realtime pool joins the walking skeleton.
- The VM starts when a game starts; lobbies live on Cloud Run and hand off to the VM at start.
- No crash checkpoints now.
- Identity must be bound to the browser and never lost after a seat-hold timeout. Revision 2 of the report and ADR-0017 apply all of this.

### Later reviews (2026-12-05)

- Identity lasts 30 days from last use, together with the nickname; renaming keeps the identity (nickname stored beside the token).
- Seat hold is short (60 s default); an absent player becomes a spectator, never thrown out of the room.
- Room records added: the room as a stored entity (members, status, last activity, safe-point snapshot), closing on inactivity, crash recovery from the last safe point.
- ADR-0017 Accepted.
