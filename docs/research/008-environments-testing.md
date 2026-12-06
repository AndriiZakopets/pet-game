# 008: Environments and the testing strategy

- Task: task-8
- Date: 2026-12-06
- Outcome: [ADR-0011](../adr/0011-environments-testing.md) **Proposed**

## Question

Which environments exist and how does each come and go? How does every change get verified, by people and by AI agents, on a real environment before it reaches players? Concretely:

- **local, preview, staging and production**: for each, its purpose, how it is created and destroyed, its data, URLs, cost, and who or what can deploy to it;
- **local development** on the owner's Windows PC and in cloud agent sandboxes (Dev Containers evaluated);
- **per-PR previews**: confirm or refine ADR-0007's mechanism (Firebase Hosting preview channels, tagged Cloud Run revisions, the shared nonprod VM) and its cost;
- **agents testing on a real environment**: browser automation (Playwright MCP, Chrome DevTools MCP), headless bot players, reading logs;
- the **deploy-during-game test** and the **protocol N-1 compatibility test**;
- **accessibility (axe) and i18n checks** (missing keys, pseudo-locale) in the pipeline;
- the follow-ups handed to this task:
  - ADR-0006: Playwright WebKit system dependencies on Linux CI;
  - ADR-0008: the e2e scope per PR;
  - ADR-0007: confirm the two projects and the lineage naming; e2e on preview channels; environment hostnames under `game.snailz3.com`.

Task-11 builds on this decision right away, so the report states concrete test levels, tools, coverage and mutation scope, and which checks run where.

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| ≤ $30/month in total; infrastructure ≈ $0–10 | VISION | No always-on test environment. CI must stay inside GitHub Free's $12 Actions allowance, which stops instead of billing (ADR-0008). |
| Live sessions survive releases | `live-compatibility.md` | Automated tests must prove it on every release: deploy while bots play, N-1 protocol, N reads N+1 snapshots, the rollback drill. |
| Server is authoritative; every user-facing string is localized; UI is WCAG 2.2 AA | AGENTS.md, standards | The pipeline checks hostile input, missing keys, hard-coded strings and axe violations. |
| Functional core, imperative shell; everything tested, core exhaustively | ADR-0014, `engineering.md` | Unit, property and mutation tests on the core; the shell through integration and e2e tests, not mocks. |
| Stack | ADR-0006 | Vitest 5, fast-check 4, StrykerJS 10, Playwright with `@axe-core/playwright` in three browsers, Node bot scripts, FormatJS. |
| Runtime and release mechanism | ADR-0007 | Two projects (`…-nonprod`, `…-prod`); lineages `production`, `staging`, `pr-<n>`; one release manifest per lineage; Firebase Hosting, Cloud Run with revision tags, one on-demand realtime VM per project; Firestore room records. |
| CI | ADR-0008 | GitHub Actions only; `ci.yml` (`affected` → `checks` → `mutation` → `e2e` → `preview`) and `release.yml`; e2e only when `web` or a game client is affected and the PR is not a draft. |
| Production changes only through CI/CD | AGENTS.md | Agents never deploy by hand; preview and staging are their real environments. |
| The owner develops on Windows; agents also run in cloud sandboxes | task-8 | Every command must work natively on Windows and on Linux without Docker. |

## Facts

All accessed 2026-12-06. Source keys refer to "Sources".

### Local tooling

- **Dev Containers** are an open specification: a `devcontainer.json` "deterministically creates containers" and can add reusable Features [devcontainer-spec], [devcontainer-features]. GitHub Codespaces reads the same file [codespaces-features].
- **Docker Desktop** is free for personal use and for small businesses (fewer than 250 employees and under $10 million revenue); otherwise it needs a paid seat. Docker Engine and the CLI are free on their own (for example inside WSL 2) [docker-license].
- **GitHub Codespaces** for personal accounts: 120 core-hours and 15 GB-month of storage free per month on Free (about 60 hours on a 2-core machine); usage beyond that bills the personal account [codespaces-billing]. Not in the budget; listed for completeness.
- **Claude Code on the web** runs each session in a cloud environment with a Bash **setup script** that runs before the session starts. The default network level is **Trusted**: package registries and allowlisted domains only [claude-cloud-env]. **Unverified:** whether Playwright's browser download host is on that allowlist.
- **node-datachannel** (WebRTC for the realtime server) ships prebuilt binaries for Windows x86/x64, Linux and macOS (N-API) [node-datachannel]. So the realtime room server runs natively on Windows. **Unverified** for the exact version task-12 pins.
- **Firebase Local Emulator Suite** needs a JDK (11 or higher documented); the Firestore emulator page says it will soon require **Java 21** [firebase-emulator]. Java is the only non-Node dependency anywhere in the plan.

### Browser automation and agent tools

