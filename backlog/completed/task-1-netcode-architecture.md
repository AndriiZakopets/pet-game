---
id: task-1
title: Choose the multiplayer architecture and netcode model
status: Done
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

- [x] Report compares at least: server-authoritative with client-side prediction and reconciliation; deterministic lockstep; rollback; host/P2P (WebRTC).
- [x] Report addresses player-on-player interactions (stacking, pushing) under each model and how mispredictions look to players.
- [x] Report states tick rate, snapshot/delta strategy, interpolation delay and bandwidth estimate for 8 players.
- [x] Prototype runs locally with configurable artificial latency (0/50/100/150 ms) and the owner has tried it. *(owner tried revisions 1–4 locally and on the live server, task-14)*
- [x] Report covers how the chosen model supports reconnect and moving a room between server versions (safe-point snapshot).
- [x] Proposed ADR drafted; owner's verdict recorded. *(ADR-0005 Accepted 2026-12-05)*

## Notes

Starting hypothesis: authoritative server, fixed tick, shared deterministic TypeScript simulation, prediction only for the local player, interpolation for others. Validate or refute with the prototype.

**Result.**

- **Revision 1 (2026-12-05):** whole-world prediction drawn as predicted. The owner tried it and rejected the look ("others look strange"), asked for 60 Hz updates, and asked about a UDP transport.
- **Revision 2 (2026-12-05):** **hybrid** rendering. The whole world is predicted, but others are drawn interpolated, and bodies in contact are glued. Snapshots are 60 Hz. A UDP-like transport and packet loss were added to the simulator. Hosting implications were researched: Cloud Run has no UDP, so UDP means a Compute Engine VM.
- **Revision 3 (2026-12-05):** the owner asked about dropping interpolation for input delay. Added **A4 · delay**: inputs scheduled D ticks ahead, the server relays scheduled inputs with each snapshot, every client simulates the shared present. At auto D (≈ RTT + 1 tick, capped at 100 ms) and 50 ms ping: 83 ms own input lag, zero corrections, zero phantoms, exact contacts. It is now the recommendation, with A3 hybrid as the fallback.
  - The owner's follow-ups, also in revision 3 (report → "Part 3"):
    - A **"server state only"** mode was added. It has the same own lag as A4 auto, but hitches on 28–43% of ticks under jitter, against 0% for A4.
    - A **tick-rate switch** (60/64/128/256 Hz, physics per second) was added. 128 Hz ticks with 64 Hz snapshots cut own lag at a 30 ms ping from 83 to 55 ms, at the 60 Hz price (380 MB per room-hour).
    - **Server distance** was analysed (Warsaw vs Kyiv).
    - **Why desktop games feel instant** was answered, using the owner's Remote Play report as evidence that a 50–100 ms own lag is acceptable for the genre.
- **Revision 4 (2026-12-05):** the owner found 30 ms jitter "a bit jerky" and asked for client-only smoothing, env-configurable settings, a real-server test, player-hosted rooms later, and whether Rust helps (report → "Part 4").
  - Fixes: interpolation between ticks when drawing; an adaptive jitter buffer with a smooth render clock for "server state, smoothed"; an adaptive smoothing buffer for A4 (grows only for late inputs that were guessed wrong). Result: 0% uneven ticks for A4 at 30 ms jitter with 2% loss, buffer 2–10 ms.
  - Every tunable lives in `prototypes/netcode/src/config.js` with `NETCODE_*` env overrides.
  - Live server deployed to a temporary VM in Warsaw (task-14): round trip about 39 ms, WebSocket and WebRTC UDP both working, server tick lateness p99 0.33 ms.
  - Rust: no measurable latency gain (note added to task-2). Player-hosted rooms became task-15.

The starting hypothesis was partly refuted:

- Prediction of the local player only breaks contacts.
- Interpolating others works once contacts are glued (A3), but input delay (A4) makes it unnecessary.

Evidence per criterion:

1. **Options compared.** `docs/research/001-netcode-architecture.md` → "Part 1": options A1, A2, A3, B, C, D and the comparison table.
2. **Interactions and mispredictions.**
   - Each option's text and the measurement table in Part 1.
   - Measured data: `prototypes/netcode/bench/results.md` → "Interactions" (ride, lift, push × none, local, all, hybrid × RTT 50/100/150, stack deviation and phantom distance), "Input delay instead of interpolation" (delay min / min+1 / auto × RTT 50/100/150), and "Tick rate and server distance" (60–256 Hz × RTT 5/30/50, cost, smoothness under jitter).
   - Rule tests in `prototypes/netcode/test/sim.test.mjs`: "a player standing on a walking player is carried along", "a jumping carrier lifts its rider", "the crate needs two pushers".
3. **Tick rate, snapshots, interpolation, bandwidth.** Report → "Recommendation" and "Bandwidth and cost":
   - recommended: **128 Hz tick, 64 Hz snapshots**;
   - binary delta encoding;
   - no interpolation (A4); input delay auto ≈ RTT + 1 tick, capped at 100 ms. A3's fallback interpolation is 50 ms;
   - A4 at 128/64 Hz: 13.2 kB/s down per client, 106 kB/s room egress, ≈$0.79/month at 20 room-hours. At 60 Hz: 12.0 kB/s, 96 kB/s, ≈$0.71. A3: 8.5 kB/s, 68 kB/s, ≈$0.47.
4. **Prototype runs locally.** `prototypes/netcode/`:
   - `node serve.mjs` serves the demo at the printed URL and skips busy ports. Ping 0/50/100/150/200/300 ms, jitter, loss, transport and mode can all be set live per player.
   - `npm test` → 22 pass, 0 fail (sim including stacks, jump rules and assists, config, and live WebSocket/WebRTC end to end). This includes "the game plays the same at every tick rate (60–256 Hz)".
   - `node bench/bench.mjs > bench/results.md`.
   - The owner tried revisions 1 and 2 and gave feedback. The owner tried revision 3 and gave feedback, then played revision 4 on the live server (task-14).
5. **Reconnect and migration.**
   - Report → "Reconnect and moving a room between server versions".
   - Bench → "Reconnect and room migration": a 61-byte snapshot, a 300 ms handover, the tick continues; a 2 s drop costs a 19.5 px correction.
6. **ADR.** `docs/adr/0005-netcode-model.md` (Accepted, revision 4). Owner's verdict 2026-12-05: "the netcode is clear — UDP with a switch to WebSocket, the server with physics and netcode on Node, infrastructure on Google Cloud"; consider the task closed. Follow-ups: task-2 (stack, incl. TypeScript 7 + pnpm and the Rust/WASM question), task-16 (Rust/WASM spike, only on triggers), task-15 (player-hosted rooms), task-14 (remove the temporary VM).

Transport (owner question, revision 2):

- The report's "Part 2" and the bench's "Transport under packet loss" show that UDP is not faster on a clean network. Under 1–5% loss, WebSocket freezes for about 117 ms, while UDP-like stays at 33–50 ms. With A4 over UDP, 5% loss still gives own corrections of at most 3 px.
- A real browser↔server WebRTC spike is offered to the owner as a possible new task. It is not started without their answer.

**When ADR-0005 is accepted, also update:**

- `docs/standards/engineering.md`: add a netcode summary, and replace the "revisit after the prototype" performance budgets with the measured server cost of about 1% of one core per 8-player room at 128 Hz.
- `docs/standards/live-compatibility.md`: in rule 3, add the server-state-only fallback for clients on a different `simVersion`; in rule 1, link ADR-0005 as the safe-point mechanism.
- Then move this task to `completed/`, and delete the prototype or move it to `prototypes/archive/`.
