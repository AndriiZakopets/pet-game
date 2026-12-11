# Release and rollback

The generic procedure, how it maps onto the Google Cloud services of ADR-0007 (Accepted; verified live in task-20) in "On Google Cloud", and the pipeline that runs it in "Pipeline" below. Every step is automated by `.github/workflows/release.yml`; the manual commands exist for emergencies only.

## Terms

- **N** — the version currently serving rooms. **N+1** — the version being released.
- **Safe point** — a moment where a room's state is a small snapshot (between levels/rounds, in the lobby). Rooms move between versions only at safe points.
- **Health signals (SLIs)** compared between N+1 and N:
  - room crash rate (rooms ended by a server error)
  - server error rate and unhandled exceptions
  - tick duration p95 vs tick budget
  - player reconnect rate and join success rate
  - client error rate (reported from browsers)

## Release

| Stage | What happens | Exit condition |
|---|---|---|
| 0. Pre-flight | CI green; data/snapshot changes are expand-only; protocol N-1 compatibility tests pass. | All checks pass, else release blocked. |
| 1. Deploy dark | N+1 deployed with **zero** player traffic. Static assets uploaded next to N's (both remain). | N+1 healthy. |
| 2. Smoke | Bots create rooms on N+1 and play a scripted level, reconnect, switch locale. | Bots finish without errors. |
| 3. Canary | A share of **new** rooms is created on N+1. Existing rooms stay where they are. Low-traffic rule: when too few real rooms exist for statistics, the canary is time-boxed (5 minutes on staging, ADR-0011) with bots playing continuously on N+1 alongside any real rooms. | SLIs of N+1 within thresholds of N for the whole window. |
| 4. Promote | All new rooms go to N+1. Clients on old bundles get a "new version — reload at next safe point" signal. | — |
| 5. Drain N | Rooms on N finish, or migrate to N+1 at their next safe point. A drain deadline caps the wait. | N has zero rooms, or the deadline is reached and remaining rooms migrate. |
| 6. Retire N | N scaled to zero. Its image and static assets are **kept** (at least the last 3 releases) for rollback. | — |

## Rollback

The decision is automatic: any SLI breaching its threshold during stages 2–5 triggers it. A human (or an agent via the pipeline) can also trigger it manually with one command.

