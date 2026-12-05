---
id: task-8
title: Define environments and the testing strategy
status: To Do
phase: A
labels: [research, testing, infra]
dependencies: [task-2, task-3, task-4]
created: 2026-12-05
---

## Goal

Define local, preview, staging and production environments and a test strategy that lets AI agents verify every change on a real environment.

## Context

- `docs/standards/engineering.md` (test levels), `docs/standards/live-compatibility.md`
- ADRs from task-2, task-3, task-4, ADR-0003

## Deliverables

- `docs/research/008-environments-testing.md`
- `docs/adr/0011-environments-testing.md` (Proposed)

## Acceptance criteria

- [ ] Describes each environment: purpose, how it is created/destroyed, data, URLs, cost, who/what can deploy.
- [ ] Local dev works on Windows and in cloud agent sandboxes (evaluate Dev Containers).
- [ ] Per-PR preview environments: mechanism and cost (ADR-0007: Firebase Hosting preview channels, tagged Cloud Run revisions, a shared nonprod VM; confirm or refine).
- [ ] How an agent tests on a real environment: browser automation (Playwright MCP / Chrome DevTools MCP), headless bot players, reading logs.
- [ ] Specifies the deploy-during-game test and the protocol N-1 compatibility test.
- [ ] Includes accessibility (axe) and i18n (missing keys, pseudo-locale) checks in the pipeline.
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

- From ADR-0006: Playwright runs Chromium, Firefox and WebKit; WebKit needs its system dependencies on Linux CI (`playwright install --with-deps`).

- From ADR-0008 (Accepted): decide the e2e scope per PR (the CI-minute estimate assumes e2e only when `web` or a game client is affected and the PR is not a draft, or once per PR); WebKit dependencies on Linux runners.

- From ADR-0007 (Accepted 2026-12-06): two Google Cloud projects (`…-nonprod` for staging and previews, kept in place because it costs about $0.5 a month idle; `…-prod` for production), environments as lineages (`production`, `staging`, `pr-<n>`) with one release manifest each. Follow-ups: confirm the two projects and the lineage naming; e2e on preview channels; environment hostnames under `game.snailz3.com` (one delegated Cloud DNS subdomain per project).
