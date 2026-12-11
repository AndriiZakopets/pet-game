# ADR-0007: Google Cloud runtime and session-safe deploys

- **Status:** Accepted (2026-12-06, after task-20's spike results and the owner's review). Amended by [ADR-0003](0003-git-workflow.md) (Accepted 2026-12-06): production promotion on release. Amended by [ADR-0027](0027-release-pipeline-as-built.md) (Accepted 2026-12-10): the pipeline as built (room record, drain, images, supervisor, VM paths, previews).
- **Date:** 2026-12-05
- **Research:** [docs/research/003-gcp-runtime-and-deploys.md](../research/003-gcp-runtime-and-deploys.md)
- **Changes:**
  - [ADR-0017](0017-platform-room-runtime.md) → "Two host pools from one image" becomes **one thin entry app per pool over a shared server package**: `apps/room-server-standard` and `apps/room-server-realtime` replace `apps/room-server`. Each game is split into a lobby-facing `manifest` and a runtime `definition`.
  - [ADR-0017](0017-platform-room-runtime.md) → "The VM starts when a game starts" becomes **the VM is started when a realtime lobby is created** (owner, 2026-12-06), so its 43–46 s start overlaps the lobby. The lobby still lives on Cloud Run and the room is still handed off at game start; Starting only waits if the VM is not ready yet.
  - [ADR-0008](0008-code-hosting-ci.md) → nothing is overruled. "Direct federation where possible" is narrowed: every deploy step uses service-account impersonation, because Cloud Run does not support direct federation.

## Context

ADR-0017 fixed two host pools:

- **standard**: Cloud Run, WebSocket only; the API, every lobby and event-driven games;
- **realtime**: an on-demand Compute Engine VM with UDP, for the platformer.

ADR-0017 also requires a shared room record store. ADR-0008 fixed GitHub Actions as the only CI/CD, with:

- build once, promote the digest;
- deploy only what changed;
- per-service rollback;
- keyless access through workload identity federation.

This decision picks the services and the release mechanism. The rules that apply:

- live sessions survive releases (`live-compatibility.md`);
- infrastructure ≈ $0–10/month (VISION);
- Google Cloud only (ADR-0016);
- a solo developer working through agents.

Facts that shape it (research → "Facts"):

- `europe-central2` is a Tier 2 Cloud Run region.
- **Open WebSockets on Cloud Run:**
  - an open WebSocket makes an instance billed;
  - it is cut at the request timeout (60 minutes at most);
  - on a traffic change, "all requests being processed will continue to completion".
- **Revisions:**
  - a revision with no traffic stays reachable at its tag URL;
  - `max-instances = 1` per revision is allowed but soft.
- **Network egress:**
  - Standard-tier egress has 200 GiB a month free per account, then $0.085/GiB;
  - Premium tier is $0.12/GiB with no free allowance in Europe.
- **Firestore's free tier** covers one database per project. TTL deletes happen within about 24 hours and are billed ($0.013 per 100k).
- **Paid alternatives are over budget:** Memorystore costs $30–39 a month, a CDN load balancer about $18, Cloud SQL about $9.
- **Firebase Hosting** is free at our scale. It has preview channels and rollback, but a release serves only its own files.
- **Containers on VMs:** the "container on a VM" feature (konlet) is deprecated in favour of `docker run` from a startup script.
- **Federation:** Cloud Run does not support direct workload identity federation.
- **TLS on the VM:** an HTTPS page cannot open `ws://`, so the realtime VM needs TLS. A reserved static IP costs about $8.76 a month while the VM is stopped, so the VM keeps an ephemeral IP that changes on every start. The owner already has a domain (2026-12-05). Let's Encrypt also issues 160-hour IP address certificates since 2026-01-15, which is the fallback.
- **Latency:** Kyiv → Warsaw is about 37 ms, Kyiv → Brussels about 42 ms. The owner measured 39 ms to a Warsaw VM on Premium tier, and **9 ms on Standard tier** (task-20).
- **Measured in task-20** (research 003 → Spike results): sockets on an old revision stay open through a deploy; at most 1 instance per revision; rooms migrate in 150–390 ms with no lost state; an instance stops being billed 20–30 s after its last socket; the 60-minute cut costs under 1 s; a stopped VM serves rooms 43–46 s after the start call; one 8-player room at 256 Hz uses about 22% of a t2d-standard-1 core.