| Scenario | Response |
|---|---|
| **A. Smoke fails (stage 2)** | Release aborted. N+1 never saw players. Delete N+1, open a bug task. |
| **B. Canary fails (stage 3)** | Stop creating rooms on N+1 immediately. Rooms already on N+1 migrate back to N at their next safe point (possible because of expand/contract rule 6); a room that crashed restores from its last safe-point snapshot on N and clients reconnect. N+1 drains and is removed. Bug task opened with the SLI evidence. *As built (#142, 2026-12-11): the canary runs dark (`smoke --repeat-for` on the tag URL; no player reaches N+1), so a canary failure is handled as A: the candidates and the dark tag go. Migrate-back applies only after promotion (C), and has no drill yet ([#211](https://github.com/AndriiZakopets/pet-game/issues/211)).* |
| **C. Problem after promotion, N still draining (stages 4–5)** | Same as B: N is still alive, so new rooms are pointed back to N and N+1's rooms migrate back at safe points. |
| **D. Problem after N was retired (after stage 6)** | Re-release the previous image as a new build through the same pipeline (express mode: smoke + short canary). The image is retained, so no rebuild is needed. Alternative when the fix is trivial: roll forward with a hotfix (ADR-0003 hotfix flow). |
| **E. Bad data migration** | Roll back code only. Expand steps never remove data, and contract steps ship in a later, separate release, so the old code still works with the current data. |
| **F. Broken client bundle only** | Point static hosting back to the previous release (assets are retained). The server stays as is because protocol N-1 compatibility holds. |

After any rollback: incident note in the bug task (what broke, which signal caught it, time to detect, time to recover), and a regression test before the fix ships.

## On Google Cloud (ADR-0007)

### Deployables

| Deployable | Runs on | Released as |
|---|---|---|
| `web` | Firebase Hosting | a release on the environment's site; carries the hashed assets of the last 3 releases |
| `room-server-standard` | Cloud Run `room-standard` (`max-instances = 1` per revision) | a new revision tagged `b-<build>` |
| `room-server-realtime` | the on-demand VM `room-realtime` | a new container next to the old one on the VM |
| `infra` | OpenTofu | `tofu apply` by the release identity |

Only deployables marked affected are released (ADR-0008). Each environment (lineage) has a **release manifest**, `gs://<project>-releases/manifests/<lineage>.json`, that maps each deployable to commit, build and image digest. Room-server processes read it every 30 s: a process whose build is no longer the one named for its pool **drains**.

### Stages per deployable

| Stage | `web` | `room-server-standard` | `room-server-realtime` |
|---|---|---|---|
| 1. Deploy dark | Deploy to a channel (staging: preview channel; production: `hosting:clone` prepared, not yet live) | `gcloud run deploy --no-traffic --tag b-<build>`: reachable only by its tag URL | Push the image and write it as the entry's `candidate`: a running VM starts it as an extra container that gets no new rooms; a stopped VM is not started (the staging smoke in stage 2 starts it) |
| 2. Smoke | Bots load the channel against the current servers | Bots create rooms via the tag URL and play | Bots start a realtime game on the candidate's build path (production: only if the VM is running; staging when the release also has a `room-standard` build, the only one that hands off to the candidate: [#200](https://github.com/AndriiZakopets/pet-game/issues/200)) |
| 3. Canary | Time-boxed: bots play on staging; production canary is the live switch with automatic rollback | Optional: a share of `POST /api/rooms` to the new revision (traffic split); otherwise time-boxed bots | Bots start realtime games on the new build while real rooms stay on N |
| 4. Promote | Make the release live; clients on old bundles get "reload at next safe point" | Write the manifest entry, move 100% of main-URL traffic to the new revision: new rooms are born there | Promote `candidate` to the entry's build in the manifest: new realtime games start on it |
| 5. Drain N | Old assets stay in the next 3 releases | Processes on N see the manifest, drain, and hand rooms off through the room record at safe points; joiners re-resolve | The old container drains the same way, on the same VM |
| 6. Retire N | Firebase keeps the configured number of releases | N scales to zero; CI removes its tag after the drain deadline; the revision is kept | The supervisor stops the drained container; the image stays in Artifact Registry |

When the realtime VM is stopped, a realtime release is only stage 4: the next start runs the new build.

### Rollback per scenario

| Scenario | On Google Cloud |
|---|---|
| A. Smoke fails | Remove the tag (or never write the manifest entry); delete the preview channel. No player saw it. |
| B. Canary fails | Set the manifest entry back to N (previous object generation). N+1 processes see it and drain back to N at safe points; a crashed room recovers from its record on N. |
| C. After promotion, N still draining | Same as B; for `room-standard` also move main-URL traffic back to N's revision. |
| D. After N was retired | Release N's digest again as a new build (`<build>-rN`) through the pipeline in express mode; the image is still in Artifact Registry and the revision may still exist. A realtime image from before #142 part 3 cannot print its `simVersions`: set `REALTIME_SIM_VERSIONS` to `""` (no room in a game moves to it) or to its old manifest entry's value, or the release fails reading them (`release-lineage.sh` header). |
| E. Bad data migration | Roll back code only, as above; room records and snapshots are expand/contract. |
| F. Broken client bundle only | `firebase hosting:rollback` to the previous release (or redeploy its archive); servers untouched. |

Rollback is per deployable: the other entries of the manifest are not touched.

## Pipeline (`release.yml`)

Every push to `main` runs `.github/workflows/release.yml`, one run at a time (concurrency group `release`, never cancelled). Its jobs:

| Job | What it does | Code |
|---|---|---|
| `gate` | Stage 0: deploys only a commit a PR merge produced whose PR CI passed; a Release PR commit waits for its own `ci.yml` push run. Any other commit fails the run and opens an issue "Release gate alarm" (ADR-0008). | `scripts/release/check-gate.ts`, `gate.ts` |
| `release-please` | Keeps the Release PR current; after the owner merges it, tags `vX.Y.Z` and makes the GitHub Release. Tells `promote` whether this commit carries the tag. | `release-please-config.json` |
| `plan` | The deployables affected since the commit staging last released (`commit` in `manifests/staging.json`), plus any staging has no entry for; release-please's own files mark nothing. | `scripts/release/affected.ts` |
| `infra` | `tofu plan` of `infra/envs/prod`, then `nonprod`; applies a root only when its plan has changes. | |
| `build` | Builds each affected image once (`apps/room-server-*/Dockerfile`) into prod's `releases` repository, tagged with the commit, and the web shell into `gs://<prod>-releases/web/<build>.tar.gz`. Build id: `<commit 7>-r<run number>`. | |
| `staging` | Stages 1–4 on staging, below, with bots playing through them when the release contains a room server (deploy-during-game, Form B). With nothing affected it only records the commit in the manifest. | `scripts/release/release-lineage.sh`, `tests/release/src/form-b.ts` |
| `promote` | When this commit carries the release tag and staging released the tag commit or its parent with no candidate pending: production gets each deployable whose build differs from staging's, by the same digest and archive, through stages 1, 2 and 4. | `scripts/release/promote.sh` |

Stages 1–4 of one lineage (`release-lineage.sh`, its Google Cloud steps in `scripts/release/deploy.sh`):

1. **Deploy dark.** `room-standard`: `gcloud run deploy --no-traffic --tag b-<build>` with every revision setting (1 vCPU, 512 MiB, concurrency 1,000, timeout 3,600 s, 1 instance per revision, CPU throttling, session affinity, the `room-standard` account, `HOST=0.0.0.0`) and the lineage's environment (`LINEAGE`, `BUILD`, `PUBLIC_URL` = the tag URL, `ALLOWED_ORIGINS`, `ROOM_STORE=firestore`, `MANIFEST_URL`, `REALTIME_URL`, `REALTIME_VM`). Realtime: the build's VM path `https://rt.<env>.game.snailz3.com/<lineage>/b/<build>`, which the VM's supervisor serves once the manifest names the build, and the build's `simVersions`, read off its own image (`deploy.sh sim-versions`; production takes staging's entry for the same build), so a draining build moves a room in a game only to a build that can read its snapshot. Web: the archive with this environment's `config.json` on the Hosting channel `release`, plus the `assets/` of the lineage's two earlier web releases (the manifest's `carried`), so open tabs keep loading their lazy chunks (`live-compatibility.md` rule 4); the deploy then checks that the channel serves one asset of each carried release as that file, not the app shell. Each goes into the manifest as its entry's `candidate` (`--if-generation-match`); the room servers' candidates are written before the dark revision starts, because a process that reads a manifest naming neither its build nor its candidate drains at once.
2. **Smoke.** `pnpm --filter @pet-game/bots smoke` against the tag URL: `/health` names the build, a probe-event room is created and two players join it. Staging also runs it with `--game=probe-realtime` against the same tag URL: two bots play the probe squares through the start hand-off on the realtime candidate (or the current realtime build when the release has none), over the WebSocket game channel only, so the UDP/WebRTC path is not covered. New rooms are started for up to 8 minutes while a stopped VM boots ([#197](https://github.com/AndriiZakopets/pet-game/issues/197)). A release without a `room-standard` build skips it, since the live build would hand off to the current realtime build rather than the candidate ([#200](https://github.com/AndriiZakopets/pet-game/issues/200)). Web: the channel serves the build (`/build.txt`), its `config.json` and the app shell.
3. **Canary** (staging only): the smoke every 20 s for 5 minutes.
4. **Promote.** The manifest's candidates become its builds and it records the commit; processes on older builds see it within 30 s and drain. Then all of `room-standard`'s main-URL traffic goes to `b-<build>`, tags older than the previous build are removed (stage 6; revisions stay), and the channel is cloned to the live site.

A failure in stages 1–3 drops the candidates from the manifest and removes the dark tag (scenario A): nothing reached players.

A failed promotion leaves production untouched; once staging is green at the tag commit or its parent and has no Form B hold on a build it still runs, `gh workflow run release.yml --ref main` retries it. If staging has moved past the tag, the release goes out with the next Release PR.

**A release the gate refused.** The gate (stage 0) refuses a Release PR commit whose own `ci.yml` push run did not end in success, so nothing is built, staged or promoted, and a "Release gate alarm" issue opens. The usual cause is a red `ci.yml` on that commit, not the release itself. Release 0.1.0 ([#185](https://github.com/AndriiZakopets/pet-game/pull/185), commit 6c182f3) was refused this way: release-please writes `.release-please-manifest.json` as `{".":"0.1.0"}`, which `oxfmt --check .` rejects ([#227](https://github.com/AndriiZakopets/pet-game/issues/227)); `.oxfmtrc.json` now ignores that file (`CHANGELOG.md` is Markdown, which oxfmt ignores already, and `package.json` with the added `version` passes). To get a refused release to production: fix the cause through a normal PR (`fix(...)`); `release.yml` runs for that merge and release-please updates the open Release PR, or opens the next one when none is open, with the refused release's changes plus the fix; the owner merges it, which tags the next version and releases it. Do not dispatch `release.yml` for it: a dispatch retries a promotion, and the gate refuses a commit whose CI failed. The refused tag, if release-please made one, stays in history and is never promoted.

**A Release PR gets no PR checks.** release-please opens the Release PR with the workflow's `GITHUB_TOKEN`, and GitHub starts no workflow for what that token pushes, so `ci.yml` does not run on the Release PR (only the checks that start from the branch's other events show; #185 had just `cleanup`). Its commit is first checked by the `ci.yml` run of the push to `main` after the merge, and the gate waits for it. A tool that makes CI run on the Release PR needs a personal token or a GitHub App, which is a secret and a settings change the owner would have to approve ([ADR-0003](../adr/0003-git-workflow.md)); until then, a red push run after the merge blocks that release and the fix goes out as above. Files release-please writes must therefore pass the format check as written; when release-please's output changes (a new version of it, another file), run `pnpm format:check` on a tree with its output before it lands.

**Deploy-during-game (Form B, staging).** Before stage 1, bots join staging's current build: 4 in a probe-event lobby when the release contains the standard server, then 7 in a probe-realtime game when it contains the realtime server. After stage 4 every bot must follow its room to the new build within 5 minutes, with the same room, `playerId` and seat and a resume gap of at most 2 s. The game's ticks must go on from where the old build stopped (ADR-0011 assertions 1–4); the report is JSON in the `staging` job's log.

Form B holds what it has not passed. Before anything else it records the release's room-server builds on staging's manifest as `unjudged` (`formB.held`). After the release it judges each part on its own and records the verdict on that part's build: `passed`, which lifts that build's hold and no other, `failed` when an assertion failed, or `unjudged` when the part judged nothing of the new build. The job fails unless every part passed. While a held build is one staging runs, `promote` refuses production: in this run, in a dispatch retry, and with a later Release PR, since neither releases a room server again. A later release of that room server replaces the build, and the old hold no longer applies. A release Form B skips records nothing: one that contains no room server, or whose pools staging does not run yet. The report's `verdicts` give each part's verdict and reasons; each bot's `lastMove` splits a slow move into socket open, `welcome` and the room again. A slow `openMs` points at Cloud Run's routing after a traffic change; a fast `welcomeMs` with a slow `resumedMs` points at the server's claim of the room. In release run 48636742850 the four lobby bots' gaps (about 10.2 s) were within 3 ms of each other, which points at one wait they shared rather than four separate connections.

- **`unjudged`:** Form B judged nothing of the build. Either:
  - the job timed out or was cancelled, or a manifest read or write failed;
  - `notStarted`: "did not start playing on staging's N (infrastructure)". Room creation failed or the realtime VM did not come up; the release itself still ran.
  - `untested`: "N kept the realtime room in its game". No bot moved and none reached the new build, so the move into it was not tested. Usually the old realtime build runs without `IN_GAME_MOVES`, because its VM booted before the supervisor set the flag (the first release after #142 part 3, or a VM a preview kept running); this applies only while N's `/health` does not report `inGameMoves: true` (a build from before #206 reports nothing). If N reported it on and still kept the room, the part is `failed`. The room stays until its game ends, and rule 1 (it stays and plays on: every bot still playing on N, no error) is still checked. The VM takes the flag at its next boot.
- **`failed`:** an assertion failed; read the part's `failed`. "control channel closed: 1001" on every realtime bot at once was Caddy closing WebSockets on a route reload, fixed by `stream_close_delay` (see Realtime VM). "control channel closed: 1006" on bots whose `lastMove.openMs` is `null` means their socket to B never opened: Caddy reset the handshake, as a reload in the hop did before the 30 s wait (see Realtime VM).
- **To lift a `failed` hold:** fix forward through a PR whose release passes Form B, or roll staging back (scenario B). There is no override.
- **To lift an `unjudged` hold:** `gh workflow run release.yml --ref main -f form_b_rerelease=true`, dispatched only when no other release run is running or waiting. It releases staging's current room-server images again as new builds, with Form B judging the move to them (`scripts/release/form-b-rerelease.sh`, scenario D's re-release). That is a move from an image to itself: it shows that Form B can run again, not that the held build is safe. So it refuses while any build staging runs is held `failed`, when nothing is held, and when the run would build something new (`plan` stops it first; release that normally). The new builds keep staging's recorded commit, so a release tag on a later commit cannot promote them until the next normal release ([#203](https://github.com/AndriiZakopets/pet-game/issues/203)).

Per-PR previews are on (switched off in [#202](https://github.com/AndriiZakopets/pet-game/issues/202), on again in [#216](https://github.com/AndriiZakopets/pet-game/issues/216); `ci.yml`'s header says how to switch them, and while off, `preview`, `preview-cleanup.yml` and `preview-sweep` all skip). Fork PRs never get one: `preview` and `preview-cleanup.yml` skip them (`scripts/checks/fork-guard.ts`). Previews (`ci.yml` → `preview`, `scripts/release/preview.sh`) use the lineage `pr-<n>` in nonprod: stage 1 and 2 only, with the tag `pr-<n>` and the Hosting channel `pr-<n>` (never traffic, never the live site); a room server the PR does not change comes from staging's manifest (a realtime build then runs on the nonprod VM as the preview's own container, at `/pr-<n>/b/<build>`). `preview-cleanup.yml` removes the tag, the channel and `manifests/pr-<n>.json` when the PR closes. `release.yml` → `preview-sweep` removes what that run missed: after every staging release it runs the same cleanup for each `manifests/pr-<n>.json` or `pr-<n>` tag whose PR is no longer open.

**Realtime VM** (`infra/modules/realtime-pool`, `apps/realtime-supervisor`). The standard pool starts the VM when a room for a realtime game is created (`REALTIME_VM`, `instances.start`), and a start waits up to 90 s for the build's `/health`. At boot, `startup.sh` runs the supervisor in a Node container. The supervisor points `rt.<env>.game.snailz3.com` at the boot's address and runs Caddy (TLS, `/<lineage>/b/<build>` to each build). Each route change loads a new Caddy configuration; `stream_close_delay` (24 h) keeps the players' WebSockets open across it, where Caddy's default closes them all with 1001 (release run 48636742850). Every 5 s it reads the followed manifests (nonprod: staging and every `manifests/pr-<n>.json`) and runs one room-server container per wanted build and candidate; staging's get `IN_GAME_MOVES=1`. Each container gets a port block: HTTP port 8081–8084 and 25 UDP ports inside 40000–40099. A container that is no longer wanted is removed once it has reported no rooms for 30 s, stops, or has not answered `/health` for the idle time. The 30 s matter because a removal reloads Caddy, which resets every TLS handshake in flight, and a drain empties a container by sending its players to the next build (release run 48651386140). A change to `apps/realtime-supervisor` releases the realtime server too, so Form B plays through it. Two limits until [#209](https://github.com/AndriiZakopets/pet-game/issues/209): Form B tests the new supervisor only if staging's VM boots for its game, so merge such a change while the VM is stopped (`/healthz` on `rt.nonprod.game.snailz3.com` does not answer); and production's VM runs it from its next boot whatever Form B found. Each such change also promotes a new realtime build of an unchanged image, which drains production's live rooms to it. The VM stops itself after 15 idle minutes, counted from the last round that saw rooms, so failing rounds count as idle. A guard started by `startup.sh` (systemd unit `rt-guard`) powers the VM off when the supervisor has reported no rooms for the idle time plus 10 minutes: a supervisor that is down or cannot call the stop API cannot keep the VM running, though a game still running then ends. Cost guards (ADR-0013 → Cost guards, `apps/realtime-supervisor/src/core/guards.ts`): once a minute the supervisor adds this boot's VM hours (counted twice until a room has played on the boot) and the VM's sent bytes to `ops/vm-hours-<yyyy-mm>` and `ops/egress-<yyyy-mm>` (UTC month) in the project's Firestore, and reads `ops/brake`. From the VM-hour cap − 0.75 h, at the egress share or with the brake on, it stops the VM once it has reported no rooms for a minute, so a boot into a guarded month stops within a minute; at the cap, or 30 minutes after the brake was set, it stops the VM even with rooms. Each guard that starts acting, a cap missing or unusable in metadata, and the first failed guard check of a boot or after a success each send an Error Reporting email. Caps: 80 h and 160 GiB in prod, 12 h and 20 GiB in nonprod (`infra/modules/environment` → `cost_caps`). Staging's realtime games failing with `start-failed` while the VM stops within a minute of each boot means nonprod reached a cap: the supervisor's `cost guard` log line says which; the counters start again on the 1st (UTC). Caddy's admin API listens on a unix socket that only the supervisor's container mounts, so the room servers on the host network cannot change its routes. The supervisor's code reaches the VM as instance metadata through `tofu apply` and takes effect at the next boot. The first boot in an environment writes the `rt.` record for the first time: resolvers that asked during that boot cache the NXDOMAIN for 300 s (the zone's negative TTL), so starts fail with `start-failed` for up to 5 minutes, even with the VM healthy; later boots only change the address (TTL 60 s). Nonprod is past it; production's first start is [#198](https://github.com/AndriiZakopets/pet-game/issues/198). To look at a running VM: `gcloud compute ssh room-realtime --tunnel-through-iap`, then `docker ps` and `docker logs rt-supervisor` (also in Cloud Logging: every container on the VM logs through Docker's json-file driver, and COS's logging agent sends it as log `cos_containers` on resource `gce_instance`, JSON lines parsed with their `severity`, so the supervisor's and the room servers' `ERROR` lines reach Error Reporting; `gcloud logging read 'log_id("cos_containers") AND jsonPayload.component="realtime-supervisor"' --project=<project>`).

Not in the pipeline yet: a production smoke that starts a realtime game ([#198](https://github.com/AndriiZakopets/pet-game/issues/198)). SLI-based automatic rollback needs the metrics of [#143](https://github.com/AndriiZakopets/pet-game/issues/143).

## Practice

An untested rollback is not a rollback, so a drill rolls back a deliberately failing build on staging every week.

**Rollback drill** (`release.yml` → `rollback-drill`, `scripts/release/rollback-drill.sh`, `tests/release/src/drill.ts`). It runs on Tuesdays at 05:17 UTC, or by hand with `gh workflow run release.yml --ref main -f rollback_drill=true`; such a run is named "rollback drill" and runs only the `rollback-drill` job. It lives in `release.yml` because only that workflow on `main` may deploy (`infra/bootstrap/wif.tf`).

1. It skips (the job passes; its log names the release) while a release run is queued, waiting or in progress, and tries again at its next slot. A release that starts while a drill runs waits in `gate` for up to 42 minutes (the drill job's 32-minute timeout plus time queued), so neither cancels the other (`scripts/release/drill-guard.ts`; separate concurrency groups `release` and `rollback-drill`).
2. Bots join staging's current build (N), as in Form B: 4 in a probe-event lobby, and 7 in a probe-realtime game when staging has a realtime build.
3. It releases staging's current images again as build `<sha7>-d<run>`, with `FAULT_INJECTION=probe-event:1` on the dark standard revision: its first probe-event room (the smoke's) is created, every later one gets 503 `fault-injected`. So the smoke passes and the canary fails, and `release-lineage.sh` drops the candidates and the dark tag. The release runs under a 15-minute deadline, which ends inside the job's 32-minute timeout even after the bots' slowest start: a hung release gets TERM, and its trap rolls back the same way (so does a cancelled run's signal). Because the canary runs dark, no player ever reached the failing build: the as-built response is scenario A's, and the drill proves it on a canary.
4. It passes only if the release failed on the injected fault after the line `release-lineage: canary`, staging's manifest entries are what they were (no candidate left), room-standard no longer has the tag `b-<build>`, and every bot on N kept assertions 1–3 (same room, `playerId` and seat on N's URL; a realtime game still playing). A failure prints the problems in a JSON report in the job's log; a red drill means rollback is broken, so treat it like a failed release.

`FAULT_INJECTION=<gameId>:<rooms>` makes a standard room server refuse room creation for that game after `<rooms>` rooms. `deploy.sh` and the server both refuse it on production. The drill proves scenario A on a canary, not B's or C's migrate-back ([#211](https://github.com/AndriiZakopets/pet-game/issues/211)).

**A left-over candidate.** A release killed before its trap ran (a runner lost, `kill -9`) leaves its candidates in the manifest, and the next release's promote would make them N. So `release-lineage.sh` refuses to start while the manifest names a candidate and prints them. Fix it as `deploy-release` (the owner; agents have no credentials):
- `deploy.sh manifest-get <lineage> m.json` prints the generation;
- `node scripts/release/manifest.ts drop-candidates m.json`;
- `deploy.sh manifest-put <lineage> m.json <generation>`;
- `deploy.sh untag <lineage> <build>` for the room-standard candidate's build.

Then re-run the release. On production (a promote killed mid-run) this is a manual change outside the pipeline: only the owner makes it, as an emergency fix, with an incident note in a bug task (Rollback → After any rollback). Agents never touch production. [#212](https://github.com/AndriiZakopets/pet-game/issues/212) moves both cases into the pipeline as a `release.yml` dispatch.

## Sources

- Google SRE Workbook — Canarying Releases: https://sre.google/workbook/canarying-releases/
- Martin Fowler — Parallel Change: https://martinfowler.com/bliki/ParallelChange.html
- Agones — fleet updates and game server lifecycle: https://agones.dev/site/docs/
- Google Cloud facts behind "On Google Cloud": [docs/research/003-gcp-runtime-and-deploys.md](../research/003-gcp-runtime-and-deploys.md)
