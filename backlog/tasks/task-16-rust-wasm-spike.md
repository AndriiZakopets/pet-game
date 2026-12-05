---
id: task-16
title: Spike a Rust simulation and room server, with the simulation in the browser as WebAssembly
status: To Do
phase: A
labels: [research, prototype]
dependencies: [task-2]
created: 2026-12-05
---

## Goal

The owner asked whether the netcode should move to Rust. The netcode research found no latency gain from a faster language: a 256 Hz tick for 8 players costs well under a millisecond, and latency is the network plus tick waiting. The one live problem that looked like a performance limit (ticks 10–150 ms late) was a busy-wait tick loop throttled on a shared-core VM, not Node itself.

Rust stays an option for later. Do this spike only when one of the triggers below fires. Then measure what Rust plus WebAssembly would cost and give, against the TypeScript room server chosen in task-2.

## Triggers (any one)

- A room server (TypeScript) needs more than about 25% of a core per room, or VM cost per room-hour threatens the budget, in a measured load test.
- Timing problems remain after the fixes from task-14 (server tick lateness p99 above 2 ms on a full-core VM), traced to garbage collection or the event loop.
- A game needs physics heavy enough that the TypeScript simulation would not fit the tick budget on the client or the server.

## Context

- `docs/research/001-netcode-architecture.md` → "Rust and WebAssembly", "Is server-only physics a relief for the physics engine?"
- `docs/adr/0005-netcode-model.md` (the client re-simulates the shared present, so client and server need the same simulation)
- task-2 (stack), task-14 (live measurements and `live/probe.mjs`)

## Deliverables

- A prototype: the `step()` simulation in Rust, compiled to native code for a room server and to WebAssembly for the browser client, behind the same wire protocol as `prototypes/netcode`.
- A research report section with measurements against the TypeScript version: server CPU per room, tick lateness, client CPU, WebAssembly download size, and build and CI complexity.
- A Proposed ADR if the result suggests switching.

## Acceptance criteria

- [ ] The trigger that started the spike is named with its measurement.
- [ ] Rust and TypeScript versions produce identical states for the same inputs (a shared test vector).
- [ ] Server CPU per room and tick lateness are compared on the same machine type; client CPU and `.wasm` size are recorded.
- [ ] Cost of a second language is assessed: build, CI, agent friendliness, hiring and maintenance.
- [ ] Owner's verdict recorded.

## Notes

- A Rust server implies a WebAssembly client build. The client re-simulates the present every tick, so it must run the same simulation. Two hand-written implementations would drift.
- WebAssembly runs in the browser sandbox like JavaScript. It needs no permission or install and is supported by every current browser.