## Options considered

1. **Cloud Run with revision tags (standard pool) + an on-demand VM with builds side by side (realtime pool)** (chosen).
   - ADR-0017's pools; scales to zero.
   - About $0.6 a month idle, about $4.4 for one 8-player room 2 hours a day.
2. **One always-on VM for everything.**
   - Simplest, but about $14.6+ a month.
   - A restart drops every room, and it contradicts ADR-0017.
3. **GKE Autopilot + Agones.**
   - Agones keeps Allocated servers through updates.
   - About $7–330 a month for its controllers depending on tuning, plus load balancers, plus Kubernetes operations.
4. **Cloud Run only.**
   - About $0–2.
   - No UDP, so it is ruled out by ADR-0005 and ADR-0017.

For the static site: Firebase Hosting (chosen, $0); Cloud Storage + CDN (about $18 for the load balancer); Cloud Run (no CDN, cold starts).

For the room record: Firestore (chosen, $0); Memorystore ($30–39); Cloud SQL (about $9.20); Cloud Storage objects (no queries; kept as the fallback).

For IaC: OpenTofu (chosen); Terraform (BSL, same HCL, runner-up); Pulumi (TypeScript, smaller agent corpus); Infrastructure Manager (runs on Cloud Build, excluded).

## Decision

### Services and region

Everything in `europe-central2` (Warsaw), except Firebase Hosting's global CDN. Belgium would save under $1 a month for about 5 ms more round trip.

| Part | Service |
|---|---|
| `apps/web` | **Firebase Hosting**: the `live` channel per environment; preview channels for PRs |
| Standard pool | **Cloud Run** service `room-standard` |
| Realtime pool | **one Compute Engine VM** `room-realtime` per project |
| Room records | **Firestore** Standard edition, `(default)` database |
| Images | **Artifact Registry** |
| Release manifests, web release archives, IaC state | **Cloud Storage**, versioned buckets |
| Secrets | **Secret Manager** |

### Standard pool (Cloud Run)

- **Settings:** 1 vCPU, 512 MiB, concurrency 1,000, request timeout 3,600 s, min instances 0, request-based billing, session affinity on.
- **Health path `/health`.** Cloud Run's front end answers `/healthz` itself with a 404.
- **`max-instances = 1` per revision.**
- **One revision per build, tagged `b-<build>`.** The main URL serves the newest promoted revision, so it handles `POST /api/rooms` and code resolution, and new rooms are born there.
  - A revision knows its own URL before it is deployed: `https://b-<build>---room-standard-<project number>.europe-central2.run.app` (verified in task-20; gcloud prints an equivalent legacy form).
- **Rooms are pinned by URL.** A room's `location.hostUrl` is its revision's tag URL. Every client of the room, joiners included, connects there.
- **Second instances: one claim path.** Every restore from the room record (a start hand-off, a drain move, a restart, a stray second instance) writes the restoring process's location with the next `epoch` under an update-time precondition. The other copy's next write fails, and it sends its members to the record's URL. There is no `location.instance` field and no `retry` answer. *(Amended by ADR-0027, 2026-12-10: one claim path, no `location.instance` or `retry`.)*

### Realtime pool (VM)

