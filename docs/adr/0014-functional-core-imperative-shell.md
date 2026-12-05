# ADR-0014: Functional core, imperative shell, and the testing bar

- **Status:** Proposed
- **Date:** 2026-12-05

(ADRs 0005–0013 are reserved for foundation tasks 1–10.)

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
- Tool choices (property-based and mutation testing libraries, coverage thresholds) are made in task-2 and task-11.

## Consequences

- Core logic tests run in milliseconds, without mocks, and the same core runs on server, client and in replays.
- Some discipline needed to keep effects out of the core; lint rules can forbid I/O imports in core packages (task-11).
- Mutation testing costs CI time; limited to changed files on PRs.
