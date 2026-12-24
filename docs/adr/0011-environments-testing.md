# ADR-0011: Environments and the testing strategy

- **Status:** Accepted (2026-12-06). Amended by [ADR-0027](0027-release-pipeline-as-built.md) (Accepted 2026-12-10): the preview's e2e scope and its realtime container, VM paths and the drain answer.
- **Date:** 2026-12-06
- **Research:** [docs/research/008-environments-testing.md](../research/008-environments-testing.md)
- **Changes:** [ADR-0008](0008-code-hosting-ci.md) → CI-minute rule, and [ADR-0013](0013-observability-security-cost.md) → its task-8 follow-up on CI levers (both at the end of this line); nothing else is overruled. It confirms ADR-0007's projects, lineages and preview mechanism and refines how previews run (only for ready PRs, cleanup, shared realtime capacity). It settles ADR-0008's open "e2e scope per PR" and ADR-0006's WebKit follow-up. On acceptance, the runbook's canary example (30 min) becomes 5 minutes on staging. ADR-0008's CI-minute rule is amended (owner, 2026-12-06): CI scope is not cut to save Actions minutes; if the free allowance runs out, the owner makes the repository public or buys GitHub Pro, and the CI levers below are optional optimisations, not a cost rule; ADR-0008's status line gets `Amended by ADR-0011`. ADR-0013's task-8 follow-up keyed the CI levers to ADR-0008's 80 % mark; here they are optional, off by default and keyed to no usage mark, and ADR-0013's status line gets `Amended by ADR-0011`.

## Context

Task-8 defines the environments and a test strategy that lets AI agents verify every change on a real environment. The forces:

- **Live sessions survive releases** (`live-compatibility.md`): the deploy-during-game test, protocol N-1, "N reads N+1 snapshots" and the rollback drill must be automated.
- **FCIS and "everything tested, core exhaustively"** (ADR-0014, `engineering.md`).
- **Stack** (ADR-0006): Vitest 5, fast-check 4, StrykerJS 10, Playwright with axe in three browsers, Node bots, FormatJS.
- **Runtime** (ADR-0007, Accepted): two projects (`…-nonprod`, `…-prod`), lineages `production`, `staging`, `pr-<n>`, a release manifest per lineage, Firebase Hosting, Cloud Run revision tags, one on-demand realtime VM per project, Firestore room records.
- **CI** (ADR-0008, Accepted): GitHub Actions only, inside the $12 free allowance that stops instead of billing. The owner does not limit CI by this allowance (owner, 2026-12-06): when it runs out, the repository goes public or moves to GitHub Pro.
- **Budget:** ≤ $30/month in total; infrastructure ≈ $0–10.
- **People:** the owner develops on Windows; agents also work in cloud sandboxes; production changes only through CI/CD.

Facts from the research: node-datachannel has Windows prebuilds; the Firestore emulator needs Java (21 soon); Playwright's `--with-deps` or its official image provides WebKit's Linux libraries; Playwright MCP and Chrome DevTools MCP are maintained official servers; Stryker's incremental mode tracks source and test changes but not configuration, dependencies, fixtures or static mutants; an Actions concurrency group keeps only one pending job and cancels older pending ones, so it cannot queue; GitHub runners sit far from Warsaw (about 100–130 ms, unverified), above ADR-0005's 100 ms input-delay cap.

## Options considered

**Environments**

1. **ADR-0007's four environments plus an in-runner CI stack** (chosen). About $0.5/month idle for nonprod; previews free when idle.
2. **No staging.** Saves nothing (nonprod stays for previews); loses the rehearsal of the exact production digests.
3. **A Google Cloud project per PR.** Full isolation; slow, breaks Firestore's one free database per project, multiplies cleanup.

**Local development**

1. **Native toolchain on Windows and Linux, one setup script** (chosen). $0; no Docker or Java required.
2. **WSL 2.** Linux parity; a personal option, not a requirement.
3. **Dev Container required.** Reproducible, but Docker on Windows and slower bind mounts; kept as an optional extra.
4. **Codespaces.** 120 core-hours free, then bills the owner's account.

**Where e2e runs on PRs**

