# ADR-0027: The release pipeline as built: departures from ADR-0003, 0006, 0007, 0008 and 0011

- **Status:** Accepted (2026-12-10)
- **Date:** 2026-12-10
- **Research:** none. The evidence is #141's pull requests (#180, #181, #183, #184, #186, #187, #188, #189), their review rounds and their release runs.
- **Changes:**
  - [ADR-0007](0007-runtime-and-deploys.md):
    - "Second instances" and the room record: no `location.instance` and no `retry` answer (Decision 1).
    - "Joiners during a drain" get `migrate`, not `migrating`, and a draining process still answers `POST /api/rooms` (Decision 2).
    - "The two images" are bundles (Decision 3).
    - "Promotion" is detected by the release tag (Decision 4).
    - "Supervisor" is a container, not a systemd service, plus an idle guard (Decision 5).
    - "One TLS reverse proxy" routes `/<lineage>/b/<build>`, not `/b/<build>/` (Decision 6).
    - "Who writes": the release identity also removes the manifests of closed PRs' previews (Decision 9).
    - "`web`": previews carry no earlier assets (Decision 10).

    ADR-0007's status line gets `Amended by ADR-0027 (date): the pipeline as built (room record, drain, images, supervisor, VM paths, previews)`.
  - [ADR-0006](0006-stack.md) → task-4 follow-ups, "container image with sources and `node_modules` (`pnpm deploy`)": images are esbuild bundles (Decision 3). Its status line gets `Amended by ADR-0027 (date): images are bundles`.
  - [ADR-0003](0003-git-workflow.md) → Flow, step 4: the release is detected by the tag `v<version>` at the pushed commit, not the action's `release_created` output, and release-please runs as its CLI (Decision 4). Its status line gets `Amended by ADR-0027 (date): release detected by the tag at the commit`.
  - [ADR-0008](0008-code-hosting-ci.md) → Pipeline shape, `affected`: full-history checkouts with file contents, no `filter: blob:none` (Decision 8); item 4, `e2e`: the preview runs a smaller spec (Decision 7). Its status line gets `Amended by ADR-0027 (date): full checkouts where commits are diffed; the preview runs a smaller e2e spec`.
  - [ADR-0011](0011-environments-testing.md):
    - Previews and the test matrix: the preview runs a smaller Chromium spec, and the full suite stays on the in-runner stack (Decision 7);
    - Previews: every preview can start a realtime game (Decision 7);
    - the environments table, row "Realtime pool": the preview's URL is `https://rt.nonprod.game.snailz3.com/pr-<n>/b/<build>` (Decision 6);
    - Form B, step 5: the joiner during the drain gets `migrate` to the record's URL, not `migrating` (Decision 2).

    Its status line gets `Amended by ADR-0027 (date): the preview's e2e scope and its realtime container, VM paths and the drain answer`.

## Context

#141 built the pipeline that ADR-0003, ADR-0006, ADR-0007, ADR-0008 and ADR-0011 describe:

- Dockerfiles and image builds;
- `release.yml`: gate, plan, apply, build once, staging, smoke, canary, promote;
- per-PR previews and their cleanup;
- the room store and drain;
- the realtime VM's supervisor;
- carried web assets.

