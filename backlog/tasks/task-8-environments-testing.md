---
id: task-8
title: Define environments and the testing strategy
status: In Progress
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

- [x] Describes each environment: purpose, how it is created/destroyed, data, URLs, cost, who/what can deploy. Evidence: ADR-0011 → Environments (table); research 008 → Environments.
- [x] Local dev works on Windows and in cloud agent sandboxes (evaluate Dev Containers). Evidence: research 008 → "Local development on Windows and in cloud sandboxes" (options L1–L4); ADR-0011 → Local development. Working commands come in task-12.
- [x] Per-PR preview environments: mechanism and cost (ADR-0007: Firebase Hosting preview channels, tagged Cloud Run revisions, a shared nonprod VM; confirm or refine). Evidence: research 008 → "Preview `pr-<n>` (ADR-0007, refined)" and Cost; ADR-0011 → Environments → Previews.
- [x] How an agent tests on a real environment: browser automation (Playwright MCP / Chrome DevTools MCP), headless bot players, reading logs. Evidence: research 008 → "How an agent tests on a real environment"; ADR-0011 → same section.
- [x] Specifies the deploy-during-game test and the protocol N-1 compatibility test. Evidence: research 008 and ADR-0011 → "Deploy-during-game test", "Protocol N-1 compatibility test".
- [x] Includes accessibility (axe) and i18n (missing keys, pseudo-locale) checks in the pipeline. Evidence: research 008 → "Accessibility and i18n in the pipeline"; ADR-0011 → "Accessibility and i18n checks", "Which checks run where".
- [ ] Proposed ADR drafted; owner's verdict recorded. Drafted: `docs/adr/0011-environments-testing.md` (Proposed). Owner's verdict pending.

## Notes

- From ADR-0006: Playwright runs Chromium, Firefox and WebKit; WebKit needs its system dependencies on Linux CI (`playwright install --with-deps`).

- From ADR-0008 (Accepted): decide the e2e scope per PR (the CI-minute estimate assumes e2e only when `web` or a game client is affected and the PR is not a draft, or once per PR); WebKit dependencies on Linux runners.

- From ADR-0007 (Accepted 2026-12-06): two Google Cloud projects (`…-nonprod` for staging and previews, kept in place because it costs about $0.5 a month idle; `…-prod` for production), environments as lineages (`production`, `staging`, `pr-<n>`) with one release manifest each. Follow-ups: confirm the two projects and the lineage naming; e2e on preview channels; environment hostnames under `game.snailz3.com` (one delegated Cloud DNS subdomain per project).

### Work log (2026-12-06, research agent)

- Research report `docs/research/008-environments-testing.md` and ADR-0011 (Proposed) drafted. Primary sources accessed 2026-12-06 are listed in the report; uncertain facts are marked unverified (Playwright download host in Claude Code's Trusted network, Firebase custom domains on preview channels, Cloud Run domain mapping in `europe-central2`, the 1-core runner label, runner location and latency to Warsaw).
- No cloud resources, secrets or repository settings were created or changed.

**Decided by agent (2026-12-06), owner to confirm:**

- Lineage names `local` and `ci` for the developer machine and the in-runner stack (no cloud).
- A test-only probe game `games/probe` (`probe-event`, `probe-realtime`) for platform tests; its deployment to production is an owner question below.
- Previews only for non-draft PRs; tag `pr-<n>` moves per push with no drain guarantee; a PR comment with the URLs; Actions concurrency group `nonprod-realtime`; realtime preview tests only when realtime code is affected.
- `pnpm run setup` as the single setup entry point; the Dev Container optional; command names (`pnpm verify`, `pnpm test:release`, `pnpm e2e --target`, `pnpm bots`, `pnpm env:urls`), final in task-12.
- Core-path list and starting thresholds proposed to task-11 (coverage 100/100/100, branches ≥ 95%; Stryker break 80, high 90).
- Deploy-during-game assertions and thresholds (resume gap ≤ 1 s locally, ≤ 2 s on staging; drain deadline 60 s locally, ≤ 5 min on staging).
- Log and trace artifacts kept 3 days (500 MB storage on private repositories).

**Owner questions (in research 008 → Open questions and ADR-0011):**

1. e2e placement: P2 (Chromium on every ready PR's preview, Firefox and WebKit on staging) recommended, vs P1 (three browsers on the CI stack) or P3 (staging only).
2. CI budget: start with everything on (≈ 91% of the Actions allowance in a busy month) and flip levers 1–2 at task-10's 80% alert (recommended), or start lean (≈ 78%).
3. Hostnames: `game.snailz3.com` and `staging.game.snailz3.com` as Cloudflare records added once by the owner; delegated zones `prod.` / `nonprod.game.snailz3.com` for the VMs (recommended).
4. The probe game deployed to production, hidden from the catalog, for production smoke (recommended: yes).
5. Claude Code cloud environment: allow Playwright's browser download domain once verified (recommended), or keep sandboxes to unit and integration tests.
6. Staging canary 5 minutes instead of the runbook's example 30 minutes (recommended).

**Docs sweep (2026-12-06):**

- `git grep -n "task-8"` (living docs): ROADMAP row updated to "In review — ADR-0011 Proposed"; task-11 and task-12 list task-8 as a dependency (still correct); hits in ADR-0006/0007/0008 and research 002/004 are accepted history, not edited.
- `git grep -n "0011"`: task-8 deliverable, `docs/adr/README.md` (row added as Proposed), ROADMAP. No stale reservation text: the README's "ADRs 0009–0013 are reserved" line stays true.
- `git grep -n -i "e2e"`, `"pseudo"`, `"preview channel"`, `"staging"`, `"devcontainer"`: standards (`engineering.md` test levels, `i18n.md` pseudo-locale, `accessibility.md` axe, `live-compatibility.md` verification) agree with ADR-0011; nothing contradicts a Proposed ADR. Changes that apply only on acceptance are listed in ADR-0011's follow-ups (for example `docs/runbooks/release-and-rollback.md`'s canary example "30 min" → 5 minutes, found by `git grep -n "30 min"`).
- Task-11 got a pointer to ADR-0011 (Proposed), because it builds on this ADR next; the full follow-ups go to task-7, 9, 10, 11 and 12 on acceptance.
- After rebasing onto `main` (task-18 added `docs/GLOSSARY.md`): `git grep -n -i "lineage" docs/GLOSSARY.md` lists `production`, `staging`, `pr-<n>`; adding `local`, `ci`, "probe game" and "CI stack" waits for acceptance and is listed in ADR-0011 → Follow-ups → On acceptance.
