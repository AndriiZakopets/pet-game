---
id: task-101
title: Gate coverage and mutation score on the functional core
status: To Do
phase: B
labels: [tooling, testing, phase-b]
dependencies: [task-11]
created: 2026-12-06
---

## Goal

Make "core exhaustively tested" a build failure, not a hope: Vitest coverage thresholds per core-path glob and StrykerJS mutation thresholds, incremental on PRs and full weekly. Part of the Phase B bootstrap (task-12 epic).

## Context

- `docs/standards/engineering.md` → Core paths, Testing 3–5, Enforcement.
- ADR-0011 (Accepted 2026-12-06): thresholds, incremental mutation on PRs, weekly `--force`, which checks run where. ADR-0008: `mutation` job, Stryker incremental file in the Actions cache. ADR-0006: StrykerJS 10 with the TS 6 API shim.
- Vitest coverage: https://vitest.dev/config/coverage; StrykerJS configuration: https://stryker-mutator.io/docs/stryker-js/configuration/

## Deliverables

- Root Vitest config: V8 coverage; `coverage.thresholds` with one entry per core-path glob from engineering.md, each `{ lines: 100, functions: 100, statements: 100, branches: 95, perFile: true }` (glob entries do not inherit top-level settings).
- Stryker config: `mutate` = the core-path globs minus tests; `thresholds: { high: 90, low: 80, break: 80 }`; `incremental: true` with the file kept in the Actions cache; vitest runner.
- CI: coverage in `checks`; `mutation` job on PRs that affect a core path; weekly scheduled full run with `--force`.
- Job summary lists surviving mutants on changed lines.

## Acceptance criteria

- [ ] WHEN a PR adds an untested branch in a core path, THE `checks` job SHALL fail with the file and its coverage (demonstrated on a throwaway branch, run URL in Notes).
- [ ] WHEN the mutation score of an affected core package falls below 80, THE `mutation` job SHALL fail (demonstrated, run URL in Notes).
- [ ] The weekly full run exists and its minutes per run are recorded against ADR-0008's budget.
- [ ] Shell code coverage is reported in the job summary and not gated.
- [ ] Docs sweep recorded.

## Notes

- Thresholds from ADR-0011 (Accepted 2026-12-06), as accepted; the branch-coverage question stays with the owner (task-11 → Owner questions).
- Owner question carried from task-11: raise branch coverage from 95% to 100% once the first core packages are stable? Recommendation: revisit after the first month of Phase C with real numbers.

- Owner (2026-12-06, task-11 owner question 1, recommended option): keep branch coverage at 95 % and raise it after the first month of Phase C, with real numbers.
