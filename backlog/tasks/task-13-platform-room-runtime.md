---
id: task-13
title: Design the platform room runtime and per-game sync models
status: To Do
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

- [ ] Defines the **platform room runtime** shared by all games: room lifecycle, join by code, identity, transport, reconnect, protocol and simulation versioning, safe-point snapshots and migration between versions, persistence.
- [ ] Defines **sync models** as reusable kits a game opts into, at least: event-driven (pure `reduce(state, action) → state`, broadcast of events or state patches) and realtime tick (pure `step(state, inputs) → state`, ADR-0005). Both keep the game logic in the functional core; only the shell's clock and transport differ.
- [ ] Sketches the game contract: how a game declares its sync model, player limits, settings, messages and safe points.
- [ ] States which infrastructure the platform needs by default (expected: WebSocket on Cloud Run) and which is opt-in per game (e.g. a UDP/WebRTC game server on a VM), with the cost of each.
- [ ] Walks through two examples end to end: the platformer and a Codenames-like game.
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

Starting hypothesis: a shared room runtime and WebSocket transport for every game; the realtime kit (tick loop, prediction, delta snapshots, optional UDP) is a separate package that only realtime games depend on. Event-driven games run on the cheapest default infrastructure.
