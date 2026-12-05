---
id: task-3
title: Choose the Google Cloud runtime and a session-safe deploy strategy
status: To Do
phase: A
labels: [research, infra, spike]
dependencies: [task-1, task-2, task-13]
created: 2026-12-05
---

## Goal

Decide which Google Cloud services run each part (static site, API/lobby, game rooms, storage) and exactly how a release reaches production without interrupting rooms in progress — within the budget and with the best developer experience for a solo developer working through AI agents.

## Context

- `docs/adr/0016-google-cloud.md` (Google Cloud only — no other hosting platforms)
- `docs/VISION.md` (budget ≤ $30 total incl. AI subscription → infra ≈ $0–10/month; free tiers first; region)
- `docs/standards/live-compatibility.md`, `docs/runbooks/release-and-rollback.md`
- ADRs from task-1 and task-2

## Deliverables

- `docs/research/003-gcp-runtime-and-deploys.md`
- Spike in `prototypes/deploy-spike/`: a minimal room server on the leading candidate (and the runner-up if close), with a script that redeploys while a bot is connected, recording what the bot experiences.
- `docs/adr/0007-runtime-and-deploys.md` (Proposed)
- `docs/runbooks/release-and-rollback.md` updated with how each stage and rollback scenario maps onto the chosen services

## Acceptance criteria

- [ ] Game rooms: compares Cloud Run (WebSockets, 60-min request limit, session affinity, concurrency, min/max instances, revision tags for version pinning), a single Compute Engine VM (blue/green with drain), and GKE Autopilot/Agones (for the record, with cost).
- [ ] Static site and API/lobby: compares Firebase Hosting, Cloud Storage + Cloud CDN, Cloud Run.
- [ ] Room record store (ADR-0017 needs a shared store from the start): Firestore free tier vs alternatives such as Memorystore (for the record, with cost), including the TTL policy.
- [ ] Answers with sources: how all players of one room reach the same process; what happens to open WebSockets on an old revision during a deploy; how a joiner reaches a room living on the old version.
- [ ] Monthly cost for: idle, 1 room for 2 h/day, 5 concurrent rooms at evening peak — including free tiers, egress, and regional pricing of `europe-central2` vs `europe-west1`.
- [ ] Measured or sourced latency from Ukraine to candidate regions.
- [ ] Per-PR preview environments: mechanism and cost on the chosen services.
- [ ] Spike results recorded.
- [ ] IaC tool chosen (Terraform / OpenTofu / Pulumi) with reasoning.
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

Starting hypotheses (prices approximate and unverified):

- GKE (~$25–35/month realistic) and Memorystore (~$35/month minimum) exceed the budget; they buy scale we do not need yet.
- Cloud Run fits free tiers and Node. Room routing idea to verify: one instance per revision, each revision reachable by its tag URL, the lobby stores room → tag, so old rooms finish on their revision while new rooms go to the newest.
- Static site on Firebase Hosting (free tier, release rollback built in).

From task-1 (ADR-0005, Accepted):

- Rooms run in one process, so all players of a room must reach the same instance.
- An active 8-player room at the accepted 256 Hz tick with snapshots every tick sends about 1.7 GB per room-hour with full snapshots (≈ $4/month at 20 room-hours); delta encoding or 128 Hz snapshots cut it. The 128/64 estimate from revision 3 (≈380 MB/h, about 1% of one core) is outdated.
- CPU: on the live e2-small the server used about 6% of a core per player-pair (task-14), so an 8-player room may need about a quarter of a core. That is close to task-16's trigger and matters for a shared-core VM: size the realtime pool's machine type from a measurement with 8 players.
- From task-14 (live server): a busy-wait tick loop on a shared-core e2-small used up its CPU credits within about 20 minutes, after which the VM was throttled and ticks ran 10–150 ms late. Game rooms must never busy-wait on shared-core machine types; watch CPU credits or use a full-core machine type. The measured round trip from the owner's PC to `europe-central2` is about 39 ms.
- ADR-0005 (Accepted) chose UDP first (WebRTC DataChannel) with WebSocket fallback. Cloud Run has no UDP ingress, so game rooms need Compute Engine (or GKE) with UDP ports; the platform web app can still use Cloud Run.
- Docker question (owner, 2026-12-05): the throwaway VM in task-14 runs Node under systemd without Docker, which is simplest for a spike. For production, compare one container image per service (the same artifact through preview, staging and production; required by Cloud Run; runnable on Container-Optimized OS VMs) against plain VMs with a startup script. The working assumption is containers, built by CI from the monorepo, under **build once, promote the same artifact**: CI builds one image per service per commit. Staging and then production deploy that exact image digest (no rebuild). A rollback redeploys the previous digest. Environments differ only in configuration and secrets.
  - This is standard continuous-delivery practice (the twelve-factor build/release/run split; Google Cloud Deploy promotes releases the same way).
  - The gain is not deploy speed. It is that production runs byte-for-byte what was tested on staging, plus fast and exact rollbacks.
  - Decide it here and in task-4 (CI) together with `docs/runbooks/release-and-rollback.md`.
