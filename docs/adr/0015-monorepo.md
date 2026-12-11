# ADR-0015: One monorepo

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

The platform core, every game, shared packages (simulation, protocol, UI kit, i18n), infrastructure code and documentation evolve together: a protocol change touches server, client and tests at once. AI agents work best when all related code is visible in one checkout.

## Decision

Everything lives in one repository: platform apps, game packages, shared packages, infrastructure as code, docs, backlog. Monorepo tooling (workspaces, task runner, caching) is chosen in task-2.

## Consequences

- Atomic changes across server, client, protocol and docs in one PR — easier live compatibility and docs-stay-current.
- CI must run only what a change affects (task graph and caching) to stay within free CI minutes. *(Amended by the owner, 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): the repository is public, so standard hosted runners cost no minutes; affected-only runs stay for speed.)*
- Package boundaries (core vs shell, platform vs game) are enforced by tooling, not by repository borders (task-11).
