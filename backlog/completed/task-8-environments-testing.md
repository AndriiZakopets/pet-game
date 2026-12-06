---
id: task-8
title: Define environments and the testing strategy
status: Done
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
- `docs/adr/0011-environments-testing.md` (Accepted 2026-12-06)

## Acceptance criteria

- [x] Describes each environment: purpose, how it is created/destroyed, data, URLs, cost, who/what can deploy. Evidence: ADR-0011 → Environments (table); research 008 → Environments.
- [x] Local dev works on Windows and in cloud agent sandboxes (evaluate Dev Containers). Evidence: research 008 → "Local development on Windows and in cloud sandboxes" (options L1–L4); ADR-0011 → Local development. Working commands come in task-12.
- [x] Per-PR preview environments: mechanism and cost (ADR-0007: Firebase Hosting preview channels, tagged Cloud Run revisions, a shared nonprod VM; confirm or refine). Evidence: research 008 → "Preview `pr-<n>` (ADR-0007, refined)" and Cost; ADR-0011 → Environments → Previews.
- [x] How an agent tests on a real environment: browser automation (Playwright MCP / Chrome DevTools MCP), headless bot players, reading logs. Evidence: research 008 → "How an agent tests on a real environment"; ADR-0011 → same section.
- [x] Specifies the deploy-during-game test and the protocol N-1 compatibility test. Evidence: research 008 and ADR-0011 → "Deploy-during-game test", "Protocol N-1 compatibility test".
- [x] Includes accessibility (axe) and i18n (missing keys, pseudo-locale) checks in the pipeline. Evidence: research 008 → "Accessibility and i18n in the pipeline"; ADR-0011 → "Accessibility and i18n checks", "Which checks run where".
- [x] Proposed ADR drafted; owner's verdict recorded. Evidence: `docs/adr/0011-environments-testing.md` → Status `Accepted (2026-12-06)` and Owner's verdict (2026-12-06 entry).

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
- Previews only for ready PRs, or drafts labelled `preview` or `do-not-merge` (ADR-0003 `try/*` PRs); tag `pr-<n>` moves per push with no drain guarantee; a PR comment with the URLs; realtime test access serialised by the platform's capacity check (retry up to 10 minutes, then an infrastructure failure), 1 of nonprod's 4 realtime rooms reserved for staging, concurrency groups only for superseded runs (review round 1 replaced the `nonprod-realtime` group: a group keeps only one pending job); realtime preview tests only when realtime code is affected.
- `pnpm run setup` as the single setup entry point; the Dev Container optional; command names (`pnpm verify`, `pnpm test:release`, `pnpm e2e --target`, `pnpm bots`, `pnpm env:urls`), final in task-12.
- Core-path list and starting thresholds proposed to task-11 (coverage 100/100/100, branches ≥ 95%; Stryker break 80, high 90).
- Deploy-during-game assertions and thresholds (resume gap ≤ 1 s locally, ≤ 2 s on staging; drain deadline 60 s locally, ≤ 5 min on staging).
- Log and trace artifacts kept 3 days (500 MB storage on private repositories).

**Owner questions (in research 008 → Open questions and ADR-0011):**