- Own lag grows by roughly one round trip, so region matters: measure the real round trip from Ukraine to `europe-central2` (for example with gcping.com). A server in Kyiv would save about 30 ms but needs a host outside Google Cloud (ADR-0016).
- A room snapshot is a few hundred bytes to a few KB and carries `simVersion`. Rooms move between versions at safe points; mid-level moves are allowed only with the same `simVersion`.
- Cloud Run has no UDP/QUIC ingress. The planned UDP transport (WebRTC DataChannel) needs a Compute Engine VM: ADR-0017 estimates ≈ $1.5–4.7/month at 20 room-hours including 256/256 egress, ≈$11/month always on (prices partly unverified). Compare options on equal terms (egress included). The VM starts when a realtime game starts, not in the lobby (ADR-0017).

From task-13 (ADR-0017, Accepted):

- Two host pools from one `apps/room-server` image: **standard** on Cloud Run (WebSocket only; API, control channel, every lobby, event-driven games; the default) and **realtime** on an on-demand Compute Engine VM (WebRTC with WebSocket as the per-client fallback; opt-in per game). Realtime games never run on the standard pool.
- Decide the **room record** store (code, game, members, status, `location { pool, hostUrl, build }`, last activity, latest safe-point snapshot), expected Firestore free tier with a TTL policy; it must span both pools and the old and new build during a drain, and serves crash recovery (`POST /api/rooms/{code}/recover`).
- Confirm the **`RoomHandoff`** mechanism; the ADR-0017 default is through the room record (direct authenticated call is the alternative).
- Cloud Run facts (sourced 2026-12-05): any open WebSocket makes the instance billed instance-based; connections are cut at the request timeout (max 60 min); session affinity is best effort. Measure how long an instance stays billed after the last socket closes, and confirm whether `europe-central2` is a Tier 1 or Tier 2 price region.
- Measure the realtime VM boot time: the VM is started when a realtime game starts (owner, 2026-12-05), players wait in a "preparing the game server" state, and the room is handed off from Cloud Run to the VM. Pick the start timeout.
- The platformer runs on UDP from the start, so the realtime pool is needed for the walking skeleton (task-12), not later.
- **Owner wants this (2026-12-05, confirmed in the ADR-0008 review); decide the image split here.** Owner idea, detailed in task-4: deploy only the services a change affects (e.g. a platformer server fix redeploys only the realtime pool). Choose the image split per pool or per game with that in mind. Task-4 proposes (research 004 section 5, ADR-0008): one entry app per pool over shared server code, and each game split into a lobby-facing `manifest` and a runtime `definition`; this amends ADR-0017's "same image". Also from ADR-0008 (Proposed) follow-ups for task-3:
  - the image split per pool and the `manifest`/`definition` split of each game (amends ADR-0017);
  - the preview environment mechanism used by `ci.yml`'s `preview` job;
  - where the per-environment release manifest (deployable → image digest) lives;
  - IaC for the workload identity pool, the GitHub OIDC provider and the preview and release identities (attribute condition on `repository_id` 1485001503 and `repository_owner_id` 37348551).
