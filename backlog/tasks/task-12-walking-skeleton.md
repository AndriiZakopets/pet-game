---
id: task-12
title: Bootstrap the repository and ship a walking skeleton
status: To Do
phase: B
labels: [bootstrap, epic]
dependencies: [task-1, task-2, task-3, task-20, task-4, task-5, task-6, task-7, task-8, task-9, task-10, task-11]
created: 2026-12-05
---

## Goal

Prove the whole foundation end to end with the smallest possible product: a room where two players' squares can jump on each other, shipped through every environment.

This is an epic: split it into focused tasks before starting.

## Deliverables

- Monorepo skeleton with tooling, CI, IaC, environments
- Platform shell page (uk/en switcher, accessible) → create room → join by code → two squares playing
- Release pipeline with canary and rollback

## Acceptance criteria

- [ ] PR → preview → staging → production flow works with no manual steps.
- [ ] Deploy-during-game test passes: bots keep playing in a room while a new version is released.
- [ ] Locale switch, keyboard-only flow and axe checks pass in e2e.
- [ ] Monthly cost of the running setup measured and within budget.

## Notes

From task-13 (ADR-0017): the room is created on the standard pool (Cloud Run) and handed off to the realtime pool (a VM, WebRTC DataChannel with WebSocket fallback) when the game starts. The platformer runs on UDP from the start, so both pools and the start hand-off are part of the skeleton. Identity is bound to the browser (`playerId` + `identityToken` in `localStorage`). Package layout from ADR-0017: `room-core`, `room-protocol`, `game-contract`, `sync-event`, `sync-realtime`, `transport-ws`, `transport-webrtc`, `apps/room-server`, `apps/web`, `games/<id>/{core,client,definition}`.

Prototype cleanup (ADR-0005, ADR-0006): delete `prototypes/stack-spike/` once the real skeleton replaces it. Delete or archive `prototypes/netcode/` only after task-15 is done or dropped, since task-15 builds on it.

From ADR-0008 (Accepted), for task-12:

- Write `ci.yml` (always runs; jobs skipped with `if:`; `affected` → `checks` → `mutation` → `e2e` → `preview`; `cancel-in-progress`; light jobs on a 1-core runner) and `release.yml` (build affected images once, staging, smoke, promote the same digest; refuse commits that are not a green PR merge; alarm on non-PR commits to `main`).
- Turborepo cache and Stryker's incremental file in the Actions cache (ADR-0006 follow-ups).
- Turn on "require SHA-pinned actions" with the first workflow. Read-only default `GITHUB_TOKEN` and delete-branch-on-merge are already set (2026-12-05).
- Check how `--affected` treats lockfile and root-config changes, and the 1-core runner label.
- Optionally move `.githooks/` into the chosen hook runner (same rules; enabled by `pnpm install`).

From ADR-0007 (Accepted 2026-12-06): `packages/room-server` plus `apps/room-server-standard` and `apps/room-server-realtime` replace `apps/room-server`; each game splits into `games/<id>/{core,client,manifest,definition}`. Follow-ups for this task:
  - `infra/` with OpenTofu (GCS backend, state encryption), including `infra/bootstrap/` (projects, billing link, budget alert, state bucket, workload identity pool `github`, provider `github-actions`, `deploy-preview` / `deploy-release`) applied once by the owner;
  - the VM supervisor (one container per wanted build plus `candidate`, removes drained empty containers, idle stop after 15 minutes), Caddy routing `/b/<build>/`, the A record upsert at boot and the certificate kept on disk (see `prototypes/deploy-spike/deploy/vm-startup.sh`);
  - the realtime VM is started when a realtime lobby is created; Starting waits (timeout 90 s) only if it is not ready at game start;
  - the drain loop (manifest poll every 30 s), the manifests, the `preview` job and `release.yml` per ADR-0007; release order: deploy dark → write the manifest → move traffic;
  - health path `/health` (Cloud Run reserves `/healthz`); revisions know their own deterministic tag URL;
  - capacity limits per pool (realtime: 4 rooms of 8 players per t2d-standard-1) and the lobby's localized "all game servers are busy" state;
  - carrying web assets forward (last 3 releases);
  - check the CEL `deploy_role` mapping;
  - measure delta-snapshot egress against the wire-size budget (`engineering.md` → Netcode: ≤ 0.5 GB per 8-player room-hour);
  - multiple room processes per build if a VM needs more than about four 8-player rooms;
  - delete `prototypes/deploy-spike/` once the real room servers and pipelines exist.