1. **Three browsers on the CI stack per push** (ADR-0008's baseline). No real environment per PR.
2. **Chromium on the PR's preview per push; Firefox and WebKit on staging before production** (chosen). Real environment per PR; one deploy serves agents and tests.
3. **Everything on staging only.** Cheapest; regressions found after merge.

## Decision

### Environments

| | Local | CI stack | Preview `pr-<n>` | Staging | Production |
|---|---|---|---|---|---|
| **Purpose** | development, agent work in sandboxes | integration, release simulation, N-1 live tests | verify a PR on real Google Cloud | release rehearsal with production's digests; deploy-during-game; rollback drill | players |
| **Created / destroyed** | `pnpm run setup` / delete `.local/` | per CI job | `preview` job on a PR that affects a deployable and is ready, or a draft labelled `preview` or `do-not-merge` (ADR-0003's `try/*` integration PRs), every push / PR close job; channel expires in 7 days, images in 7 days, records by TTL | OpenTofu `infra/envs/nonprod`, long-lived | OpenTofu `infra/envs/prod`, long-lived |
| **Project** | none | none | `…-nonprod` | `…-nonprod` | `…-prod` |
| **Lineage** | `local` (manifest file) | `ci` (manifest file) | `pr-<n>` | `staging` | `production` |
| **Data** | file `RoomStore` (default) or the Firestore emulator | Firestore emulator | synthetic; `lineages/pr-<n>/rooms`, 24 h TTL | synthetic; `lineages/staging/rooms` | real, minimal (`security-privacy.md`); never copied to other environments |
| **Web URL** | `http://localhost:<port>` | `localhost` | `https://<nonprod-site>--pr-<n>-<hash>.web.app` | `https://staging.game.snailz3.com` | `https://game.snailz3.com` |
| **Standard pool** | `localhost` | `localhost` | tag URL `https://pr-<n>---room-standard-<project number>.europe-central2.run.app` | main `run.app` URL (nonprod) | main `run.app` URL (prod) |
| **Realtime pool** | `localhost` (WebRTC on loopback, no TLS) | `localhost` | `https://rt.nonprod.game.snailz3.com/pr-<n>/b/<build>` on the shared nonprod VM (ADR-0027) | `rt.nonprod.game.snailz3.com` | `rt.prod.game.snailz3.com` |
| **Cost** | $0 | Actions minutes | $0 idle; ≈ $0.02 per realtime test window | ≈ $0.5/month idle together with previews (ADR-0007) | ADR-0007's model |
| **Who deploys** | anyone | the job itself | `ci.yml` as `deploy-preview` | `release.yml` on every merge to `main`, as `deploy-release` | `release.yml`'s promote step at a release tag (ADR-0003's Release PR), as `deploy-release`; only digests that passed staging, PR-merged green commits only |

- **Projects and lineages:** ADR-0007's two projects and its lineage names are confirmed; `local` and `ci` are added and never touch the cloud. Project IDs are the owner's choice in task-12's bootstrap.
- **Hostnames (owner, 2026-12-06; created in task-12):** `game.snailz3.com` and `staging.game.snailz3.com` are Cloudflare records (the owner adds them once) pointing at Firebase Hosting; `prod.game.snailz3.com` and `nonprod.game.snailz3.com` are delegated Cloud DNS zones holding only `rt.` (the VM's A record). APIs stay on `run.app`.
- **Previews:** *(Amended by the owner, 2026-12-10, [#202](https://github.com/AndriiZakopets/pet-game/issues/202), and 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): per-PR previews were switched off to save Actions minutes, about 10 a PR, and are on again since the repository went public (standard hosted runners cost no minutes there). The switch stays: the head of the `preview` job's `if:` in `ci.yml` (its header says how to flip it; `scripts/checks/previews-switch.sh` keeps `preview-cleanup.yml` and `release.yml` → `preview-sweep` in step). Fork PRs never get a preview: every credentialed job skips them, checked by `scripts/checks/fork-guard.ts`.)*
  - Only affected deployables are deployed (ADR-0007); unaffected ones use staging's entries.
  - The Cloud Run tag `pr-<n>` moves on every push. Reconnects recover through the room record; previews give no drain guarantee.
  - The `preview` job posts the URLs in one PR comment, updated on each push, and in the job summary.
  - Realtime tests use at most one room of at most 8 bots; staging and all previews share 4 realtime rooms. Access is serialised by the platform's capacity check, not by an Actions concurrency group (a group keeps one pending job and silently cancels older pending ones):
    - a test that gets "busy" retries with backoff for up to 10 minutes, then fails as an infrastructure error (`nonprod realtime capacity busy`), not a test failure;
    - nonprod's capacity configuration lets `pr-*` lineages use at most 3 rooms together, keeping 1 for staging, so previews never block a release;
    - concurrency groups only cancel superseded runs: `preview-pr-<n>` with `cancel-in-progress: true`; `release.yml` has its own group, never shared with previews;
    - the weekly rollback drill (its own scheduled workflow) never cancels or overlaps a release: it first checks `gh run list --workflow release.yml` and, if a run is in progress, queued, waiting or pending, exits and tries again at its next scheduled slot; `release.yml` waits (never cancels) while a drill is running. *(Done in #142, 2026-12-11, owner to confirm: the drill is a job of `release.yml`, not its own workflow, because the deploy identity trusts only `release.yml` on `main`; a `schedule` trigger and the `rollback_drill` dispatch input start it, under its own concurrency group.)*
  - Every preview can start a realtime game: a preview whose realtime server is unchanged runs staging's realtime build as its own container on the nonprod VM. *(Amended by ADR-0027, 2026-12-10: realtime in every preview.)*
  - On PR close a job deletes the channel, the tag, `manifests/pr-<n>.json` and the `lineages/pr-<n>` documents.
- **Branching (ADR-0003, final draft, Proposed):** staging holds `main`'s tip and is redeployed by `release.yml` on every squash merge; production is promoted from the staged digests when the release-please Release PR merges and tags `vX.Y.Z`. In this ADR, "a release" on staging means one such `release.yml` run, and the production column means the promote step. Drafts get no preview unless labelled `preview` or `do-not-merge` (ADR-0003's `try/*` PRs), so "the PR gets a preview" in ADR-0003's flow holds once a PR is ready or labelled. If the owner keeps `next` (ADR-0003 option A), it gets its own lineage `next` in nonprod rather than taking over `staging`.

### Local development

- **Native toolchain** (Node 26, pnpm) on Windows and Linux. All scripts are cross-platform Node; no Bash in `package.json`.
- **`pnpm run setup`** is the single entry point on every machine, sandbox, Dev Container and CI job:
  - checks Node;
  - runs `pnpm install --frozen-lockfile`;
  - installs Playwright browsers: Chromium by default, all three with `--all`, `--with-deps` on Linux with root;
  - writes `.local/` config.
- **The Claude Code cloud environment's setup script** is `pnpm run setup`. Its network allowlist gets Playwright's browser download domain once that domain is confirmed (owner, 2026-12-06), so cloud sandboxes can run e2e.
- **`pnpm dev`** runs web and both room servers on `localhost` with the file `RoomStore` and a manifest file. No Docker, Java or cloud credentials. `--store=emulator` uses the Firestore emulator (Java 21).
- **An optional thin `.devcontainer/devcontainer.json`:** a Node 26 image, the Java 21 Feature, `postCreateCommand: pnpm run setup -- --all`. Never required.

### Test levels

| # | Level | Tool | Scope |
|---|---|---|---|
| 1 | Static | oxfmt, oxlint `--type-aware` (incl. jsx-a11y and formatjs rules), `tsc -b`, `formatjs verify` | all code and catalogs |
| 2 | Unit + property | Vitest 5, fast-check 4 | functional core and utilities, exhaustively |
| 3 | Deterministic simulation | Vitest replays with golden state hashes; the same replays in three browsers inside e2e | realtime game cores, `sync-realtime` |
| 4 | Contract | Vitest with immutable golden fixtures per released protocol and snapshot version | `room-protocol`, game codecs |
| 5 | Integration | Vitest: in-memory adapters, then the Firestore emulator and a manifest file | room servers, adapters, HTTP surface |
| 6 | Release simulation + live N-1 | Node harness, two builds as processes, bots | room servers, sync kits, protocol, game definitions |
| 7 | Bots | Node bot CLI over our client packages; *thin* mode (inputs and continuity checks, no re-simulation) for 1-core runners | any lineage by URL |
| 8 | End-to-end | Playwright, a browser context per player, `@axe-core/playwright` | platform pages, game flows |
| 9 | Release | `release.yml` with bots: deploy-during-game, rollback drill | staging |
| — | Mutation | StrykerJS 10 (vitest runner) | functional core |

- **Probe game:** `games/probe` with `probe-event` (standard pool) and `probe-realtime` (realtime pool): a counter, a state hash and a configurable safe point (default every 5 s). It is deployed to every environment, production included, and hidden from the catalog by a manifest flag (owner, 2026-12-06). Platform tests and production smoke use it, never a real game's rules.
- **Core paths** (scope of the coverage and mutation gates): `packages/room-core`, `packages/room-protocol`, the pure parts of `packages/game-contract`, `packages/sync-*/src/core/**`, `games/*/core`, pure codecs in `games/*/definition`, and pure utility packages (`packages/*-utils` or whatever task-12 names them), matching `engineering.md` → Testing 3 ("functional core and utilities"). Task-11 turns this into globs and a lint rule.
- **Coverage (Vitest V8):** core paths 100% lines, functions and statements, ≥ 95% branches to start; ignore comments only with a reason. Shell code is reported, not gated.
- **Mutation (StrykerJS):**
  - PRs: incremental on affected core packages, `thresholds.break: 80`, `high: 90`; the incremental file is kept in the Actions cache.
  - Weekly: a full `--force` run with the same break. Incremental mode tracks source and test changes but not configuration, dependency upgrades, fixture files or static mutants.
  - Task-11 may raise the thresholds.
- **Flakiness:**
  - Playwright `retries: 1` in CI only; a pass on retry is reported as flaky and gets a task.
  - Vitest never retries.
  - Random tests print their seed.

### Which checks run where

| Check | Local `pnpm verify` | pre-commit | PR draft | PR ready | Staging | Production | Weekly |
|---|---|---|---|---|---|---|---|
| Format + lint, staged files | ✓ | ✓ | | | | | |
| Static, unit, property, replay, contract layer 1, core coverage gate | ✓ affected | | ✓ affected | ✓ affected | | | |
| Integration (Firestore emulator) | optional | | ✓ affected | ✓ affected | | | |
| Mutation | optional | | | incremental, core affected | | | full `--force` |
| `compat`: live N-1 + deploy-during-game Form A | `pnpm test:release` | | | room server, sync kit, `room-protocol`, `room-core`, transport or game definition affected | | | |
| Preview deploy | | | | a deployable affected | | | |
| e2e Chromium (ADR-0027: the full suite on the in-runner stack; a smaller spec of headers, CSP and two players in a room on the preview): flows, axe, keyboard, locale switch, pseudo-locales, browser replay, bot smoke, log artifact | against local | | | `web`, game client or room server affected | | | |
| Deploy dark + bot smoke | | | | | ✓ | ✓ (realtime too, waking a stopped VM; 2026-12-12, [#198](https://github.com/AndriiZakopets/pet-game/issues/198)) | |
| Deploy-during-game Form B + 5-minute bot canary | | | | | room server in release | | |
| e2e Firefox + WebKit | optional | | | | `web` or game client in release | | |
| Web smoke + axe on the prepared release | | | | | | `web` in release | |
| Rollback drill | | | | | | | ✓ on staging |
| Dependency and secret scanning | | | ✓ | ✓ | | | ✓ |

- **e2e scope per PR (ADR-0008 follow-up):** Chromium only, on every push of a ready PR: the full suite on the in-runner stack (`ci.yml` → `e2e`) and a smaller spec against its preview (`apps/web/e2e-preview/`) until previews prove stable. Firefox and WebKit gate production on staging. *(Amended by ADR-0027, 2026-12-10: the preview's e2e scope.)*
- **WebKit on Linux (ADR-0006 follow-up):** the staging e2e job runs `pnpm exec playwright install --with-deps firefox webkit`, or runs in `mcr.microsoft.com/playwright:v<version>-noble` pinned to the lockfile's version; task-12 picks the faster one.
- **Production health watching** after promotion without a waiting runner (for example an alert that dispatches the rollback workflow) is task-10's (task-10 closed with ADR-0013; this goes to task-12).

### Deploy-during-game test

One harness (`tests/release`) in two forms.

- **Form A (CI stack, `compat` job, ready PRs; locally `pnpm test:release`):**
  - Build A is the commit `production.json` names for the affected room server (the live N-1); before the first production release, the merge base with `main`. Build B is the PR head. Each runs from its own `git worktree`.
  - Setup: Firestore emulator, a manifest file, both pools on localhost.
  - Script: 7 bots in one `probe-realtime` room (created on the standard pool, handed off at start) and 4 in one `probe-event` room on A; start B dark; switch the manifest to B; an eighth bot joins the realtime room during the drain (the room never exceeds 8 players); wait for both rooms to reach B (deadline 60 s), play 10 s more.
  - *(Done in #142, 2026-12-10: `tests/release/src/form-a.ts`, the assertions in `check.ts`. Setup differs in four ways, owner to confirm in #142: build B runs from the current checkout, not a worktree of its own; the file `RoomStore` that both builds share instead of the Firestore emulator, which needs Java on the runner; the WebSocket game channel (`--no-webrtc`), so the bots read every snapshot and the two builds need no UDP ports; and build A is always the merge base (`--base=<commit>` overrides it) until production has a release to read from `production.json`. B starts as the manifest's candidate, because a room server that the manifest does not name drains at once. The eighth player joins once both of A's processes log that they drain (A reads the manifest every 30 s), through B's standard pool, as a browser that loads the new release would. Because a draining process still answers `POST /api/rooms` (ADR-0007), assertion 5 also creates a room through A's standard pool once A drains, as a tab still on the old release would, and asserts that the room moves to B on its first join. Assertion 3 compares the state hash the snapshot carries since #142; against a base from before it, the bots' hashes at the safe point must agree. Live N-1 (layer 2 below) runs after it in the same run.)*
- **Form B (staging, `release.yml`, every release containing a room server):** bots start on staging's N before the deploy, so the real release is the test. The realtime part runs only when the release contains the realtime server or a realtime game changed.
  - *(Done in #142, 2026-12-10, owner to confirm in #142: `tests/release/src/form-b.ts` wraps `release-lineage.sh` in the `staging` job, and `check.ts` → `checkStaging` holds the assertions. Bots join staging's main URL: 4 in a probe-event lobby when the release contains the standard server, then 7 in a probe-realtime game when it contains the realtime server (the game changing makes the realtime server affected). The two starts are 20 s apart, because staging keeps the standard pool's join limit, 10 a minute per IP. The bots play over the WebSocket game channel. A part runs only when staging already has N for its pools. Form B checks assertions 1–4; assertions 5 and 6 need the servers' logs, so only Form A checks them. Assertion 4 is measured from the bots' side: every bot followed a `migrate` to B's URL in the promoted manifest within 5 minutes of the release command's end (a little after the promote), and play goes on 10 s more. Assertion 3 compares the bots' last tick and state hash before the move with one another, and their first tick after it. The bots do not reconnect after a Cloud Run connection cut, so a cut fails Form B. A release that fails is not judged: it dropped its candidates (scenario A). A passed release whose assertions fail fails the job after the promote, so staging runs B. Form B holds builds on staging's manifest (`formB.held`, per room server). Before anything else it holds the release's builds as `unjudged`, so a run that dies keeps them held. The finished judgement is made per part and recorded on that part's build: `passed`, which lifts that build's hold alone, `failed` when an assertion failed, or `unjudged` when the part judged nothing of B. That is either bots that cannot start on N (room creation fails, or the realtime VM does not come up within 4 minutes; the release still runs), or a realtime room N kept in its game (no bot moved, none reached B). The latter happens when N runs without in-game moves, a VM that booted before the supervisor set the flag; it counts only while N's `/health` does not report `inGameMoves: true` (otherwise `failed`), and rule 1 is then still checked (#142, 2026-12-10, after release run 48636742850; owner to confirm in #142). The job fails unless every part passed. `promotable` refuses production while a held build is one staging runs, so a dispatch retry or a later Release PR cannot carry it either. A new build of that room server makes the hold inert. A release Form B skips (no room server in it, or no N on staging) records none. A `failed` hold is lifted only by a fix-forward release that passes Form B or by rolling staging back (scenario B), with no override. An `unjudged` hold is lifted by the dispatch input `form_b_rerelease`, which releases staging's room-server images again as new builds under Form B (scenario D's re-release). That run refuses while staging runs a `failed` build, because a move from an image to itself would pass without re-testing the move that failed. Its builds keep staging's recorded commit ([#203](https://github.com/AndriiZakopets/pet-game/issues/203)). The realtime room moves only when B names its game's `simVersion`, and only from a build the supervisor started with `IN_GAME_MOVES=1` (staging only; ADR-0007 → Joiners during a drain).)*
- **Assertions:**
  1. Every bot ends in the same room code with the same `playerId` and seat.
  2. Every disconnect is a server-initiated `migrate` (or Cloud Run's connection cut) followed by a successful `resume`. Resume gap ≤ 1 s in Form A, ≤ 2 s in Form B.
  3. No lost state: the probe counter is continuous, and the hand-off state hash matches on both sides.
  4. Both rooms run on B by the drain deadline (Form B: at most 5 minutes).
  5. No new room starts on A after the switch; the joiner during the drain got `migrate` to the record's URL and joined there. *(Amended by ADR-0027, 2026-12-10: `migrate`, not `migrating`.)*
  6. No error-level log line with these `roomId`s from either build.
- **Rollback drill (weekly, staging):** release staging's current digest again with the probe's fault-injection flag on, so the canary's health check fails. Assert the pipeline rolls back (runbook scenario B) and bots on N keep assertions 1–3. It skips while a `release.yml` run is in progress, queued, waiting or pending and retries at its next slot (see Previews), so a release is never cancelled or disturbed by it. *(Done in #142, 2026-12-11, owner to confirm: the fault is a room-creation fault on the dark standard revision after one probe-event room, so the smoke passes and the canary fails; the dark canary means the pipeline's response is scenario A's (drop the candidates), and the drill asserts that, an unchanged manifest, the dark tag removed and assertions 1–3. The job's timeout is 32 minutes with a 15-minute deadline on the release inside, and `release.yml` waits for a drill for up to 42 minutes. A manifest with a left-over candidate is refused by every release (dropping it through the pipeline: #212). Scenario C's drill is #211. Runbook → Rollback drill.)*
- **Bots on GitHub runners** sit about 100–130 ms from Warsaw (unverified), so assertions check continuity and correctness, never latency.

### Protocol N-1 compatibility test

N-1 is what production runs for that deployable (`production.json`); before the first production release, the merge base with `main`.

- **Layer 1, every PR (`checks`):** immutable golden fixtures per released version, `fixtures/protocol/v<k>/` and `fixtures/snapshot/v<k>/`.
  - The current decoder accepts the N and N-1 fixtures.
  - The encoder in N-1 mode reproduces them byte for byte.
  - Every released snapshot decodes and migrates to the current one.
  - A version bump without new fixtures, or a changed released fixture, fails.
- **Layer 2, live (`compat` job, same builds as Form A):**
  1. An A client on a B server gets `welcome` and plays 30 s.
  2. A B client on an A server gets `upgrade` or `reject` when A and B share no protocol version (clients offer N and N-1 since protocol 2, [#69](https://github.com/AndriiZakopets/pet-game/issues/69), owner to confirm), and handles it without crash or hang, with a localized message.
  3. A restores a snapshot written by B (rollback); B restores one written by A.
  4. The cross-pool start hand-off works B standard → A realtime and A standard → B realtime.
- *(Done in #142, 2026-12-10, owner to confirm in #142. Layer 1: the fixtures live in `tests/release/fixtures/`: `protocol/v<PROTOCOL_VERSION>/` and `snapshot/v<k>/`, where k is the probe's `simVersion` until the first real game. `released.json` freezes them by SHA-256 within a commit, and CI `checks` runs `tests/release/src/fixtures/frozen.ts` against the base, so a fixture edited together with its hash fails too (only new versions may be added). `pnpm --filter @pet-game/release-tests fixtures` writes a new version once. The formatter skips them. Protocol 2 ([#69](https://github.com/AndriiZakopets/pet-game/issues/69), 2026-12-13) changed only the game channel. Since then each version's game fixtures decode and re-encode in their own version, and `protocol/v1/` stays frozen as N-1. The room server's strict schema reads the client control messages. Clients do not validate server messages, so their fixtures check only that each type is one the current client handles. Layer 2 runs in `pnpm test:release` after Form A, which takes the run to about 3 minutes. In check 2 the bots play on A when the two builds share a protocol version (clients offer N and N-1 since protocol 2, [#69](https://github.com/AndriiZakopets/pet-game/issues/69)), and otherwise end with `rejected protocol-unsupported`; the web client's localized message for a reject is tested in `apps/web/src/room/state.test.ts`. In check 3, when the builds' probe `simVersion`s differ, the game must stay on B (`live-compatibility.md` rule 1). The second half of check 3, B restoring A's snapshot, is Form A itself.)*

### Accessibility and i18n checks

- **Accessibility:**
  - oxlint jsx-a11y rules (list in task-11).
  - axe with `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa` on every platform route × `uk`, `en` × light, dark. Zero violations; no global disables; a single-element exclusion needs a task id.
  - A keyboard-only walkthrough (create room, join by code, switch language, start a probe game) with visible focus at every step.
  - Reflow at 320 CSS px and 200% zoom; reduced-motion emulation.
  - The game baseline stays review-only until task-11 automates parts of it.
- **i18n:**
  - `formatjs verify --missing-keys --extra-keys --structural-equality`, an unused-key check and the formatjs lint rules in `checks`.
  - A unit test renders every countable `uk` message for 1, 2, 5, 11, 21 and 1.5.
  - Pseudo-locales `en-XA` and `xx-LS` (`formatjs compile --pseudo-locale`, from `en`) exist in dev and non-production builds only.
  - e2e runs an `en-XA` pass (any visible text without pseudo markers, outside an allowlist, is a hard-coded string) and an `xx-LS` pass (no overflow, no horizontal scroll).
  - A mid-lobby locale switch keeps the room and updates `<html lang>`.

### How agents test on a real environment

1. Read the preview URLs from the PR comment, or `pnpm env:urls <lineage>`.
2. Run specs against the preview: `pnpm e2e --target pr-<n> --grep <spec>`. What exploration finds becomes a spec.
3. Explore with Playwright MCP or the Playwright CLI (accessibility snapshots, headless) and Chrome DevTools MCP (console, network, WebSocket frames, performance traces). Which servers, versions and permissions agents get is task-9's.
4. Play with bots: `pnpm bots --target pr-<n> --game probe-realtime --players 8 --duration 60s`; read the JSON summary.
5. Read logs without cloud credentials: the e2e and release jobs attach their lineage's server log lines (filtered by `env` and `build`) and Playwright traces as run artifacts with 3-day retention; agents use `gh run download`. Direct log access is task-9's.

**Rule (owner, 2026-12-06):** during development an agent verifies its change in a real environment, the local stack (`pnpm dev`) or the PR's preview, wherever automated tests do not cover it, and records what it checked in the PR. The rule lives in `docs/standards/ai-agents.md` → "Verifying a change".

### Cost

- **Google Cloud:** ≈ $0–1/month on top of ADR-0007's numbers, all in resources ADR-0007 already plans: the nonprod VM for about 50 realtime test windows a month (≈ $0.8 worst case) and the weekly drill. No new resource.
- **GitHub Actions:**
  - A busy month (ADR-0008's assumptions) is ≈ $10.9 of the $12 allowance (≈ 91%); a quiet one about half.
  - **CI is not limited by budget (owner, 2026-12-06).** Every check starts on and stays on. If the allowance runs out, the owner makes the repository public (free minutes on standard runners) or buys GitHub Pro (ADR-0008's options); CI scope is never cut to save minutes. Usage is watched by ADR-0013's monthly look, with GitHub's email at 90 %. *(Amended by the owner, 2026-12-10, [#202](https://github.com/AndriiZakopets/pet-game/issues/202): except per-PR previews, switched off for budget (see Previews); on again since 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216), when the repository went public and hosted runner minutes became free. `pr.yml` skips body-only edits; that saving stays on the public repository (#216), costing no coverage and cutting noise. From #202 to 2026-12-11, `ci.yml`'s push run on `main` also skipped its jobs for a topic PR's squash merge; that hid a broken `main` (two PRs merged without a rebase, lockfile entries that disagreed), so [#222](https://github.com/AndriiZakopets/pet-game/issues/222) restored it: every push to `main` runs every job.)*
  - Optional optimisations, each a repository variable, off by default: (1) e2e once per PR (`opened`, `ready_for_review` or an `e2e` label; ≈ −$1.1); (2) Firefox and WebKit weekly instead of per release; (3) `compat` only in `release.yml`. Turned on only for speed or noise, never as a cost rule.

## Consequences

**Easier**

- **Every ready PR runs on real Google Cloud** before merge, and every release is rehearsed on staging with the exact production digests.
- **The live-compatibility rules are tested automatically** at two levels: cheap and local on PRs, real on staging.
- **Agents verify their own work** with URLs, bots, browser tools and log artifacts, without cloud credentials.
- **One setup command** for Windows, Linux, sandboxes and CI.
- **Platform tests are game-agnostic** through the probe game.

**Harder**

- **CI minutes are tight** in a busy month; usage is watched so the owner can make the repository public or buy GitHub Pro before the allowance runs out. *(2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): the repository is public, so standard GitHub-hosted runners cost no minutes; no workflow here uses a larger runner.)*
- **A WebKit or Firefox-only bug** is found on staging, after merge, and blocks the release until fixed.
- **Shared nonprod capacity:** previews share 3 realtime rooms; when they are full, realtime tests wait (retry up to 10 minutes) and then fail as an infrastructure error, to be re-run.
- **More to build in task-12:** the probe game, the release harness, golden fixtures, the bot CLI's thin mode, the preview comment and cleanup jobs, log artifacts.
- **Java** is needed for the Firestore emulator in CI and for optional local use.

**Follow-ups**

- **task-7:** ADR-0003's flow matches this ADR (staging on every merge, production at the release tag); previews for drafts only with the `preview` or `do-not-merge` label; if `next` stays, give it its own lineage in nonprod.
- **task-9:**
  - Playwright MCP or the Playwright CLI, and Chrome DevTools MCP, for agents;
  - read-only log access per environment;
  - the setup command in each agent platform;
  - the Claude Code cloud environment's network allowlist: add Playwright's browser download domain once it is confirmed.
- **task-10** (closed with ADR-0013 on 2026-12-06; these go to task-12):
  - watching production health after promotion without a waiting runner;
  - the Actions usage check (ADR-0013: a monthly look, GitHub's email at 90 %), so the owner can make the repository public or buy GitHub Pro before the allowance runs out; no CI-scope cuts for budget;
  - the nonprod VM's test windows in the cost report.
- **task-11:**
  - core-path globs and the I/O lint rule;
  - coverage (100/100/100, branches ≥ 95%) and mutation (break 80, high 90) thresholds, which it may raise;
  - the jsx-a11y and formatjs rule lists;
  - the pseudo-locale allowlist;
  - the flaky-test rule;
  - review-only marking of the game accessibility baseline.
- **task-12:**
  - `pnpm run setup`, `pnpm dev`, `pnpm verify`, `pnpm test:release`, `pnpm e2e --target`, `pnpm bots`, `pnpm env:urls`;
  - the optional Dev Container;
  - `games/probe`;
  - the `tests/release` harness (Forms A and B, rollback drill);
  - golden fixtures and their generation;
  - the `compat` job;
  - the preview comment, the capacity retry and the staging room reservation in nonprod, the `preview-pr-<n>` and release concurrency groups, the rollback drill as its own workflow `rollback-drill.yml` with `timeout-minutes: 20`, whose first step skips the drill while a `release.yml` run is in progress, queued, waiting or pending; `release.yml`'s first step polls `gh run list --workflow rollback-drill.yml --status in_progress` until none is running (bounded by the drill's 20-minute timeout), so it waits and never cancels (done in #142 as the `rollback-drill` job of `release.yml`, with a 32-minute timeout and a 42-minute wait; see Previews and Rollback drill); and PR-close cleanup;
  - log and trace artifacts;
  - the staging e2e job with WebKit dependencies;
  - the hostnames, with the owner's Cloudflare records;
  - the optional CI optimisation variables, off by default;
  - the runbook's canary example → 5 minutes.

- **On acceptance (same PR):** `docs/GLOSSARY.md` → the **lineage** entry adds `local` and `ci`; new entries for **probe game** and **CI stack**; `docs/runbooks/release-and-rollback.md` → staging canary 5 minutes; `docs/standards/engineering.md` → Testing points to this ADR for where each level runs.

**Revisit if**

- The Actions allowance runs out: the owner makes the repository public or buys GitHub Pro (owner, 2026-12-06; ADR-0008's options).
- Realtime tests regularly wait for a free room or hit the 10-minute capacity timeout (a second nonprod VM or a bigger machine; cost first). Each wait also holds a 2-core runner for up to 10 minutes (≤ $0.06), which the Actions estimate does not include.
- WebKit-only regressions reach staging often (move WebKit into PR e2e).
- Preview flakiness from the network or the shared VM makes PR e2e unreliable (fall back to the CI stack for PR e2e, keep previews for agents).

## Owner's verdict

- **2026-12-06: accepted** with the recommendation for every open question:
  1. e2e placement P2: Chromium on every ready PR's preview, Firefox and WebKit on staging before production.
  2. Start with every check on.
  3. Hostnames `game.snailz3.com` and `staging.game.snailz3.com` (Cloudflare records added once by the owner), delegated Cloud DNS zones `prod.game.snailz3.com` and `nonprod.game.snailz3.com` for the VMs.
  4. The probe game is deployed to production, hidden from the catalog, for production smoke.
  5. The Claude Code cloud environment allows Playwright's browser download domain once it is confirmed.
  6. Staging canary 5 minutes instead of the runbook's example 30 minutes.
- **Owner change:** CI is not limited by budget. "Flip the levers at 80%" is dropped as a cost rule; if the Actions allowance runs out, the owner makes the repository public or buys GitHub Pro. The levers stay listed as optional optimisations (Cost, Follow-ups, Revisit if; amends ADR-0008, see Changes).
- **Owner addition:** during development an agent verifies its change in a real environment (local stack or PR preview) wherever automated tests do not cover it (How agents test on a real environment; rule in `docs/standards/ai-agents.md` → "Verifying a change").

## Revision log

- 2026-12-06, accepted (see Owner's verdict).
- 2026-12-10, amended by ADR-0027 (Accepted): the preview's e2e scope (test matrix, e2e scope per PR), realtime in every preview, the realtime pool's preview URL and the drain answer `migrate` in Form B (#141).
- 2026-12-10, the golden fixtures and live N-1 built in #142 (note under Protocol N-1 compatibility test).
- 2026-12-10, Form A built in #142 (note under Deploy-during-game test): file store, WebSocket channel, build A the merge base until production has a release.
- 2026-12-10, Form B built in #142 (note under Deploy-during-game test): bots on staging's N through `release-lineage.sh`, assertions 1–4 from the bots' side, 5-minute deadline from the release's end.
- 2026-12-10, amended by the owner ([#202](https://github.com/AndriiZakopets/pet-game/issues/202)): per-PR previews switched off behind one switch in `ci.yml` (notes under Previews and GitHub Actions); the CI-budget rule holds for everything else.
- 2026-12-11, amended by the owner ([#216](https://github.com/AndriiZakopets/pet-game/issues/216)): the repository is public; per-PR previews on again, fork PRs never get one (notes under Previews and GitHub Actions).
- 2026-12-12, amended in [#198](https://github.com/AndriiZakopets/pet-game/issues/198): the production stage runs the realtime smoke too, starting a stopped VM (test matrix row "Deploy dark + bot smoke"); before, it ran only if the VM was running.