- **Machine type: t2d-standard-1** (one full core). One 8-player room at 256 Hz uses about 22% of it (task-20), so it holds about 4 such rooms; a bigger machine only when evening peaks need it.
- **Never a shared-core machine for rooms.**
- **Image:** Container-Optimized OS or Debian, with a startup script. No konlet.
- **Supervisor:** a container (Node, with the Docker socket, on the host network) whose sources the startup script writes from instance metadata at every boot. Its decisions are a pure core (`apps/realtime-supervisor/src/core/`). It:
  - runs one room-server container per wanted build of each followed lineage, each in its own port block (4 per VM);
  - removes a container that is no longer wanted once it reports no rooms, has stopped, or has not answered `/health` for the idle time; *(#142, 2026-12-10: "no rooms" must hold for 30 s. A removal reloads Caddy, and a reload resets every TLS handshake in flight; the drain that empties a container sends its players to the next build at that moment, so a removal in the same round reset six of seven bots' sockets with 1006; release run 48651386140.)*
  - configures Caddy over an admin API on a unix socket the room servers cannot reach; *(#142, 2026-12-10: every route change loads a new configuration, and each proxy route sets `stream_close_delay` (24 h) so players' WebSockets survive it. Caddy's default closed them all with 1001, which dropped every room on the VM at each release or preview change; release run 48636742850.)*
  - stops the VM after 15 idle minutes; a failed round counts as idle.

  A systemd unit, `rt-guard`, powers the VM off when no rooms have been reported for the idle time plus 10 minutes, the budget backstop for a broken supervisor. *(Amended by ADR-0027, 2026-12-10: a container plus an idle guard, not a systemd service.)*
- **One TLS reverse proxy** on 443 routes `/<lineage>/b/<build>` to each container, so staging and a preview may run one build as two containers. Each port block has its own UDP range inside 40000–40099. *(Amended by ADR-0027, 2026-12-10: per-lineage paths.)*
- **Network:** an ephemeral IP ($0 while stopped) and the **Standard network tier**: 200 GiB of free egress a month, and from the owner's PC a 9 ms round trip against 39 ms on Premium (task-20).
- **TLS: a hostname on the owner's domain** (owner, 2026-12-05).
  - The platform lives under `game.snailz3.com` (DNS at Cloudflare). Each environment project gets one delegated subdomain, for example `prod.game.snailz3.com` and `nonprod.game.snailz3.com` (final names in task-12): NS records in Cloudflare point it at a Cloud DNS zone in that project (about $0.20 a month per zone). The VM's hostname is `rt.<that subdomain>`.
  - At boot the VM reads its ephemeral IP from the metadata server and upserts its A record (TTL 60 s). Its service account can change only that zone.
  - The proxy (Caddy) gets a regular Let's Encrypt certificate for the hostname (90 days, `http-01` once the A record points at the VM, about 6 s in task-20) and keeps it on the disk, so a boot does not wait for issuance. Renewal happens on a boot inside the renewal window.
  - Fallback, if the domain path fails in task-20: a Let's Encrypt IP address certificate fetched at boot.
- **Starting the VM:** the standard pool starts it **when a room for a realtime game is created** (owner, 2026-12-06), with a custom role (`compute.instances.get`, `compute.instances.start` on this VM). Players gather in the lobby on Cloud Run meanwhile; the hand-off still happens at game start.
  - An extra lobby-only start costs about $0.05 an hour until the VM's idle stop (15 minutes without players).
  - The Starting state waits for the supervisor's health check only if the VM is not ready by the time the host presses start.
  - **Start timeout: 90 s.** A stopped VM serves rooms 43–46 s after the start call (8 starts in task-20). Suspend/resume is not used.
  - The VM's ephemeral IP changes on most starts, so clients reach it only by its hostname.

### Capacity: limits are shown, never hit as errors (owner, 2026-12-06)

- **Realtime pool:** one t2d-standard-1 admits at most **4 rooms of 8 players** (about 22% of a core each, task-20), as a configured limit. Creating a room for a realtime game checks free capacity first.
- **Standard pool:** one instance per revision holds many event-driven rooms: no simulation ticks, only messages on player actions. The ceiling is not measured; it is in the hundreds, far beyond VISION's "handful". It still gets a configured limit, with the same behaviour.
- **When a pool is full,** the lobby says so before anything starts: a localized "all game servers are busy" state with a retry. A room never fails at start or drops mid-game because of capacity.

### Room record store

- **Collection:** Firestore documents `lineages/{lineage}/rooms/{code}`, with the fields of ADR-0017 plus `epoch` and `expireAt`. *(Amended by ADR-0027, 2026-12-10: no `location.instance`.)*
- **Codes:** a room is created with an `exists = false` precondition, so a code still on record is never reissued.
- **Closing:** a closed room gets `expireAt = closedAt + 24 h`. A TTL policy on the `rooms` collection group deletes it, typically within the next 24 hours.

### `RoomHandoff`: through the room record (ADR-0017's default, confirmed)

1. At a safe point, the source writes `handoff { toBuild, epoch + 1, snapshot }` with an `updateTime` precondition.
2. It sends `migrate { hostUrl }`.
3. The first resume on the target makes the target read the record, claim the hand-off by `epoch`, restore the room and write `location`.

Release migration, the start hand-off to the VM, crash recovery (`POST /api/rooms/{code}/recover`) and the second-instance case all use this one claim path.

### Releases, drain and lineages

- **Lineages.** Each environment is a lineage: `production`, `staging`, `pr-<n>`.
- **Release manifest.** Each lineage has one manifest, a JSON object in a versioned bucket:
  - `gs://<prod>-releases/manifests/production.json`;
  - `gs://<nonprod>-releases/manifests/{staging,pr-<n>}.json`.

  It maps each deployable to commit, build and image digest (for `web`, to its release archive). An entry may also name a `candidate`: deployed dark for smoke and canary (a tagged revision, an extra container on a running VM) but given no new rooms until it is promoted to the entry's build.
- **Manifest writes:** with `--if-generation-match`. History is the object's generations.
- **Who writes:** only the release identity writes `production` and `staging`; the preview identity writes `pr-*`. The release identity also removes the manifests of previews whose PR closed more than 15 minutes ago (`release.yml` → `preview-sweep`). *(Amended by ADR-0027, 2026-12-10: the preview sweep.)*
- **Drain by pull.** Every room-server process reads its lineage's manifest at start and every 30 seconds while it holds rooms. When the build named for its pool is not its own, it drains: no new joiners; rooms migrate to the newest build at their next safe point (ADR-0017).
- **Joiners during a drain** get `migrate` to the record's URL. A draining process still answers `POST /api/rooms`, because only its tag URL reaches it once traffic has moved; such a room moves on its first join or the next poll. A lobby room moves at once. A room in a game moves at its game's next safe point, with the room snapshot in the record (`snapshot { simVersion, tick, seats, state }`, state at most 256 KiB), and the new build runs the game on from that tick; it moves only to a build whose manifest entry names the game's `simVersion` as its own (`simVersions`), because only that build can read the snapshot (ADR-0017 → Versions). Otherwise, or while in-game moves are off, it stays until its game ends (`live-compatibility.md` rule 1). In-game moves are behind the realtime server's `IN_GAME_MOVES` flag: they are switched on one release after the build that resumes snapshots, once the pipeline writes `simVersions` (#142). *(#142 part 3, 2026-12-10, owner to confirm: the pipeline reads a realtime build's `simVersions` off its own image (`main.js --sim-versions`, `deploy.sh sim-versions`) when the build is a candidate; production takes staging's entry for the same build. `promote` replaces an entry with its candidate, so the pipeline never writes `simVersions` into an older entry or a rollback target, and a build from before #142 never receives a room in a game. The VM's supervisor starts staging's room servers with `IN_GAME_MOVES=1`, from the VM's next boot; previews and production keep rooms in a game until their game ends.)* *(Amended by ADR-0027, 2026-12-10: `migrate`, `POST /api/rooms` while draining. Rooms in a game move at safe points since #142, 2026-12-10, the follow-up ADR-0027 Decision 2 named; the `simVersion` rule and the flag: #142 review round 1, owner to confirm.)*
- **Retire.**
  - A drained revision scales to zero. CI removes its tag after the drain deadline and keeps the revision for rollback.
  - A drained VM container exits.
- **Rollback is per service.** Take that deployable's entry from the previous manifest generation and release it again as a new build of the old digest.

### Deploy only what changed: images

- **Shared server shell:** `packages/room-server`, with room-core, room-protocol, game-contract and transport-ws behind it.
- **`apps/room-server-standard`** imports every game's `manifest`, `sync-event`, and the `definition` of every standard-pool game. Its image deploys to Cloud Run.
- **`apps/room-server-realtime`** imports `sync-realtime`, `transport-webrtc`, and the `definition` of every realtime-pool game. Its image deploys to the VM.
- **`games/<id>/manifest`:** id, versions, players, settings schema, `hosting.pool`, catalog and i18n keys. No simulation import.
- **`games/<id>/definition`:** the sync functions and the snapshot codec. It imports `core` and the manifest.
- **`apps/web`** imports the manifests and the lazy `client` modules.
- **The two images** are esbuild bundles of one entry each on a glibc Node 26 base, pinned by digest; `pnpm deploy` remains only for the realtime image's `node-datachannel` native module. *(Amended by ADR-0027, 2026-12-10: images are bundles.)*
- **The start hand-off snapshot** (standard → realtime) follows the N/N-1 rule, because the two servers release separately.

### Build once, promote

- **`release.yml`** builds each affected image once into the prod project's `releases` repository; nonprod pulls from it.
- **Staging:** it deploys staging from those digests, then runs smoke tests and the canary.
- **Promotion:** production is promoted only on a release, not after every staging deploy: the push-to-`main` run of `release.yml` that merges a Release PR (detected by the tag `v<version>` at the pushed commit) promotes the digests already on staging to production, updating `production.json` and deploying only the changed entries (ADR-0003 → Flow, step 4). *(Amended by ADR-0003, 2026-12-06: production promotion on release.)* *(Amended by ADR-0027, 2026-12-10: release detected by the tag.)*
- **`web`** is built once into an archive. Each deploy:
  - includes the hashed assets of the lineage's two earlier web releases, recorded as the manifest's `carried` archives and checked by fetching one asset of each (`live-compatibility.md` rule 4: a Firebase release serves only its own files); previews carry none; *(Amended by ADR-0027, 2026-12-10: carried archives; previews carry none.)*
  - writes the environment's `config.json`, so the bundle is identical in every environment.

### Environments and projects

- **Two projects under one billing account:**
  - `…-nonprod`: staging and previews; one shared realtime VM;
  - `…-prod`: production, the workload identity pool, the release image repository and the IaC state.
- **Each project gets its own Firestore free tier.** Task-8 may refine the environments.

### Per-PR previews (the `preview` job of `ci.yml`)

*(Amended by the owner, 2026-12-10, [#202](https://github.com/AndriiZakopets/pet-game/issues/202): switched off to save Actions minutes, behind one switch in `ci.yml`; on again since 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216), when the repository went public. Fork PRs get none; ADR-0011 → Previews.)*

Only affected deployables are deployed:

- **web:** `firebase hosting:channel:deploy pr-<n> --expires 7d` on the nonprod site.
- **Standard pool:** `gcloud run deploy room-standard --no-traffic --tag pr-<n>` in nonprod.
- **Realtime pool:** the image is added to `manifests/pr-<n>.json`. The nonprod VM runs it as one more container when a preview game starts. A preview whose realtime server is unchanged runs staging's realtime build as its own container, so realtime games work in every preview. *(Amended by ADR-0027, 2026-12-10: realtime in every preview.)*
- **Unaffected deployables** use staging's entries.

On PR close, a job removes the tag, the channel and the PR manifest. Preview images expire through a 7-day cleanup policy. Previews cost $0 idle.

### IaC: OpenTofu

- **OpenTofu** with the GCS backend (native locking) and state encryption.
- **Layout:**
  - `infra/bootstrap/`: projects, billing link, budget alert, state bucket, workload identity pool and provider, deploy service accounts. Applied once by the owner.
  - `infra/modules/` and `infra/envs/{nonprod,prod}/`: everything else.
- **In CI:** `tofu plan` on PRs, `tofu apply` in `release.yml`.

### Workload identity federation (in `infra/bootstrap`)

- **Pool and provider:** pool `github` in the prod project; provider `github-actions` with issuer `https://token.actions.githubusercontent.com`.
- **Attribute condition:** `assertion.repository_id == '1485001503' && assertion.repository_owner_id == '37348551'`.
- **Attribute mapping:**
  - `google.subject = assertion.sub`;
  - `attribute.ref`, `attribute.event_name`, `attribute.workflow_ref = assertion.job_workflow_ref`;
  - a derived `attribute.deploy_role`:
    - `release` when `job_workflow_ref == 'AndriiZakopets/pet-game/.github/workflows/release.yml@refs/heads/main'`;
    - `preview` for `pull_request` events;
    - otherwise `none`.
- **Two service accounts**, impersonable only by `principalSet://…/attribute.deploy_role/<role>`:
  - **`deploy-preview`** (nonprod):
    - preview deploys: the tagged Cloud Run revisions, the `previews` repository, Hosting channels, `manifests/pr-*`;
    - read-only access to both projects and the state bucket, for `tofu plan`.
  - **`deploy-release`** (prod): deploys and `tofu apply` in both projects.
- **Service-account impersonation for every deploy step** (Cloud Run requires it). No keys; the names are repository variables.

### What the spike confirmed (task-20)

Details in research 003 → Spike results.

1. Sockets on an old revision stay open after a deploy, and the revision stays reachable at its tag URL: **confirmed** (0 disconnects).
2. `max-instances = 1` holds in practice: **confirmed** (at most 1 instance per revision in every minute).
3. Drain and hand-off through the room record on Cloud Run: **confirmed** (330–389 ms away, no lost state).
4. Idle billing after the last socket: **20–30 s**, not 15 minutes.
5. The 60-minute cut is absorbed by resume: **confirmed** (771–915 ms).
6. VM start time: **43–46 s**, start timeout 90 s.
7. Two builds side by side on the VM: **confirmed** (146 ms away, no lost state); WebRTC runs in a container.
8. TLS with a hostname on the owner's domain (the A record update at boot, the certificate on disk, and the time both add to the start): **confirmed**. The A record is updated at 27 s of uptime, and the certificate on disk adds nothing to the 44–46 s start. Works from an HTTPS page.
9. CPU of one 8-bot room: **about 22%** of a t2d-standard-1 core.
10. Standard against Premium network tier round trip: **Standard 9 ms, Premium 39 ms** from the owner's PC.

If an item fails, this ADR is revised before acceptance.

## Consequences

**Easier**

- **About $0.6 a month idle.** About $4.4 for one 8-player room 2 hours a day; about $6.4 for five 4-player rooms every evening.
- **Releases cost no rooms.**
  - Old builds keep their rooms in both pools until a safe point.
  - Joiners find old rooms through the record.
- **One mechanism for many moves.** The same claim path serves release migration, the start hand-off, crash recovery and Cloud Run's stray second instance.
- **A one-game fix redeploys one pool.**
  - The standard image drops the native WebRTC module.
  - A realtime release while the VM is stopped is just a manifest update.
- **Previews are free when idle,** and per PR for every affected deployable.
- **No keys anywhere.** Production credentials exist only for `release.yml` on `main`.

**Harder**

- **More to own:**
  - a VM supervisor, a reverse proxy and a certificate step;
  - a drain loop and a manifest format;
  - CI must carry old web assets forward.
- **Two images and a manifest** per environment to reason about. A cross-pool snapshot contract (N/N-1).
- **Cost risks:**
  - Realtime egress fits only on the Standard tier, and with full 256/256 snapshots, five 8-player rooms every evening would cost about $33.
  - ADR-0005's delta snapshots must land before such usage.
- **Each Node process uses one core.** More than about four 8-player rooms per build need more processes (task-12).
- **Cloud Run's free tier** is shared by production, staging and previews.

**Follow-ups**

- **task-20:** the spike items above; results folded into this ADR before acceptance.
- **task-12:**
  - `packages/room-server`, `apps/room-server-standard`, `apps/room-server-realtime`, `games/<id>/{core,client,manifest,definition}`;
  - `infra/` with OpenTofu, including bootstrap and federation;
  - the VM supervisor, proxy and certificate step;
  - the drain loop, the manifests, the preview job and the release job per this ADR;
  - carrying web assets forward;
  - check the CEL `deploy_role` mapping;
  - measure delta-snapshot egress against the wire-size budget (`engineering.md` → Netcode);
  - capacity limits per pool and the lobby's "all game servers are busy" state;
  - multiple room processes per build if needed.
- **task-8:** confirm the two projects and the lineage naming; e2e on preview channels.
- **task-9:** Terraform MCP server (provider docs) and Cloud Run MCP within these identities.
- **task-10:** budget alerts; Standard-tier egress and Cloud Run free-tier usage; billable instance time; certificate renewal failures.
- **task-11:** lint rule: a game's `manifest` never imports its `core`; only `apps/room-server-realtime` imports `transport-webrtc`.

**Revisit if**

- Task-20 shows old-revision sockets are cut on deploy. Then use one service per build: `room-standard-<build>`, each at 100% traffic, with the API service forwarding.
- Realtime egress passes 150 GiB a month (75% of the free Standard tier).
- A second realtime game needs a different machine shape.
- Cloud Run instance time for event-driven rooms passes $3 a month (ADR-0017's trigger).
- Firestore writes approach the free tier.

## Owner's verdict

- **2026-12-05:**
  - The task is split: the live spike moves to task-20.
  - This ADR is accepted only after task-20's results.
- **2026-12-05, first review of the open questions:**
  - Costs stay as modelled; if realtime play gets expensive, lower the tick rate or the snapshot size later.
  - TLS: the owner has a domain; use a hostname on it instead of an IP certificate.
  - Two projects, nonprod and prod. Nonprod must stay cheap: it is left in place, because it costs about $0.5 a month idle (the stopped VM's disk, images and buckets) and tearing it down after each test would save cents for a slower, riskier setup.
  - Region: Warsaw stays.
  - Pending: Standard network tier (explained again to the owner) and the direction of this ADR for task-20.
- **2026-12-05:** the owner asked to start task-20 on this direction.
- **Pending after the spike's first results:** TLS through the owner's domain (item 8); Standard tier, now measured faster as well as cheaper.
- **2026-12-06:** start the realtime VM when a realtime lobby is created, not when the game starts. Domain: `snailz3.com` (DNS at Cloudflare); the platform lives under `game.snailz3.com`, and environment subdomains are delegated to Cloud DNS.
- **2026-12-06: accepted.** Standard network tier confirmed ("there everything is unambiguous"). All ten spike items held (research 003 → Spike results).

## Revision log

- 2026-12-06, accepted (see Owner's verdict).
- 2026-12-10, amended in place ([#155](https://github.com/AndriiZakopets/pet-game/issues/155), ADR-0025's rule): Build once, promote → Promotion states that production is promoted on a release (ADR-0003).
- 2026-12-10, amended by ADR-0027 (Accepted): second instances, the room record's fields, the supervisor, the proxy paths, who writes, joiners during a drain, the images, promotion detection, `web`'s carried assets and realtime in previews state the pipeline as built (#141).
- 2026-12-10, amended by the owner ([#202](https://github.com/AndriiZakopets/pet-game/issues/202)): per-PR previews switched off (note under Per-PR previews).
- 2026-12-11, amended by the owner ([#216](https://github.com/AndriiZakopets/pet-game/issues/216)): per-PR previews on again, never for fork PRs (note under Per-PR previews).
- 2026-12-10, follow-up done ([#142](https://github.com/AndriiZakopets/pet-game/issues/142)): Joiners during a drain states that rooms in a game move at their next safe point, only to a build that names their game's `simVersion`, behind the `IN_GAME_MOVES` flag, which ADR-0027 Decision 2 left to #142.
- 2026-12-10, #142 part 3: Joiners during a drain notes where `simVersions` come from (the build's own image, never backfilled) and that staging runs with `IN_GAME_MOVES=1`.