From task-11 (2026-12-06; rests on ADR-0010 and ADR-0011, both Accepted 2026-12-06): the checks and agent tooling the standards name are specified as Phase B tasks under this epic: task-100 (lint config), task-101 (coverage and mutation gates), task-102 (docs drift checks), task-103 (commit and PR checks, hook runner), task-104 (size budgets), task-105 (Phase B agent hooks, `tdd-core`), task-106 (i18n and accessibility checks). AGENTS.md → Commands gets the real commands as they land.

From ADR-0013 (Accepted 2026-12-06):
  - `infra/bootstrap/`: budgets `infra-total` (G = C − GitHub spend = $10), `prod` ($7), `nonprod` ($1.50), thresholds 50/90/100 % actual (+ 100 % forecast on `infra-total`), Pub/Sub topic `budget-alerts`; Cloud Run spend-cap budgets ($1 prod, $0.50 nonprod); CPU quota 4 vCPUs prod / 2 nonprod in `europe-central2`;
  - the guard function (Cloud Run function in prod, idempotent): cost brake (`ops/brake`) at each project budget, lifted only by the owner; kill switch (detach billing from both projects) at G, built with `SIMULATE_DEACTIVATION` on and tested in nonprod before it is armed, with the narrowest role that can unlink billing;
  - logging: `_Default` exclusion for Cloud Run request logs except `status >= 500` and failed upgrades, 30-day retention, Docker `gcplogs` on the VM; no log line per tick or message;
  - custom metrics (labels `env`, `pool`, `build`, `game` only, ≤ 150 MiB/month), dashboards (egress, billable instance time, VM hours, busy counts), ≤ 3 alert metric references (tick p99, uptime of web and `/health`);
  - Error Reporting: server errors with stacks; `/api/client-errors` (≤ 4 KB, sampled, rate-limited, no IP);
  - VM-hour cap (80 h prod / 12 h nonprod; "busy" and wind-down from cap − 0.75 h) and egress guard (160 / 20 GiB) in the standard pool and supervisor, counters `ops/vm-hours-<yyyy-mm>`, `ops/egress-<yyyy-mm>`;
  - supervisor: `cert_days_left` at boot, `ERROR` on renewal failure;
  - hardening: CSP, HSTS, `nosniff`, `no-referrer`, `frame-ancestors 'none'` in `firebase.json`; CORS and WebSocket `Origin` allowlists; VM firewall 80/tcp, 443/tcp, 40000–40099/udp, SSH via IAP with OS Login; per-workload service accounts; CAA records in the Cloud DNS zones; confirm Firebase Hosting sets no cookies.
  - Pending homes from Proposed ADRs that named task-10 (now Done): production health watching after promotion (ADR-0011), the nonprod VM's test windows in the cost dashboard (ADR-0011), and Google MCP / log-read usage against free quotas on the dashboard (ADR-0012) land here (confirmed below).

