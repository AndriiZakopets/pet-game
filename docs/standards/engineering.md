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
2. A superseded decision gets a new ADR; the old one is marked `Superseded`, never silently edited.
3. Every PR description lists the docs it touched, or states "no docs affected" with the reason.
4. Automated checks catch drift where possible (broken links, missing locale keys, commands in docs that no longer exist) — defined in task-11.

## Performance budgets (initial, revisit after the prototype)

- Client: 60 fps on a mid-range laptop with 8 players on screen.
- Server: one simulation tick well under the tick interval with 8 players; target many rooms per small instance.
- Platform shell initial load: exact KB budget set in task-11.

## Browser support

Latest two versions of Chrome, Edge, Firefox, Safari (desktop).

## Observability

- Structured JSON logs with `roomId`, `sessionId`, `version`, `env` on every room-related line.
- Key metrics: active rooms, players, tick duration, message rate, reconnects, client RTT.
- Times in UTC, ISO 8601.

## Change management

- Conventional Commits; semantic versioning for the product release; protocol version tracked separately.
- Small, focused PRs. Each PR states what it changes, how it was tested, the docs it touched, and the monthly cost of any new paid resource.
- Decisions that are costly to reverse get an ADR.
