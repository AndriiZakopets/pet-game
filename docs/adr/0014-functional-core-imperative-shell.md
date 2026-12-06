# ADR-0014: Functional core, imperative shell, and the testing bar

- **Status:** Accepted (2026-12-06)
- **Date:** 2026-12-05

(ADR numbers named in open tasks are reserved for them; see [docs/adr/README.md](README.md).)

## Context

The owner requires that everything is tested — utilities and business logic — and that business logic is easy to unit test. The game additionally needs a deterministic simulation shared by server and client, and replayable for debugging and live migration.

## Options considered

1. **Functional core, imperative shell (FCIS)** (Gary Bernhardt, "Boundaries"). Pure logic over plain data, thin I/O shell. Unit tests need no mocks. Matches deterministic simulation perfectly.
2. **Hexagonal / ports and adapters** (Alistair Cockburn). Isolates infrastructure behind interfaces; testable with fakes, but the domain may still be stateful and effectful.
3. **Classic layered architecture with mocks.** Familiar, but tests couple to implementation and get brittle.

FCIS and ports-and-adapters are complementary: FCIS decides *what is pure*, ports-and-adapters organizes *the shell's edge*.

## Decision

- FCIS for all business and game logic, with ports and adapters at the shell edge. Rules in `docs/standards/engineering.md`.
- Testing bar: exhaustive unit tests of the core with example-based **and property-based** tests; **mutation testing** on the core to prove tests catch broken logic; shell covered by integration tests with in-memory adapters and by e2e tests.
- Tools: [ADR-0006](0006-stack.md) chose fast-check (property-based) and StrykerJS (mutation) with Vitest; [ADR-0011](0011-environments-testing.md) places them in the pipeline and proposes starting thresholds; task-11 sets the coverage and mutation thresholds and the lint rules.

## Consequences

- Core logic tests run in milliseconds, without mocks, and the same core runs on server, client and in replays.
- Some discipline needed to keep effects out of the core; lint rules can forbid I/O imports in core packages (task-11).
- Mutation testing costs CI time; limited to changed files on PRs.

## Owner's verdict

- **2026-12-06:** amend, then accept (task-18's option b). Two stale lines fixed before acceptance: the ADR-number reservation note now points to `docs/adr/README.md`, and the tool line names what ADR-0006 already chose (fast-check, StrykerJS) and leaves thresholds and lint rules to task-11. The decision itself is unchanged.