From ADR-0011 (Accepted 2026-12-06, task-8):
  - commands `pnpm run setup`, `pnpm dev`, `pnpm verify`, `pnpm test:release`, `pnpm e2e --target`, `pnpm bots`, `pnpm env:urls`;
  - the optional Dev Container;
  - `games/probe` (`probe-event`, `probe-realtime`), deployed to every environment including production, hidden from the catalog by a manifest flag;
  - the `tests/release` harness (Forms A and B, rollback drill);
  - golden fixtures and their generation;
  - the `compat` job;
  - the preview comment, the capacity retry and the staging room reservation in nonprod, the `preview-pr-<n>` and release concurrency groups, the rollback drill as its own workflow `rollback-drill.yml` with `timeout-minutes: 20`, whose first step skips the drill while a `release.yml` run is in progress, queued, waiting or pending; `release.yml`'s first step polls `gh run list --workflow rollback-drill.yml --status in_progress` until none is running (bounded by the drill's 20-minute timeout), so it waits and never cancels; and PR-close cleanup;
  - log and trace artifacts (3-day retention);
  - the staging e2e job with WebKit dependencies (`--with-deps` or the pinned Playwright image, whichever is faster);
  - the hostnames `game.snailz3.com` and `staging.game.snailz3.com` (the owner adds the Cloudflare records) and the delegated Cloud DNS zones `prod.game.snailz3.com` / `nonprod.game.snailz3.com`;
  - every check starts on (owner, 2026-12-06: CI is not limited by budget); the optional CI optimisation variables (e2e once per PR, Firefox/WebKit weekly, `compat` only in `release.yml`) exist but are off by default;
  - staging canary 5 minutes (the runbook already says so);
  - the items ADR-0011 named for task-10 are the pending homes listed above under ADR-0013 (production health watching after promotion; the nonprod VM's test windows in the cost dashboard), now confirmed;
  - moved here from task-9 (closed by ADR-0012): `pnpm run setup` as the setup command in each agent platform (Claude Code cloud environment's setup script, Dev Container, CI), and the Claude Code cloud environment's network allowlist gets Playwright's browser download domain once it is confirmed (owner, 2026-12-06).

From ADR-0012 (Accepted 2026-12-06, task-9; the owner merges every PR, no merge bot):
  - in `infra/bootstrap/`: the `agent-reader` service accounts in both projects with ADR-0012's roles, `roles/iam.serviceAccountTokenCreator` for the agent Google account, the deny policy on non-read-only MCP tools, and enabling the remote MCP endpoints; applied by the owner;
  - owner action: create the dedicated agent Google account (it can only impersonate the `agent-reader` service accounts); the owner's own Google account is not left logged in on the agent machine;
  - check whether enabling a remote MCP server needs more than `gcloud services enable`; the exact name of the MCP tool-call permission in deny policies; how Claude Code authenticates to Google's remote servers (a pre-registered OAuth client or a `headersHelper` that mints an impersonated access token for `agent-reader`); then add those servers to `.mcp.json`;
  - check that `npx` stdio servers start from `.mcp.json` on Windows without a `cmd /c` wrapper;
  - move `@playwright/mcp` and `chrome-devtools-mcp` into root `devDependencies` under the pnpm lockfile and start them from there (e.g. `pnpm exec`);
  - `release.yml` accepts `workflow_dispatch` on `main`; confirm the `deploy_role = release` mapping holds for a dispatch;
  - ADR-0012's item for task-10 (Google MCP and log-read usage against free quotas on the dashboard) is the pending home listed above under ADR-0013, now confirmed;
  - deferred, not planned (owner, 2026-12-06): `automerge.yml`, the merge bot; merge gating stays the local git hooks only;
  - owner wish (2026-12-06), "connect more free tools for maximum quality": evaluate more free MCP servers and agent skills for development, for example the GitHub MCP server's `projects` toolset and Google Cloud's agent skills. Record publisher, maintenance, auth, permissions and cost for each; every server or skill adopted needs its own amendment of ADR-0012. (Kept here rather than as a new task, because the next free task number on `main`, task-100, is taken by open PR #16.)

From ADR-0003 (Accepted 2026-12-06):
- release-please config (root component, `0.1.0`, minor bump for breaking changes before 1.0), `release.yml` split by job inside the one push-to-`main` run (release-please runs there; when the push is a Release PR merge its `release_created` output is `true` and a promote job promotes the staged digests to production, still `release.yml` on `refs/heads/main`, so ADR-0008's production identity binding holds; a release event is not used, because releases made with the default token start no workflow and would run on `refs/tags/vX.Y.Z`); release-please's own files (`CHANGELOG.md`, `.release-please-manifest.json`, `release-please-config.json`, the root `package.json` version) do not mark anything affected, so the Release PR commit skips build and staging, and promotion uses the staging release manifest as of the previous commit; the promote check (on the Release PR's push run and on a `workflow_dispatch` retry alike) passes only when the staging release manifest's commit is the tag commit or the tag's parent and the `release.yml` staging jobs (deploy, smoke, canary) of the run that wrote that manifest succeeded; it then promotes exactly that manifest generation, and otherwise fails loudly and promotes nothing; one concurrency group on `main` with `cancel-in-progress: false` (or `queue: max`); a dropped pending staging run is caught up by the next run, whose affected set is computed against the commit in the staging manifest; a failed promotion is retried with `workflow_dispatch` of `release.yml` on `main` once staging is green at the tag commit or its parent; if staging moved past the tag, the release goes out with the next Release PR (patch); release gate handling of Release PR commits, `pr-title` and `do-not-merge` checks, `CHANGELOG.md`. Full text: ADR-0003 → Follow-ups.
- Its task-8 follow-up lands here (task-8 is Done): staging holds `main`'s tip continuously and production the latest tag; previews for `try/*` draft PRs (labelled `do-not-merge`, ADR-0011's preview rule).

From ADR-0009 (Accepted 2026-12-06):
- After task-107, task-12 is a `Task` under the Bootstrap epic (not the epic itself); task-100…106 are its siblings, each blocked by task-12.
- Evaluate Google's official `google/skills` (gcloud skill) when the Google Cloud agent setup from ADR-0012 lands (owner, 2026-12-06: evaluate it here); ADR-0012's `issues` toolset already covers sub-issues, types and fields, and `projects` stays off for agents.

From ADR-0010 (Accepted 2026-12-06):
- Implement the Phase B rows of ADR-0010 section 4 (task-100…106); write `tdd-core` with the real commands (task-105); move the `main` guard and the new `commit-msg` and `pre-commit` hooks into the hook runner (task-103). Its task-9 follow-up (`PreToolUse` block on infrastructure writes outside CI) is tracked in task-105 Notes (task-9 is Done).