- **Playwright** runs Chromium, Firefox and WebKit. On Linux, `npx playwright install --with-deps` installs the browsers **and** their system libraries; the official image `mcr.microsoft.com/playwright` already contains both and is tagged per Playwright version [playwright-docker]. WebKit is the one that fails without `--with-deps` (ADR-0006 follow-up).
- **`@axe-core/playwright`** provides `AxeBuilder` with `withTags([...])`; WCAG 2.2 AA needs the cumulative tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` [axe-playwright], [axe-api]. Playwright documents it as its accessibility-testing approach [playwright-a11y].
- **Playwright MCP** (`microsoft/playwright-mcp`, npm `@playwright/mcp`) drives a browser through accessibility snapshots rather than screenshots; it is actively released (v0.0.8x in late 2026). Its README now points coding agents to the **Playwright CLI with skills** for most work and keeps MCP for flows that need persistent browser state [playwright-mcp].
- **Chrome DevTools MCP** (`ChromeDevTools/chrome-devtools-mcp`, Google) exposes DevTools to agents: console, network, performance traces. Public preview since 2025-09-23; needs Node 20.19+ and Chrome [chrome-devtools-mcp].

### Tests

- **StrykerJS incremental mode** stores the previous result in an incremental file and re-tests only changed mutants; `--force` re-runs all. It tracks changes to source and test files; with the Vitest runner, test locations are reported in full, so a changed test re-runs the mutants it covers. Changes it does not see include configuration, dependency versions, files the tests read (fixtures) and static mutants, so a periodic `--force` run is still needed. `thresholds.break` makes the run exit 1 below the score (default: never) [stryker-incremental], [stryker-config].
- **GitHub Actions `concurrency`** keeps at most one running and one pending job or run per group. A newer pending job cancels the older pending one even with `cancel-in-progress: false` [gh-concurrency]. A concurrency group is therefore not a queue: with three or more contenders the middle ones are dropped silently.
- **Vitest coverage** (V8 provider) supports per-glob `thresholds` that fail the run [vitest-coverage].
- **Playwright `webServer`** starts the app under test before the run and waits for a URL [playwright-webserver].
- **FormatJS CLI**: `formatjs verify` checks missing and extra keys and structural equality between locales; `formatjs compile --pseudo-locale <id>` builds a pseudo catalog. The ids include `xx-LS` (lengthened) and `en-XA` (accented, bracketed) [formatjs-cli].

### Hosting facts for previews

- **Firebase Hosting preview channels** expire 7 days after creation by default (up to 30 days), auto-extend when redeployed near expiry, and are deleted with `hosting:channel:delete` [firebase-channels]. No per-site channel count limit was found (**unverified**). Whether a custom domain can serve a preview channel: **unverified**; this report assumes previews use their generated `web.app` URLs.
- **Cloud Run revision tags** give a no-traffic revision its own URL (ADR-0007; verified in task-20).
- **Cloud Run custom domain mapping** is not available in every region; **unverified** for `europe-central2`. The plan does not need it: rooms are pinned to `run.app` tag URLs anyway (ADR-0007), and the web app reads its API URL from `config.json`.

### CI

- GitHub Free: $12 of Actions compute per month (Linux 2-core $0.006/min, Linux 1-core $0.002/min), each job rounded up to a whole minute; 500 MB of artifact and package storage on private repositories (ADR-0008, research 004).
- **GitHub-hosted runner location** is not selectable (**unverified**; mostly in the US). From the US to Warsaw is roughly 100–130 ms round trip (**unverified**), above ADR-0005's 100 ms input-delay cap. Bot assertions on preview and staging therefore check correctness and continuity, never feel or latency.

## Environments

### Options

**E1. ADR-0007's four environments as they are** (local, `pr-<n>` previews, `staging`, `production`; previews and staging share the nonprod project).

- Fit: already accepted for the runtime; every environment except production costs about $0.5/month in total, idle.
- Risk: previews and staging share one realtime VM (capacity 4 rooms) and one Firestore database.

**E2. No staging: previews, then production.**

- Saves nothing measurable (nonprod stays for previews) and loses the place where a release is rehearsed with the exact digests before production (build once, promote). The deploy-during-game test would have to run on production. Rejected.

**E3. Isolated preview projects (one Google Cloud project per PR).**

- Full isolation, but each project needs IaC apply time (minutes), a Firestore database, its own VM or none, and cleanup. It breaks Firestore's one-free-database-per-project budget and multiplies everything ADR-0007 keeps shared. Rejected.

**E4. E1 plus an in-runner "CI stack"** (the same local stack the developer runs, started inside a GitHub runner with the Firestore emulator) for integration and release-simulation tests.

- Not an environment with a URL or a lineage in the cloud; it is the test harness for level 5–6 tests below. It makes the deploy-during-game and N-1 tests runnable on every PR without cloud resources.

**Recommendation: E1 + E4.** The table is in ADR-0011 → Environments; the details are below.

### Local

- **What runs:** `pnpm dev` starts `apps/web` (Vite), `apps/room-server-standard` and `apps/room-server-realtime` as plain Node processes on `localhost`. No Docker, no Java, no cloud credentials.
- **Adapters:** the `RoomStore` port uses its file adapter by default (as `prototypes/deploy-spike` did); the release manifest is a local file (`.local/manifests/local.json`, lineage `local`). `pnpm dev --store=emulator` switches to the Firestore emulator when Java 21 is installed.
- **Realtime on localhost:** WebRTC over loopback; `localhost` is a secure context, so no TLS and no Caddy are needed. Windows Firewall may ask once for the UDP range.
- **Data:** throwaway; delete `.local/`.
- **URLs:** `http://localhost:5173` (web), `http://localhost:8080` (standard pool), `http://localhost:8081` (realtime pool). Exact ports in task-12.
- **Cost:** $0. **Who:** anyone with a clone.

### Local development on Windows and in cloud sandboxes

| Option | Windows (owner) | Cloud agent sandboxes | Cost | Notes |
|---|---|---|---|---|
| **L1. Native toolchain** (Node 26, pnpm, cross-platform Node scripts) | Native; fastest file I/O; node-datachannel prebuilds exist | Same commands on Linux | $0 | Needs discipline: no Bash in `package.json` scripts, LF line endings (`.gitattributes` already forces LF). |
| **L2. WSL 2 Ubuntu** | Linux parity with CI | n/a | $0 | Files must live in the WSL file system for speed; browsers in WSL need WSLg or headless. A personal choice, not a project requirement. |
| **L3. Dev Container** (`.devcontainer/devcontainer.json`) | Needs Docker Desktop (free for personal use) or Docker Engine in WSL 2 | Codespaces and some agent platforms read it; Claude Code's cloud sandboxes use their own setup script instead | $0 locally | Reproducible Linux with browsers and Java preinstalled. Slower on Windows bind mounts. |
| **L4. Cloud dev environment** (Codespaces) | Browser or VS Code | Yes | 120 core-hours free, then billed | Billing risk on the owner's personal account; not needed. |