1. e2e placement: P2 (Chromium on every ready PR's preview, Firefox and WebKit on staging) recommended, vs P1 (three browsers on the CI stack) or P3 (staging only).
2. CI budget: start with everything on (≈ 91% of the Actions allowance in a busy month) and flip levers 1–2 at ADR-0008's 80 % mark (ADR-0013: monthly look, GitHub email at 90 %) (recommended), or start lean (≈ 76%).
3. Hostnames: `game.snailz3.com` and `staging.game.snailz3.com` as Cloudflare records added once by the owner; delegated zones `prod.` / `nonprod.game.snailz3.com` for the VMs (recommended).
4. The probe game deployed to production, hidden from the catalog, for production smoke (recommended: yes).
5. Claude Code cloud environment: allow Playwright's browser download domain once verified (recommended), or keep sandboxes to unit and integration tests.
6. Staging canary 5 minutes instead of the runbook's example 30 minutes (recommended).

**Docs sweep (2026-12-06):**

- `git grep -n "task-8"` (living docs): ROADMAP row updated to "In review — ADR-0011 Proposed"; task-11 and task-12 list task-8 as a dependency (still correct); hits in ADR-0006/0007/0008 and research 002/004 are accepted history, not edited.
- `git grep -n "0011"`: task-8 deliverable, `docs/adr/README.md` (row added as Proposed), ROADMAP. No stale reservation text: the README's "ADRs 0009–0013 are reserved" line stays true.
- `git grep -n -i "e2e"`, `"pseudo"`, `"preview channel"`, `"staging"`, `"devcontainer"`: standards (`engineering.md` test levels, `i18n.md` pseudo-locale, `accessibility.md` axe, `live-compatibility.md` verification) agree with ADR-0011; nothing contradicts a Proposed ADR. Changes that apply only on acceptance are listed in ADR-0011's follow-ups (for example `docs/runbooks/release-and-rollback.md`'s canary example "30 min" → 5 minutes, found by `git grep -n "30 min"`).
- Task-11 got a pointer to ADR-0011 (Proposed), because it builds on this ADR next; the full follow-ups go to task-7, 9, 10, 11 and 12 on acceptance.
- After the latest rebase onto `main` (2026-12-06; base includes PRs #6–#11: glossary, task-5/ADR-0009, task-6/ADR-0010, foundation gaps, task-7/ADR-0003 final draft, task-9/ADR-0012): `git grep -n -i "lineage" docs/GLOSSARY.md` still lists `production`, `staging`, `pr-<n>`; adding `local`, `ci`, "probe game" and "CI stack" waits for acceptance (ADR-0011 → Follow-ups → On acceptance).

**Review round 1 (2026-12-06), fixed:**

1. Concurrency: a GitHub concurrency group keeps one running and one pending job and cancels older pending ones, so `nonprod-realtime` was replaced by the capacity check with retry, a staging reservation, and per-PR / release groups only for superseded runs (ADR-0011 → Previews; research 008 → Preview item 5).
2. Stryker incremental tracks test changes too; the weekly `--force` run is now justified by what it does not track (configuration, dependencies, fixtures, static mutants).
3. Deploy-during-game Form A/B: 7 bots plus 1 joining during the drain, never more than 8 in a room.
5. Core paths now include pure utility packages, matching `engineering.md` → Testing 3.
6. Lever 1: ≈ −$1.1 after the cancel adjustment, triggers `opened` + `ready_for_review` + label; levers 1–2 bring a busy month to ≈ $9.1 (≈ 76%).

Finding 4 (ROADMAP wording) kept, per the orchestrator.

**Review round 2 (2026-12-06), fixed:**

- S1: research 008's core-path list now includes pure utility packages, like ADR-0011.
- S2: the weekly rollback drill skips while a `release.yml` run is in progress or queued and retries at its next scheduled slot; `release.yml` waits for a running drill; neither shares a concurrency group (ADR-0011 → Previews, Rollback drill, task-12 follow-up; research 008 → Preview item 5, Rollback drill).
- N1: capacity waits (≤ 10 minutes of a 2-core runner, ≤ $0.06 each) noted under the Actions table and in Revisit if.
- N2: the `compat` trigger in ADR-0011 → "Which checks run where" now lists `room-core` (and `room-protocol`).

**Review round 3 (2026-12-06):**

- Rebased onto `main` with PRs #10 and #11. Conflicts resolved keeping both sides: `docs/adr/README.md` rows 0009, 0010, 0011, 0012, 0014 in order; ROADMAP A7 (main: "In review — ADR-0003 final draft (Proposed)"), A8 (this task), A9 (main: "In review — ADR-0012 Proposed").
- Sweep against the new base: `git grep -n "0011"` → `docs/adr/README.md` row, ROADMAP A8, task-11 pointer (all current). `git grep -n "task-8"` → new hits are ADR-0003 line 122 (task-8 follow-up: staging holds `main`'s tip, production the latest tag, previews for `try/*` draft PRs), ADR-0012 line 132 (Playwright MCP and Chrome DevTools MCP in the agent-testing procedure; already used there), task-21 (local dev environments belong to task-8; consistent), task-7 and task-18 notes (history). Other hits unchanged.
- ADR-0003 (final draft) check: no contradiction with the release flow (staging on every merge, production at the release tag). One gap fixed: ADR-0003 gives `try/*` draft PRs (label `do-not-merge`) a preview, while ADR-0011 skipped drafts; drafts now get a preview when labelled `preview` or `do-not-merge`. ADR-0011 → Environments (table, Branching), task-7 follow-up; research 008 → Preview item 1, Staging, Production, "Which checks run where" notes.
- Nits: the drill's skip condition now lists in progress, queued, waiting, pending everywhere; the task-12 follow-up says how `release.yml` waits (first step polls `gh run list --workflow rollback-drill.yml --status in_progress` until none) and gives the drill `timeout-minutes: 20`.

From ADR-0013 (Accepted 2026-12-06):
- Final environment hostnames under `game.snailz3.com`.
- There is no native 80 % Actions alert: ADR-0008's 80 % mark is checked by a monthly look at the usage page, and GitHub's included-usage email arrives at 90 % and 100 %. CI is not limited by the budget: if the allowance runs out, the owner makes the repository public or buys GitHub Pro.
- ADR-0011's follow-ups that name task-10 (production health watching, nonprod VM test windows in the cost report) go to task-12 when ADR-0011 is accepted.

### Owner's verdict and acceptance (2026-12-06)

- ADR-0011 **Accepted** with the recommendation for all six owner questions above (e2e P2; every check on; hostnames and delegated zones; probe game hidden in production; Playwright download domain in the Claude Code cloud environment once confirmed; 5-minute staging canary).
- **Owner change:** CI is not limited by budget; "flip the levers at 80%" is dropped as a cost rule. If the Actions allowance runs out, the owner makes the repository public or buys GitHub Pro; the levers stay as optional optimisations, off by default. This amends ADR-0008 (ADR-0011's Changes line; ADR-0008's status line now has `Amended by ADR-0011`).
- **Owner addition:** during development an agent verifies its change in a real environment (local stack or PR preview) wherever automated tests do not cover it. Recorded in ADR-0011 → "How agents test on a real environment"; the rule itself is in `docs/standards/ai-agents.md` → "Verifying a change" (task-11, PR #16).
- "On acceptance (same PR)" items done: `docs/GLOSSARY.md` (lineage adds `local` and `ci`; new entries **CI stack** and **probe game**), `docs/runbooks/release-and-rollback.md` (canary "e.g. 30 min" → "5 minutes on staging, ADR-0011"), `docs/standards/engineering.md` → Testing (points to ADR-0011 for where each level runs).
- **Follow-ups copied:** task-7 (flow, draft previews, `next` lineage), task-11 (core paths, thresholds, rule lists, pseudo-locale allowlist, flaky rule, review-only baseline; open PR #16 maps these to task-100–106, which are not on `main` yet), task-12 (the full list, plus the items ADR-0011 named for task-10: production health watching and the VM test windows in the cost report; task-10 closed with ADR-0013, whose Actions-usage check already says CI is not limited by budget). The task-9 follow-ups: Playwright MCP / Chrome DevTools MCP and read-only log access are answered by ADR-0012 (accepted in the same PR); the setup command per agent platform and the Playwright download domain moved to task-12, because task-9 closes.
- ADR-0013's follow-ups for task-8 (above): the hostnames are final in ADR-0011 (owner, 2026-12-06); "CI levers keyed to ADR-0008's 80 %" is answered by the owner change: the levers are optional optimisations, off by default, not keyed to any usage mark. Recorded as a full amendment (review r1): ADR-0011's Changes line names ADR-0013, ADR-0013's status line has `Amended by ADR-0011`, its task-8 follow-up line is reworded, and the `docs/adr/README.md` row says "Accepted; amended by 0011".
- ADR-0012's follow-up for task-8 (Playwright MCP and Chrome DevTools MCP in the agent-testing procedure) is already in ADR-0011 → "How agents test on a real environment", step 3.

**Docs sweep (acceptance PR, 2026-12-06):**

- `git grep -n -E "0011|0012|0014" | grep -i proposed` (living docs): fixed `README.md` ("proposed in ADR-0012" → "chosen in"), `AGENTS.md` (`.mcp.json` line), task-11 Notes; the rest are task-8/9/18 history lines.
- `git grep -n -i -E "80 ?%|lever|once per PR"`: fixed task-24's criterion (compares with the allowance instead of the 80 % line); ADR-0008 lines 83, 151, 161 are accepted text, covered by its new `Amended by` line; research 004/008 are history.
- `git grep -n "30 min"`: runbook fixed; task-50's idle timeout is unrelated.
- `git grep -n "task-8-environments-testing"`: links updated to `backlog/completed/` (ROADMAP A8).
- ROADMAP A8 → "Done — ADR-0011 Accepted"; `docs/adr/README.md` rows 0008 (amended by 0011) and 0011 (Accepted).

**Review r1 fixes (2026-12-06):** ADR-0013 amended by ADR-0011 (status line, task-8 follow-up line 153, README row, ADR-0011 Changes line); ADR-0008's amendment now says the 80 % Revisit-if mark stays as an early look and only the "e2e once per PR first" precondition is dropped; task-11 notes updated for ADR-0012; word-game settings carried into task-91 and task-92; nits in task-12, task-24, task-62, task-71, ADR-0014.

**Docs sweep re-run (review r1):**

- `git grep -n -i -E "(ADR-?0011|ADR-?0012|ADR-?0014)[^.|]{0,40}Proposed|Proposed[^.|]{0,20}(ADR-?0011|ADR-?0012|ADR-?0014)"` (living docs): remaining hits are task-11's work log (lines 45, 53, 93, each now annotated with the acceptance), task-12 line 57 and ROADMAP A11 (both name ADR-0011 as Accepted and only ADR-0010 as Proposed), and `engineering.md` rule 91's example. None stale.
- `git grep -n -E "80 ?%"` (living docs): ADR-0008 lines 3 (amendment), 151 and 161 (accepted text, covered by the amendment); ADR-0011 lines 6 and 272 (the change itself); ADR-0013 lines 81, 153 and 177 (usage signals, consistent with the amendment). No rule keys the CI levers to a usage mark any more.
