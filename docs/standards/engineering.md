# Engineering

## Architecture: functional core, imperative shell

See ADR-0014.

1. **Functional core**: all business and game logic is pure functions over plain data — `(state, input) → newState (+ effects as data)`. No I/O, no clock, no randomness without a seeded RNG passed in, no mutation of inputs, no framework imports.
2. **Imperative shell**: thin code that does I/O — network, timers, storage, rendering, logging — and calls the core. Shell code makes decisions only about *how* to perform effects, never *what* the rules are.
3. **Ports and adapters at the shell edge**: the shell talks to the outside world through small interfaces (ports) with swappable implementations (adapters), so real infrastructure can be replaced by in-memory fakes in tests.
4. **Platform core is game-agnostic.** It knows rooms, players, identity, lobby, i18n, settings — nothing about any specific game. Games are packages implementing the game contract (shape in ADR-0017, implemented in Phase C) and opt into one sync kit (event-driven or realtime tick); realtime-only infrastructure is never a platform requirement.
5. **Game simulation is deterministic**: fixed timestep, same inputs ⇒ same state, on server, client and in tests.
6. **Input is read as actions** (jump, left, interact), mapped from devices in one place, so new devices plug in without touching game logic.
7. Dependencies point inward: shell → core, never core → shell.

## Testing

Everything is tested: business logic, game rules, utilities, protocol, UI flows.

1. Every behaviour change ships with tests at the lowest level that can catch its failure. Bugs get a failing regression test before the fix.
2. Levels:
   - **Unit** — the functional core and utilities, exhaustively. Example-based tests plus **property-based tests** for invariants (e.g. "players never overlap solid tiles", "serialize ∘ deserialize = identity").
   - **Deterministic simulation** — recorded input sequences replayed must produce identical states.
   - **Contract** — protocol messages and snapshots, current and N-1.
   - **Integration** — the shell with in-memory adapters, then with real infrastructure where cheap.
   - **Bots** — N headless players play a level against a real server.
   - **End-to-end** — real browsers, several player tabs, accessibility and locale checks.
   - **Release** — deploy-during-game and rollback drill (see `live-compatibility.md`).
3. Coverage gates in CI: functional core and utilities ≈100% lines and branches; shell covered by integration and e2e tests rather than mock-heavy unit tests. Exact thresholds set in task-11.
4. **Mutation testing** on the functional core checks that the tests actually catch broken logic, not just execute it. Run in CI on changed core files, full run periodically.
5. Tests are deterministic. A flaky test is fixed or quarantined with a task.

## Documentation stays current

1. Documentation is part of the change. A PR that changes behaviour, architecture, commands, configuration or a decision updates every document that describes it, in the same PR.
2. **Propagation sweep.** When a change replaces a value (a number, term, name, status, path, price or rule), search the whole repository for the old value (`git grep`, skipping `node_modules`) and fix every hit in a living document: AGENTS.md, README, VISION, ROADMAP, standards, runbooks, ADR indexes, prototype READMEs and open tasks in `backlog/tasks/`. Record the searches and their result in the task's Notes. Accepting or revising an ADR always triggers a sweep.
3. **Decisions.** A superseded decision gets a new ADR; the old one is marked `Superseded by`. A decision that changes part of an accepted ADR names it in a `Changes` line, and the older ADR's status line gets `Amended by` (see `docs/adr/README.md`). Accepted ADRs are never silently edited.
4. **Follow-ups land where they are needed.** Each ADR follow-up is copied into the Notes of the task it names in the same PR. "When accepted, also update …" lists in a task are done before the task is closed, not left behind.
5. **History stays history.** Completed tasks, research reports and an ADR's revision log record what was true then and are not rewritten; living documents must reflect the current decision.
6. Every PR description lists the docs it touched and the sweep searches, or states "no docs affected" with the reason.
7. Automated checks catch drift where possible (broken links, stale ADR statuses in open tasks, missing locale keys, commands in docs that no longer exist) — defined in task-11.

## Netcode (summary)

Realtime games follow ADR-0005 through the `sync-realtime` kit (ADR-0017): one authoritative server simulation per room at a 256 Hz fixed tick, inputs scheduled ahead by an adaptive input delay (≈ RTT + 1 tick, capped at 100 ms), exact binary snapshots every tick, whole-world client re-simulation with an adaptive smoothing buffer, UDP (WebRTC DataChannel) first with WebSocket fallback. Event-driven games use `sync-event`: no ticks, no prediction.

**Wire size is a requirement** (owner, 2026-12-06). Egress is the main running cost of realtime play (ADR-0007), so every message on the game data path is optimized for size:

- compact binary encoding, no JSON on the hot path;
- quantized values;
- delta snapshots against the last acknowledged state;
- nothing sent that the client cannot use.

Budget: **at most 0.5 GB per 8-player room-hour**. At that rate five 8-player rooms for 2 hours every evening stay inside Standard tier's 200 GiB of free egress. Full snapshots measured 1.7 GB in task-14. `sync-realtime` measures its egress in tests (task-12), and a change that grows bytes per tick says so in its PR.

## Performance budgets

Measured in task-1 and on the live server in task-14 (256 Hz tick, 256 Hz snapshots, Node on an e2-small in `europe-central2`):

- Client: 60 fps on a mid-range laptop with 8 players on screen; whole-world re-simulation ≈ 1.5% of a core at 256 Hz for 8 players.
- Server: one tick ≈ 0.2 ms; tick-timer lateness p99 under 2 ms. The live server process used about 6% of a core per player-pair, and an 8-player room at 256 Hz measured about 22% of a t2d-standard-1 core in task-20 (ADR-0007: about 4 such rooms per VM). Never busy-wait in the tick loop on shared-core machine types.
- Egress: about 1.7 GB per 8-player room-hour at 256/256 with full snapshots (≈ $4/month at 20 room-hours); delta encoding or 128 Hz snapshots reduce it.
- Own lag on a 39 ms round trip: key press → own frame ≈ 50–66 ms.
- Platform shell initial load: exact KB budget set in task-11.

## Browser support

Latest two versions of Chrome, Edge, Firefox, Safari (desktop).

## Observability

- Structured JSON logs with `roomId`, `playerId`, `build`, `env` on every room-related line. Never log the `identityToken`.
- Key metrics: active rooms, players, tick duration, message rate, reconnects, client RTT.
- Times in UTC, ISO 8601.

## Change management

- Conventional Commits; semantic versioning for the product release; protocol version tracked separately.
- Small, focused PRs. Each PR states what it changes, how it was tested, the docs it touched, and the monthly cost of any new paid resource.
- Decisions that are costly to reverse get an ADR.