The owner asked for no interruptions (#141 Notes, 2026-12-10), so each choice the ADRs did not settle, or settled differently from what proved workable, was decided by the agent and recorded as "owner to confirm". Some of those choices change what an accepted ADR says. ADRs are never edited silently (`engineering.md` → Documentation stays current 3), so this ADR collects every such departure for one verdict.

Each departure came from a concrete constraint met while building:

- **Node and pnpm:**
  - Node will not strip types under `node_modules`, so a `pnpm deploy` image cannot run the workspace's TypeScript packages.
  - A blobless clone without credentials cannot fetch the file contents that `git diff` needs (release run 48536895422).
- **Firestore and Cloud Run:**
  - The Firestore emulator ignores a precondition passed as a PATCH query parameter.
  - Cloud Run gives each revision a tag URL, and only that tag reaches a draining revision.
- **The realtime VM:**
  - A preview may run the same realtime build as staging, so one build may need two containers.
  - WebRTC needs host UDP ports.
  - Compute Engine's 1:1 NAT hides the VM's public address from the VM itself.
- **The preview identity** (deploy-preview) is bound to `pull_request` events only (`infra/bootstrap/wif.tf`), so a `push` run cannot use it.

The budget non-negotiable (≤ $10/month) needs a hard stop for the VM even when its supervisor fails (#187 review).

## Options considered

All $0 beyond the costs the owner approved on 2026-12-10 (≈ $1.4–1.6/month idle, ≤ $8.01 at the caps).

1. **Accept the pipeline as built** (proposed). The ADRs are amended to match what runs, and every item below has tests and a recorded review round.
2. **Change the code back to the ADRs' letter.** For each item this either does not work, or costs a second mechanism:
   - `pnpm deploy` images cannot run TypeScript packages.
   - `/b/<build>/` cannot hold one build for two lineages.
   - A systemd supervisor in bash would be untested.
   - A `retry` answer would add a second claim path.
3. **Mixed.** Accept some items and reject others. Each rejected item becomes a task that changes the pipeline, with its own PR and review.

## Decision

1. **One claim path for a room** (#180, decision 3).
   - Every restore from the room record writes the restoring process's location with the next `epoch`, under an update-time precondition (read, compare, `:commit` with `currentDocument.updateTime`, up to 3 tries). This covers a start hand-off, a drain move, a restart and a stray second instance.
   - The other copy's next write fails, and it sends its members to the record's URL.
   - There is no `location.instance` field and no `retry` answer.
2. **Drain details** (#180, decision 7 and review round 1).
   - A draining process still answers `POST /api/rooms`: only its tag URL reaches it once traffic has moved. Such a room moves on its first join or the next poll.
   - Joiners of a draining or leaving room get `migrate` to the record's URL, not `migrating`.
   - A drain moves lobby rooms only; rooms in a game stay until they end, until #142 adds moves at safe points. *(Done in #142, 2026-12-10: rooms in a game move at their game's next safe point to a build that reads their snapshot, behind the `IN_GAME_MOVES` flag; ADR-0007 → Joiners during a drain.)*
3. **Images are esbuild bundles** (#181, decision 1). Each room-server image is one bundled entry on a glibc Node 26 base, pinned by digest. `pnpm deploy` remains only for the realtime image's `node-datachannel` native module.
4. **A release is detected by its tag** (#181, decisions 3–6).
   - release-please runs as its CLI through `npx` at an exact version.
   - A run promotes production when the tag `v<version>` points at the pushed commit, and staging released that commit or its parent with no candidate pending.
   - A `workflow_dispatch` on `main` retries a failed promotion.
5. **The realtime supervisor is a container** (#187, decisions 1, 3, 5, 9; reviews 1–3).
   - At every boot the VM's startup script writes the supervisor's TypeScript sources from instance metadata. It runs them in a Node container (the realtime image's base, by digest) with the Docker socket, on the host network.
   - The supervisor's decisions are a pure core (`apps/realtime-supervisor/src/core/`, a core path).
   - It runs one room-server container per wanted build of each followed lineage, each in its own **port block** (4 per VM: HTTP 8081–8084, 25 UDP ports each inside 40000–40099).
   - It removes a container that is no longer wanted once that container reports no rooms, has stopped, or has not answered `/health` for the idle time. *(#142, 2026-12-10: "no rooms" must hold for 30 s, so the Caddy reload of a removal does not reset the sockets its drain just sent to the next build; see ADR-0007 → Realtime pool.)*
   - It routes through Caddy, configured over an admin API on a unix socket that the room servers cannot reach.
   - It stops the VM after 15 idle minutes, and a failed round counts as idle.
   - A systemd unit, `rt-guard`, started first by the startup script, powers the VM off when no rooms have been reported for the idle time plus 10 minutes. This is the budget backstop for a broken supervisor; a game still running then ends.
6. **VM paths are per lineage:** `https://rt.<env>.game.snailz3.com/<lineage>/b/<build>` (#187, decision 2). Staging and a preview may run one build as two containers, each with its own records and manifest.
7. **Previews** (#183, decision 1; #187, decision 7).
   - The preview runs a smaller Chromium spec against itself (`apps/web/e2e-preview/`: headers, CSP, two players in a room).
   - The full Chromium suite runs on the in-runner stack (`ci.yml` → `e2e`) until previews prove stable.
   - A preview whose realtime server is unchanged runs staging's realtime build as its own container on the nonprod VM, so realtime games work in every preview. This replaces "a preview starts a realtime game only when … is affected".
8. **Full checkouts where commits are diffed** (#188). `release.yml` → `plan` and `ci.yml` → `affected` check out the full history with file contents (about 8 MB). They diff with `--no-renames`, so a moved file marks the package it left as affected too.
9. **The release identity sweeps stale previews** (#189). After each staging release, `release.yml` → `preview-sweep` runs `deploy.sh preview-cleanup` as deploy-release for every `manifests/pr-<n>.json` or `pr-<n>` tag whose PR closed more than 15 minutes ago. This catches what `preview-cleanup.yml` missed. ADR-0007's "the preview identity writes `pr-*`" stays true for writes; the release identity only removes.
10. **Web assets** (#189). Each staging and production web release carries the `assets/` of the lineage's two earlier web releases. They are recorded as the manifest's `carried` archives, and the deploy checks that one asset of each is served as that file. Previews carry none. `live-compatibility.md` rule 4's check is this release-time fetch, not an e2e test.

## Consequences

- **What this buys:**
  - The ADRs say what runs.
  - The next agent reads one rule per topic instead of an ADR plus a list of exceptions in #141's Notes.
  - Every item has tests:
    - core tests in `packages/room-server` and `packages/release-manifest`;
    - the supervisor's core;
    - `scripts/release/*.test.*`;
    - the tftests in `infra/`.
- **What it costs:**
  - The supervisor's code reaches the VM only at its next boot.
  - The guard can end a game if the supervisor is down.
  - The preview's e2e is narrower than ADR-0011 planned.
- **On acceptance:**
  - the accepting PR updates the Decision text of ADR-0003, 0006, 0007, 0008 and 0011 where an item changed it, with a dated `Amended by ADR-0027` note, a status line and a revision-log line (`docs/adr/README.md`, skill `accept-adr`);
  - it removes the "Proposed ADR" lines from #141's Notes.
- **Follow-ups** (copied into the issues when this ADR is accepted):
  - [#142](https://github.com/AndriiZakopets/pet-game/issues/142): moves of rooms in a game at safe points (Decision 2); the rollback drill.
  - [#143](https://github.com/AndriiZakopets/pet-game/issues/143): the VM-hour cap and the egress guard live in the supervisor (Decision 5).
  - [#98](https://github.com/AndriiZakopets/pet-game/issues/98): `apps/realtime-supervisor/src/core` needs its own tsconfig with `types: []` (already noted there).
- **Revisit if:**
  - previews prove stable enough for the full Chromium suite (Decision 7);
  - Node strips types under `node_modules` (Decision 3);
  - the VM needs more than 4 port blocks (Decision 5).

## Owner's verdict

- **Accepted (2026-12-10),** option 1, the pipeline as built. The owner approved ADR-0027 in chat on 2026-12-10, relayed by the orchestrator and recorded on [#141](https://github.com/AndriiZakopets/pet-game/issues/141) ("the owner approves ADR-0027 and confirms every 'owner to confirm' item"). Every "decided by agent, owner to confirm" choice of #141 and its PRs is confirmed with it.

## Revision log

- 2026-12-10, proposed (#141, PR #190).
- 2026-12-10, review round 1 of #190: Changes → ADR-0011 names the realtime pool's preview URL and Form B's drain answer.
- 2026-12-10, accepted (see Owner's verdict). Changes → ADR-0008 also names Pipeline shape item 4, which the docs sweep found still describing the full e2e suite against the preview (Decision 7). The amended ADRs' Decision text, status lines and revision logs are updated in the same PR.
- 2026-12-10, follow-up done (#142): rooms in a game move at safe points (Decision 2).
