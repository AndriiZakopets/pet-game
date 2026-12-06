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

From task-11 (2026-12-06; rests on ADR-0010 and ADR-0011, both Proposed): the checks and agent tooling the standards name are specified as Phase B tasks under this epic: task-100 (lint config), task-101 (coverage and mutation gates), task-102 (docs drift checks), task-103 (commit and PR checks, hook runner), task-104 (size budgets), task-105 (Phase B agent hooks, `tdd-core`), task-106 (i18n and accessibility checks). AGENTS.md → Commands gets the real commands as they land.

From ADR-0013 (Accepted 2026-12-06):
  - `infra/bootstrap/`: budgets `infra-total` (G = C − GitHub spend = $10), `prod` ($7), `nonprod` ($1.50), thresholds 50/90/100 % actual (+ 100 % forecast on `infra-total`), Pub/Sub topic `budget-alerts`; Cloud Run spend-cap budgets ($1 prod, $0.50 nonprod); CPU quota 4 vCPUs prod / 2 nonprod in `europe-central2`;
  - the guard function (Cloud Run function in prod, idempotent): cost brake (`ops/brake`) at each project budget, lifted only by the owner; kill switch (detach billing from both projects) at G, built with `SIMULATE_DEACTIVATION` on and tested in nonprod before it is armed, with the narrowest role that can unlink billing;
  - logging: `_Default` exclusion for Cloud Run request logs except `status >= 500` and failed upgrades, 30-day retention, Docker `gcplogs` on the VM; no log line per tick or message;
  - custom metrics (labels `env`, `pool`, `build`, `game` only, ≤ 150 MiB/month), dashboards (egress, billable instance time, VM hours, busy counts), ≤ 3 alert metric references (tick p99, uptime of web and `/health`);
  - Error Reporting: server errors with stacks; `/api/client-errors` (≤ 4 KB, sampled, rate-limited, no IP);
  - VM-hour cap (80 h prod / 12 h nonprod; "busy" and wind-down from cap − 0.75 h) and egress guard (160 / 20 GiB) in the standard pool and supervisor, counters `ops/vm-hours-<yyyy-mm>`, `ops/egress-<yyyy-mm>`;
  - supervisor: `cert_days_left` at boot, `ERROR` on renewal failure;
  - hardening: CSP, HSTS, `nosniff`, `no-referrer`, `frame-ancestors 'none'` in `firebase.json`; CORS and WebSocket `Origin` allowlists; VM firewall 80/tcp, 443/tcp, 40000–40099/udp, SSH via IAP with OS Login; per-workload service accounts; CAA records in the Cloud DNS zones; confirm Firebase Hosting sets no cookies.
  - Pending homes from Proposed ADRs that named task-10 (now Done): production health watching after promotion (ADR-0011), the nonprod VM's test windows in the cost dashboard (ADR-0011), and Google MCP / log-read usage against free quotas on the dashboard (ADR-0012) land here when those ADRs are accepted.
