---
id: task-1
title: Choose the multiplayer architecture and netcode model
status: To Do
phase: A
labels: [research, prototype]
dependencies: []
created: 2026-12-05
---

## Goal

Decide how game state is simulated and synchronized for a co-op platformer where players physically interact (stand on each other, push objects together). This is the biggest technical risk and it constrains the stack (task-2) and the runtime (task-3).

## Context

- `docs/VISION.md` (≈8 players/room, friends, Ukraine/EU latency)
- `docs/standards/engineering.md` (deterministic simulation, input actions)
- `docs/standards/live-compatibility.md`, `docs/standards/security-privacy.md` (server authority)

## Deliverables

- `docs/research/001-netcode-architecture.md`
- Throwaway prototype in `prototypes/netcode/` (deleted or archived after the decision): two or more players as boxes that can stand on each other, with simulated latency.
- `docs/adr/0005-netcode-model.md` (Proposed)

## Acceptance criteria

- [ ] Report compares at least: server-authoritative with client-side prediction and reconciliation; deterministic lockstep; rollback; host/P2P (WebRTC).
- [ ] Report addresses player-on-player interactions (stacking, pushing) under each model and how mispredictions look to players.
- [ ] Report states tick rate, snapshot/delta strategy, interpolation delay and bandwidth estimate for 8 players.
- [ ] Prototype runs locally with configurable artificial latency (0/50/100/150 ms) and the owner has tried it.
- [ ] Report covers how the chosen model supports reconnect and moving a room between server versions (safe-point snapshot).
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

Starting hypothesis: authoritative server, fixed tick, shared deterministic TypeScript simulation, prediction only for the local player, interpolation for others. Validate or refute with the prototype.