**Recommendation:** L1 is the supported path, and one idempotent **setup script** is the single entry point everywhere:

- `pnpm run setup` (a Node script, task-12) checks the Node version, runs `pnpm install --frozen-lockfile`, installs Playwright browsers (Chromium by default; all three with `--all`; `--with-deps` on Linux when it has root), and writes `.local/` config.
- **Claude Code cloud environment:** its setup script is `pnpm run setup`. Open question: allow Playwright's browser download domain in that environment's network level, or fall back to a preinstalled Chromium (unverified which is available).
- **Other agent platforms** (Codex cloud, GitHub Copilot's `copilot-setup-steps.yml`) call the same command (unverified for each platform's specifics; task-9).
- **L3 as an optional extra:** one thin `devcontainer.json` (Node 26 base image, Java 21 Feature, `postCreateCommand: pnpm run setup -- --all`). It also documents the Linux toolchain exactly. It is never required.

### Preview `pr-<n>` (ADR-0007, refined)

ADR-0007's mechanism is **confirmed**, with these refinements:

1. **When:** the `preview` job runs for a ready PR that affects a deployable, on every push. Draft PRs get no preview (ADR-0008's e2e rule, extended to previews to save CI minutes) unless labelled `preview`, or `do-not-merge` (ADR-0003's `try/*` integration PRs, which need a preview to test topics together). Agents work against the local stack until they mark the PR ready or add the label.
2. **What is deployed:** only affected deployables (ADR-0007):
   - `web`: `firebase hosting:channel:deploy pr-<n> --expires 7d` on the nonprod site, with a `config.json` pointing at the PR's server entries.
   - `room-server-standard`: `gcloud run deploy room-standard --no-traffic --tag pr-<n>`. The tag moves to the new revision on every push. Existing sockets stay on the old revision; reconnects land on the new one and recover through the room record (ADR-0007's claim path). Previews give no drain guarantee: preview rooms are test rooms.
   - `room-server-realtime`: the image is written to `manifests/pr-<n>.json`; the shared nonprod VM runs it as one more container when a preview realtime lobby is created.
   - Unaffected deployables use staging's entries.
3. **Data:** synthetic only (bots, agents, the owner). Firestore `lineages/pr-<n>/rooms/*` in the nonprod `(default)` database, with the 24-hour TTL. Production data is never copied down (GDPR, `security-privacy.md`).
4. **URLs:** web at the channel's generated URL (`https://<nonprod-site>--pr-<n>-<hash>.web.app`); standard pool at `https://pr-<n>---room-standard-<project number>.europe-central2.run.app`; realtime at `https://rt.<nonprod zone>/b/<build>/`. The `preview` job posts them in one PR comment that it updates on each push, and writes them to the job summary.
5. **Shared VM capacity:** staging and every preview share 4 realtime rooms. Each automated realtime test uses at most one room of at most 8 bots. An Actions `concurrency` group cannot serialise these tests: it keeps one running and one pending job, and a newer pending job cancels the older one [gh-concurrency], so with three contenders a test (or a staging release) would vanish silently. Instead:
   - **The platform's own capacity check is the lock.** Creating a realtime room already checks free capacity (ADR-0007). A test that gets the "busy" answer retries with backoff for up to 10 minutes, then fails with a distinct `nonprod realtime capacity busy` error, reported as an infrastructure failure, not as a test failure.
   - **One room is reserved for staging.** Nonprod's capacity configuration gives `pr-*` lineages together at most 3 of the 4 rooms, so a preview test can never block a release.
   - **Concurrency groups only cancel superseded work:** `preview-pr-<n>` with `cancel-in-progress: true` (a new push replaces the old run of the same PR), and `release.yml` in its own group, never shared with previews.
   - **The rollback drill never competes with a release.** Both write staging's manifest and traffic and need staging's reserved realtime room, but the drill is not put in the release group (a pending drill would cancel a pending release). Instead the drill runs as its own scheduled workflow whose first step checks `gh run list --workflow release.yml` for runs that are `in_progress`, `queued`, `waiting` or `pending`; if there is one, it exits without doing anything and the next scheduled slot tries again (it is scheduled several times a week and exits early once a drill has passed that week). `release.yml` in turn waits (never cancels) while a drill run is in progress, which lasts about 10 minutes.
6. **Realtime only when relevant:** the preview e2e run starts a realtime game only when the realtime deployable, the `sync-realtime` kit, `transport-webrtc` or a realtime game's `client`/`definition` is affected. Otherwise it tests the standard pool only, and the VM stays stopped.
7. **Destroyed:** on PR close (merged or not), a job deletes the channel, removes the `pr-<n>` tag, deletes `manifests/pr-<n>.json` and the `lineages/pr-<n>` documents. Missed cleanups expire anyway: the channel after 7 days, the images through the 7-day cleanup policy, the records through TTL.
8. **Who deploys:** only `ci.yml` on `pull_request` events, as `deploy-preview` (ADR-0007). Agents never deploy by hand.
9. **Cost:** $0 idle. When used: Cloud Run request time inside the free tier; the VM about $0.05 per hour while running, stopped after 15 idle minutes (ADR-0007). A realtime preview test therefore costs about $0.02 (one start plus the idle tail). See "Cost".

### Staging

- **Purpose:** the release rehearsal. `release.yml` deploys the exact digests that will go to production, then runs smoke, the deploy-during-game test, the canary and the slow e2e browsers. It is also where the weekly rollback drill runs.
- **Created by:** OpenTofu (`infra/envs/nonprod`), long-lived; it costs about $0.5/month idle together with previews (ADR-0007: the stopped VM's disk, images, buckets).
- **Data:** synthetic only; lineage `staging` in the nonprod Firestore; the probe game's bot rooms.
- **URLs (proposed):** web `https://staging.game.snailz3.com` (Firebase Hosting custom domain on the nonprod site's live channel); standard pool's main `run.app` URL in nonprod; realtime `rt.nonprod.game.snailz3.com`.
- **Who deploys:** only `release.yml`, on every squash merge to `main`, as `deploy-release`. The owner can trigger the rollback workflow by `workflow_dispatch`.
- **ADR-0003 interplay:** ADR-0003's final draft (Proposed) has staging hold `main`'s tip and production promoted from the staged digests when the release-please Release PR merges and tags a version; that matches this report. If the owner keeps a `next` branch instead (its option A), `next` would get its own lineage (`next`) in nonprod at $0 rather than taking over `staging`.

### Production

- **Purpose:** players. Lineage `production` in the prod project.
- **Created by:** OpenTofu (`infra/envs/prod`), long-lived.
- **Data:** real but minimal (nicknames, anonymous identities, room records deleted 24 hours after close; `security-privacy.md`).
- **URLs (proposed):** web `https://game.snailz3.com`; standard pool's main `run.app` URL in prod; realtime `rt.prod.game.snailz3.com`.
- **Who deploys:** only `release.yml`'s promote step when the Release PR merges and tags a version (ADR-0003), promoting digests that passed staging (PR-merged, green commits; ADR-0008's release gate), as `deploy-release`.
- **Cost:** ADR-0007's model (about $0.6 idle across both projects; usage-driven otherwise).

### Hostnames under `game.snailz3.com` (ADR-0007 follow-up)

Proposed scheme; final names in task-12, and the Cloudflare records are the owner's one-time action:

| Name | Where the record lives | Points at |
|---|---|---|
| `game.snailz3.com` | Cloudflare (owner, once) | Firebase Hosting, prod site, live channel |
| `staging.game.snailz3.com` | Cloudflare (owner, once) | Firebase Hosting, nonprod site, live channel |
| `prod.game.snailz3.com` | NS records in Cloudflare → Cloud DNS zone in prod | delegated zone |
| `nonprod.game.snailz3.com` | NS records in Cloudflare → Cloud DNS zone in nonprod | delegated zone |
| `rt.prod.game.snailz3.com`, `rt.nonprod.game.snailz3.com` | inside the delegated zones | the realtime VM (A record upserted at boot, ADR-0007) |

The web names stay in Cloudflare so that the delegated zones contain only what the VM's service account may change. API hostnames stay on `run.app`.

### Projects and lineages (ADR-0007 follow-up)

Confirmed as accepted: two projects (`…-nonprod` for staging and previews, `…-prod` for production); lineages `production`, `staging`, `pr-<n>`. Added: `local` (a manifest file on the developer's machine) and `ci` (the in-runner stack); neither touches the cloud. Project IDs are chosen by the owner in task-12's bootstrap.

## Test levels and tools

Levels follow `engineering.md` → Testing; tools follow ADR-0006.

| # | Level | Tool | Scope | Runs against |
|---|---|---|---|---|
| 1 | **Static** | oxfmt, oxlint `--type-aware` (incl. jsx-a11y and formatjs rules), `tsc -b`, `formatjs verify` | all code and catalogs | source |
| 2 | **Unit + property** | Vitest 5, fast-check 4 (`@fast-check/vitest`) | functional core and utilities, exhaustively; shell logic where pure | source |
| 3 | **Deterministic simulation** | Vitest: recorded input logs replayed, state hashes compared with golden files | each realtime game's `core`; `sync-realtime` | Node; the same replays in three browsers inside the e2e run (one page, cheap) |
| 4 | **Contract** | Vitest with golden fixtures | protocol messages and snapshots, current and every released version still accepted (N-1) | source |
| 5 | **Integration** | Vitest; shell with in-memory adapters, then the Firestore emulator for the Firestore `RoomStore` adapter and a manifest file | room servers, adapters, HTTP surface | CI stack |
| 6 | **Release simulation** (deploy-during-game, local form) and **live N-1 compatibility** | Node test harness: two builds as two processes, bots, file manifest, Firestore emulator | room servers, sync kits, protocol, game definitions | CI stack |
| 7 | **Bots** | Node bot CLI reusing our client, protocol and simulation packages; a *thin* mode (inputs and continuity checks, no client re-simulation) for cheap runners | any lineage by URL | CI stack, preview, staging, production smoke |
| 8 | **End-to-end** | Playwright, one browser context per player; `@axe-core/playwright`; keyboard-only walkthrough; locale and pseudo-locale passes | platform pages and game flows | preview (Chromium), staging (Firefox, WebKit), local |
| 9 | **Release** | `release.yml` with bots: deploy-during-game on staging, rollback drill | the release mechanism itself | staging |
| — | **Mutation** | StrykerJS 10 (vitest runner), incremental on PRs, full weekly | functional core | source |

### A probe game for platform tests

Platform tests must not depend on a real game's rules. Recommended: a tiny test-only game package `games/probe` with two variants, `probe-event` (standard pool, `sync-event`) and `probe-realtime` (realtime pool, `sync-realtime`). It has a configurable safe point (for example every 5 s), a counter and a state hash that bots check for continuity. It is deployed everywhere, including production, and hidden from the catalog (a manifest flag), so production smoke never touches real players' games. (Decided by agent, owner to confirm: it is a test fixture, reversible.)

### Coverage and mutation scope (proposal for task-11)

- **Core paths** (the scope of both gates): `packages/room-core`, `packages/room-protocol`, the pure parts of `packages/game-contract`, `packages/sync-event/src/core/**`, `packages/sync-realtime/src/core/**`, `games/*/core`, the pure codecs in `games/*/definition`, and pure utility packages (`packages/*-utils` or whatever task-12 names them), matching `engineering.md` → Testing 3 ("functional core and utilities"). Task-11 turns this into a glob list plus a lint rule that keeps these paths free of I/O.
- **Coverage (Vitest V8):** core paths at **100% lines, functions and statements, ≥ 95% branches** to start; an ignore comment is allowed only with a reason (`/* v8 ignore next -- <reason> */`), checked by lint. Shell code is measured and reported, not gated; it is covered by levels 5–8.
- **Mutation (StrykerJS):**
  - PRs: incremental, only when a core path is affected, scoped to the affected core packages; `thresholds.break: 80`, `high: 90`. The incremental file lives in the Actions cache (ADR-0008).
  - Incremental mode tracks source and test changes but not configuration, dependency upgrades, fixture files or static mutants [stryker-incremental], so the weekly full run uses `--force`, also with `break: 80`, and posts the score trend in the run summary.
  - Task-11 may raise the numbers once the first real packages exist.

## Deploy-during-game test

Purpose: prove `live-compatibility.md` rule 1 and the runbook's drain on every change that could break it. One harness, `tests/release` (task-12), runs in two forms.

### Form A: local (CI stack), on PRs

- **When:** in the `compat` job (see "Which checks run where") on non-draft PRs that affect a room server, a sync kit, `room-protocol`, `room-core`, a transport or a game `definition`. Also runnable locally: `pnpm test:release`.
- **Builds:** build A is the commit that `production.json` names for the affected room server (the live N-1); before the first production release, the merge base with `main`. Build B is the PR head. Each runs from its own `git worktree` with a cached `pnpm install`.
- **Setup:** Firestore emulator; a manifest file with lineage `ci`; both pools on localhost.
- **Script:**
  1. Manifest names A. 7 bots create and join one `probe-realtime` room (handed off from the standard pool at start, so the cross-pool hand-off is covered), and 4 bots one `probe-event` room.
  2. Start B (dark). Bots play for 10 s.
  3. Switch the manifest to B (the drain signal).
  4. An eighth bot joins the realtime room during the drain, so the room never exceeds 8 players (ADR-0007's capacity limit).
  5. Wait for both rooms to reach B (deadline 60 s), then play 10 s more.

### Form B: staging, on every release that contains a room server

- **When:** `release.yml`, between "deploy dark" and "promote". Bots start on staging's current N before the deploy, so the real staging release is the test, at no extra deploy cost.
- **Script:** the same steps as Form A, with the real manifest write and traffic move; realtime part only when the release contains `room-server-realtime` or a realtime game changed. Thin bots run on the runner.

### Assertions (both forms)

1. Every bot ends in the same room code, with the same `playerId` and seat.
2. Every disconnect is a server-initiated `migrate` (or, on Cloud Run, the connection cut), followed by a successful `resume`. Resume gap ≤ **1 s** in Form A and ≤ **2 s** in Form B (task-20 measured 146–390 ms for migrations and 771–915 ms for the 60-minute cut).
3. No lost state: the probe counter is continuous across the hand-off, and the state hash the source logged at the hand-off tick equals the hash the target restored.
4. Both rooms run on build B by the drain deadline (Form B: the configured drain deadline, at most 5 minutes with the probe's 5 s safe points).
5. After the manifest switch, no new room is created on A; the joiner during the drain got `migrating`, resolved again and joined.
6. No error-level log line with these rooms' `roomId` from either build (Form B reads them from Cloud Logging with the `deploy-release` identity's read access; Form A from the processes' stdout).

### Rollback drill (scheduled, staging)

Weekly: release the current staging digest again with the probe's fault-injection flag on (a `config.json` / environment setting that makes the canary's health check fail), assert that the pipeline rolls it back (runbook scenario B) and that bots playing during the drill on N keep assertions 1–3. No special build is needed. The drill (`rollback-drill.yml`, `timeout-minutes: 20`) skips while a `release.yml` run is in progress, queued, waiting or pending and retries at its next scheduled slot; `release.yml`'s first step polls `gh run list --workflow rollback-drill.yml --status in_progress` until no drill runs, so a release waits for a running drill and is never cancelled by it (see Preview item 5).

## Protocol N-1 compatibility test

Rule: a server accepts protocol and `gameProtocol` N and N-1; version N reads N+1's snapshots; the start hand-off snapshot (standard → realtime) follows N/N-1 because the pools release separately (`live-compatibility.md`, ADR-0007, ADR-0017).

"N-1" means **what is live in production** for that deployable, read from `production.json` (the `deploy-preview` identity has read access to both projects, ADR-0007). Before the first production release, the test uses the merge base with `main`.

### Layer 1: golden fixtures (every PR, `checks`, no cloud)

- `room-protocol` and each game's codec keep fixtures per **released** version: `fixtures/protocol/v<k>/*.bin` with a JSON description, and `fixtures/snapshot/v<k>/*.bin`. Released fixtures are immutable; a test fails if one changes.
- Tests: the current decoder accepts the N and N-1 message fixtures; the current encoder in N-1 mode reproduces the N-1 fixtures byte for byte; every released snapshot version decodes and migrates (`migrateSnapshot` chain) to the current one.
- A version bump without new fixtures fails the build (release tooling generates them; task-12).

### Layer 2: live old-against-new (non-draft PRs that touch protocol, snapshots, sync kits, room servers or game definitions; `compat` job)

Builds A (N-1) and B (PR head) as in the deploy-during-game Form A, in the same job:

1. **A client → B server:** an N-1 bot handshakes (`welcome` expected) and plays 30 s.
2. **B client → A server:** A accepts only its own version and the one before, so when B bumped the protocol the answer is `upgrade` or `reject`. Assert that the B client handles it as specified: no crash, no hang, a localized message. (Without a bump the answer is `welcome`.) This covers the "web released before servers" mistake that the release order prevents.
3. **Snapshots both ways:** A restores a snapshot written by B (rollback, rule "N reads N+1"); B restores one written by A (migration).
4. **Cross-pool start hand-off:** B standard → A realtime and A standard → B realtime.

The deploy-during-game Form A runs in the same job and reuses both builds, so the second checkout and install are paid once.

## Accessibility and i18n in the pipeline

### Accessibility

| Check | Where | Rule |
|---|---|---|
| oxlint jsx-a11y rules (the list is task-11's) | `checks` | errors fail |
| axe on every platform route × `uk`, `en` × light, dark (`emulateMedia`) | e2e, Chromium on preview; Firefox and WebKit on staging | `withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'])`; **zero violations**; no global rule disables; a single-element exclusion only with a backlog task id in the comment |
| Keyboard-only walkthrough: create room, join by code, switch language, start a probe game | e2e | only `keyboard.press`; the focused element is visible (non-`none` outline or a focus ring) at every step; no trap |
| Reflow: 320 CSS px width and 200% zoom | e2e | no horizontal page scroll, no clipped text containers |
| Reduced motion (`reducedMotion: 'reduce'`) | e2e | the app reports reduced motion (the setting is applied) |
| Game baseline (flashing, remapping, colorblind palettes) | review-only until task-11 defines automatable parts | — |

### i18n

| Check | Where | Rule |
|---|---|---|
| `formatjs verify --missing-keys --extra-keys --structural-equality` per package | `checks` | missing or extra keys fail |
| Unused keys: extracted ids vs catalog | `checks` | unused keys fail (`i18n.md`) |
| Lint: hard-coded JSX strings, plural rules (`eslint-plugin-formatjs` through oxlint JS plugins, ADR-0006) | `checks` | errors fail |
| Ukrainian plural coverage: every countable message rendered for 1, 2, 5, 11, 21 and 1.5 in `uk` | unit (Vitest) | all four categories present and rendered |
| **Pseudo-locales** `en-XA` (accented, bracketed) and `xx-LS` (lengthened), built with `formatjs compile --pseudo-locale` from `en` | dev and non-production builds only (`config.json` flag; never in production's switcher) | — |
| `en-XA` pass: each platform route; every visible text node carries the pseudo markers | e2e, Chromium | unmarked text = a hard-coded string, except an allowlist (nicknames, room codes, numbers) |
| `xx-LS` pass: each platform route | e2e, Chromium | no text overflow (`scrollWidth > clientWidth` on text containers), no horizontal scroll |
| Locale switch mid-lobby | e2e | `<html lang>` follows; room membership kept; choice persists after reload |

## How an agent tests on a real environment

1. **Find the URLs.** The PR comment from the `preview` job (and the job summary) lists the web channel, the standard tag URL and the realtime build path. `pnpm env:urls <lineage>` prints the same from the manifest (task-12).
2. **Repeatable checks first:** run the e2e suite or one spec against the preview: `pnpm e2e --target pr-<n> --grep <spec>`. Anything learned exploratively becomes a spec.
3. **Explore with a browser:**
   - **Playwright MCP** (or the Playwright CLI with skills, which its README now recommends for coding agents) for flows: accessibility-tree snapshots work headless in sandboxes, and the same selectors move into specs.
   - **Chrome DevTools MCP** for console errors, network and WebSocket frames, and performance traces (frame time with many players).
   - Which servers, versions and permissions agents get is task-9's decision.
4. **Play with bots:** `pnpm bots --target pr-<n> --game probe-realtime --players 8 --duration 60s` (or a real game id). Bots print a JSON summary (disconnects, resume gaps, continuity) that agents read.
5. **Read logs without cloud credentials.** The `e2e` and release jobs download the server log lines for their lineage and build (filtered by `env` and `build`, `engineering.md` → Observability) with their own identity and upload them as a run artifact together with Playwright traces (retention 3 days, to stay inside the 500 MB storage of a private repository). An agent reads them with `gh run download`. Direct log access for agents (Cloud Logging MCP or `gcloud logging read` with a read-only identity) is task-9's decision.
6. **Staging** is the second real environment: after merge, `release.yml`'s summary and artifacts show the same evidence for the exact production digests.

## Which checks run where

| Check | Local (`pnpm verify`) | pre-commit hook | PR, draft | PR, ready | Preview (`pr-<n>`) | Staging (`release.yml`) | Production (`release.yml`) | Weekly |
|---|---|---|---|---|---|---|---|---|
| Format, lint (staged files) | ✓ | ✓ | | | | | | |
| Static (lint, typecheck, `formatjs verify`, unused keys) | ✓ affected | | ✓ affected | ✓ affected | | | | |
| Unit, property, simulation replay, contract layer 1 | ✓ affected | | ✓ affected | ✓ affected | | | | |
| Coverage gate on core | ✓ | | ✓ | ✓ | | | | |
| Integration (Firestore emulator) | optional | | ✓ affected | ✓ affected | | | | |
| Mutation, incremental | optional | | | ✓ core affected | | | | full `--force` |
| `compat`: N-1 live + deploy-during-game Form A | `pnpm test:release` | | | ✓ server/protocol affected | | | | |
| Preview deploy | | | | ✓ deployable affected | — | | | |
| e2e Chromium: flows, axe, keyboard, locale, pseudo-locales, browser replay; bots smoke; log artifact | against local stack | | | ✓ web/client/server affected | runs here | | | |
| Deploy dark + bot smoke | | | | | | ✓ | ✓ (realtime only if the VM is running) | |
| Deploy-during-game Form B + canary (time-boxed bots) | | | | | | ✓ room server in release | | |
| e2e Firefox + WebKit (axe, flows) | optional | | | | | ✓ web/client in release | | |
| Web smoke + axe on the prepared release (`hosting:clone` target) | | | | | | | ✓ web in release | |
| Rollback drill | | | | | | | | ✓ staging |
| Dependency and secret scanning (`security-privacy.md`) | | | ✓ | ✓ | | | | ✓ |

Notes:

- **Draft PRs** run only the cheap jobs. An agent marks the PR ready (or labels it `preview`) when it wants a preview; `try/*` PRs labelled `do-not-merge` get one too (ADR-0003).
- **e2e scope per PR (ADR-0008 follow-up):** Chromium only, on every push of a ready PR that affects `web`, a game `client` or a room server, against the preview. Firefox and WebKit run on staging before production; a WebKit-only bug is caught before players see it, one stage later than Chromium bugs.
- **WebKit dependencies (ADR-0006 follow-up):** the staging e2e job runs `pnpm exec playwright install --with-deps firefox webkit`, or uses the `mcr.microsoft.com/playwright:v<version>-noble` container pinned to the lockfile's Playwright version. Task-12 picks whichever is faster with the cache.
- **Canary:** the runbook's example "30 min" is too long for runner minutes; staging's canary is **5 minutes** of bots on N+1 next to N. Production promotion uses the smoke and automatic rollback on health signals; how those signals are watched without a waiting runner is task-10's (for example an alert that dispatches the rollback workflow).
- **Flaky tests:** Playwright `retries: 1` in CI only; a test that passed on retry is reported as flaky in the summary and needs a task (`engineering.md` → Testing 5). Vitest has no retries. Every random test prints its seed.

## Cost

### Google Cloud

| Item | Monthly cost |
|---|---|
| Nonprod idle (staging + previews) | about $0.5 (ADR-0007, unchanged) |
| Preview and staging Cloud Run, Firestore, Hosting | $0 inside free tiers (shared with production; ADR-0007) |
| Nonprod VM for realtime tests: about 50 test windows a month (30 preview runs that touch realtime, 20 staging releases), each about 20 minutes with the idle tail, at about $0.05/hour | ≈ $0.8 worst case; less when windows overlap |
| Weekly rollback drill (realtime part) | ≈ $0.1 |
| Egress of bots (thin bots, small messages) | inside the 200 GiB Standard-tier allowance |
| **Total added by this strategy** | **≈ $0–1/month** |

No resource is created by this task. Every paid item above already exists in ADR-0007's plan; this strategy only uses them.

### GitHub Actions (allowance $12/month; stops instead of billing)

Busy month, ADR-0008's assumption: 60 PRs × 3 pushes, 40% docs-only (108 code runs); half of code runs are ready PRs that affect a deployable (54); 40 merges, 20 reaching production. Builds on 2-core runners; deploy, bot and promotion steps on 1-core runners (label unverified, ADR-0008); `cancel-in-progress` saves about 15% of PR minutes.

| Job | Runs | Minutes | Runner | Cost |
|---|---|---|---|---|
| `affected` + docs-only check | 180 | 1 | 1-core | $0.36 |
| `checks` (static, unit, property, contract, integration) | 108 | 5 | 2-core | $3.24 |
| `mutation` incremental | 54 | 4 | 2-core | $1.30 |
| `compat` (N-1 live + Form A) | 20 | 3 | 2-core | $0.36 |
| `preview` image build | 54 | 4 | 2-core | $1.30 |
| `preview` deploy | 54 | 2 | 1-core | $0.22 |
| `e2e` Chromium on preview | 54 | 6 | 2-core | $1.94 |
| `cancel-in-progress` on PR jobs | | | | −$1.25 |
| `release` image build | 40 | 5 | 2-core | $1.20 |
| `release` staging deploy, smoke, Form B, canary | 40 | 7 | 1-core | $0.56 |
| e2e Firefox + WebKit on staging | 20 | 7 | 2-core | $0.84 |
| production promotion + smoke | 20 | 4 | 1-core | $0.16 |
| weekly: full mutation, rollback drill | 4 + 4 | 20 + 10 | 2-core | $0.72 |
| **Total** | | | | **≈ $10.9 (≈ 91%)** |

Not in the table: a realtime test that waits for a free room holds its 2-core runner for up to 10 minutes (≤ $0.06 per wait). Waits should be rare (previews share 3 rooms, each test takes 1); if they become regular, ADR-0011's revisit condition applies.

This is above ADR-0008's 80% watch line in a busy month; a quieter month (30 PRs) is about half. Turborepo cache hits are not counted. Levers, in order, each switchable by a repository variable without code changes:

1. **e2e once per PR:** on `opened` (for PRs opened as ready), `ready_for_review` and an `e2e` label, not on every push: about 54 → 18 runs, −$1.30 gross, ≈ −$1.10 after the `cancel-in-progress` adjustment.
2. **Firefox + WebKit weekly on staging** instead of per release (−$0.7).
3. **`compat` only in `release.yml`** before staging, keeping layer 1 on PRs (−$0.4).
4. ADR-0008's revisit: GitHub Pro or a public repository.

With levers 1 and 2 the busy month is about $9.1 (≈ 76%).

## Comparison of the e2e placement options

| Option | Real environment per PR | CI cost (busy month) | Flakiness risk | Fit |
|---|---|---|---|---|
| **P1. Three browsers on the CI stack per push** (ADR-0008's baseline) | no (localhost) | e2e ≈ $2.6 + preview still needed for agents | low | misses TLS, Firebase config, Cloud Run and VM behaviour |
| **P2. Chromium on the preview per push; Firefox + WebKit on staging** (recommended) | yes | e2e ≈ $1.9 + $0.8 | medium (network, shared VM; mitigated by the capacity retry, the staging room reservation and thin bots) | answers ADR-0007's "e2e on preview channels"; one deploy serves both agents and tests |
| **P3. Everything on staging only** | no per PR | lowest | medium | regressions found after merge; blocks the release queue |

## Recommendation

1. **Environments:** local, `pr-<n>`, `staging`, `production` as ADR-0007 has them, plus the in-runner CI stack; two projects and the lineage names confirmed; hostnames as proposed above.
2. **Local development:** native toolchain on Windows and Linux; one `pnpm run setup` for every machine and sandbox; an optional thin Dev Container; Java only for the optional Firestore emulator.
3. **Previews:** ADR-0007's mechanism, only for ready PRs, with a URL comment, capacity-checked realtime tests (one room reserved for staging), realtime tests only when relevant, and cleanup on close.
4. **Test levels and gates** as in the tables above, with the coverage and mutation scope handed to task-11.
5. **e2e placement P2**, the deploy-during-game test in two forms, the N-1 test in two layers, the probe game.
6. **Accessibility and i18n checks** as tabled, including two pseudo-locales.
7. **CI budget:** start with everything on; flip levers 1–2 when task-10's 80% alert fires.

## Open questions for the owner

1. **e2e placement (P1/P2/P3).** Recommended P2: Chromium e2e on every ready PR's preview, Firefox and WebKit on staging before production.
2. **CI budget levers.** Start with the full set (≈ 91% of the allowance in a busy month) and switch levers 1–2 at the 80% alert, or start lean (≈ 76%)? Recommended: start full; activity is low now.
3. **Hostnames.** `game.snailz3.com` and `staging.game.snailz3.com` as Cloudflare records (owner, once) and delegated zones `prod.` / `nonprod.game.snailz3.com` for the VMs? Recommended: yes.
4. **Probe game in production**, hidden from the catalog, used by production smoke? Recommended: yes.
5. **Claude Code cloud environment network.** Allow Playwright's browser download domain (or choose the "full" network level) so sandboxes can run e2e, or keep sandboxes to unit and integration tests and rely on CI for browsers? Recommended: allow the one domain, once verified which host it is.
6. **Staging canary of 5 minutes** instead of the runbook's example 30 minutes? Recommended: 5 minutes.

## Sources

All accessed 2026-12-06.

- [devcontainer-spec]: Development Containers specification, devcontainer.json reference: https://containers.dev/implementors/json_reference/ and https://containers.dev/implementors/spec
- [devcontainer-features]: Dev Container Features: https://containers.dev/implementors/features/
- [codespaces-features]: GitHub Docs, adding Features to a devcontainer.json: https://docs.github.com/en/codespaces/setting-up-your-project-for-codespaces/configuring-dev-containers/adding-features-to-a-devcontainer-file
- [codespaces-billing]: GitHub Docs, how use of GitHub Codespaces is measured: https://docs.github.com/en/billing/concepts/product-billing/github-codespaces
- [docker-license]: Docker Desktop license agreement: https://docs.docker.com/subscription/desktop-license/
- [claude-cloud-env]: Claude Code docs, cloud environments: https://code.claude.com/docs/en/cloud-environments
- [node-datachannel]: node-datachannel on npm: https://www.npmjs.com/package/node-datachannel
- [firebase-emulator]: Firebase, install and configure the Local Emulator Suite: https://firebase.google.com/docs/emulator-suite/install_and_configure ; Firestore emulator: https://firebase.google.com/docs/emulator-suite/connect_firestore
- [playwright-docker]: Playwright, Docker: https://playwright.dev/docs/docker
- [playwright-a11y]: Playwright, accessibility testing: https://playwright.dev/docs/accessibility-testing
- [playwright-webserver]: Playwright, web server: https://playwright.dev/docs/test-webserver
- [axe-playwright]: `@axe-core/playwright` README: https://www.npmjs.com/package/@axe-core/playwright
- [axe-api]: axe-core API documentation, tags: https://www.deque.com/axe/axe-for-web/documentation/api-documentation/
- [playwright-mcp]: Playwright MCP repository and README: https://github.com/microsoft/playwright-mcp
- [chrome-devtools-mcp]: Chrome DevTools MCP repository: https://github.com/ChromeDevTools/chrome-devtools-mcp ; announcement: https://developer.chrome.com/blog/chrome-devtools-mcp
- [stryker-incremental]: StrykerJS incremental mode: https://stryker-mutator.io/docs/stryker-js/incremental/
- [stryker-config]: StrykerJS configuration (`thresholds`): https://stryker-mutator.io/docs/stryker-js/configuration/
- [vitest-coverage]: Vitest coverage thresholds: https://vitest.dev/config/#coverage-thresholds
- [formatjs-cli]: FormatJS CLI (`verify`, `compile --pseudo-locale`): https://formatjs.github.io/docs/tooling/cli
- [gh-concurrency]: GitHub Docs, control the concurrency of workflows and jobs: https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency
- [firebase-channels]: Firebase Hosting, manage live and preview channels: https://firebase.google.com/docs/hosting/manage-hosting-resources
- Internal: ADR-0005, ADR-0006, ADR-0007, ADR-0008, ADR-0014, ADR-0017; research 003 (spike results) and 004 (CI-minute estimate); `docs/standards/*`; `docs/runbooks/release-and-rollback.md`.
