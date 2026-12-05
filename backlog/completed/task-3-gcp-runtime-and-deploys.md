---
id: task-3
title: Choose the Google Cloud runtime and a session-safe deploy strategy
status: Done
phase: A
labels: [research, infra]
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
- `docs/adr/0007-runtime-and-deploys.md` (Proposed)
- `docs/runbooks/release-and-rollback.md` updated with how each stage and rollback scenario maps onto the chosen services

## Acceptance criteria

- [x] Game rooms: compares Cloud Run (WebSockets, 60-min request limit, session affinity, concurrency, min/max instances, revision tags for version pinning), a single Compute Engine VM (blue/green with drain), and GKE Autopilot/Agones (for the record, with cost).
- [x] Static site and API/lobby: compares Firebase Hosting, Cloud Storage + Cloud CDN, Cloud Run.
- [x] Room record store (ADR-0017 needs a shared store from the start): Firestore free tier vs alternatives such as Memorystore (for the record, with cost), including the TTL policy.
- [x] Answers with sources: how all players of one room reach the same process; what happens to open WebSockets on an old revision during a deploy; how a joiner reaches a room living on the old version.
- [x] Monthly cost for: idle, 1 room for 2 h/day, 5 concurrent rooms at evening peak — including free tiers, egress, and regional pricing of `europe-central2` vs `europe-west1`.
- [x] Measured or sourced latency from Ukraine to candidate regions.
- [x] Per-PR preview environments: mechanism and cost on the chosen services.
- [x] Image split per host pool and the game `manifest`/`definition` split decided ("deploy only what changed", ADR-0008); ADR-0017 marked `Amended by` if adopted.
- [x] Where the per-environment release manifest lives, with per-service promotion and rollback.
- [x] IaC layout for the workload identity pool, the GitHub OIDC provider and the preview and release identities described (applied in task-12).
- [x] What the live spike must confirm is listed in ADR-0007 and in task-20.
- [x] IaC tool chosen (Terraform / OpenTofu / Pulumi) with reasoning.
- [x] Proposed ADR drafted; owner's first review recorded. ADR-0007 is accepted only after task-20's spike results (owner, 2026-12-05). Evidence: ADR-0007 Accepted 2026-12-06 (Owner's verdict); task-20 Done.

## Notes

**Split (owner, 2026-12-05).** The live deploy spike moved to [task-20](task-20-deploy-spike.md): redeploy while a bot plays and record what it experiences, plus the measurements that need real cloud resources (Cloud Run idle billing after the last socket, realtime VM boot time and the start timeout, 8-player CPU for the machine type). Task-3 keeps the research, ADR-0007, the cost model, preview environments, the IaC choice, the image split, the release manifest, the federation IaC layout and the runbook, and creates no cloud resources. ADR-0007 stays Proposed until task-20's results are in.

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
- **Owner wants this (2026-12-05, confirmed in the ADR-0008 review); decide the image split here.** Owner idea, detailed in task-4: deploy only the services a change affects (e.g. a platformer server fix redeploys only the realtime pool). Choose the image split per pool or per game with that in mind. Task-4 proposes (research 004 section 5, ADR-0008): one entry app per pool over shared server code, and each game split into a lobby-facing `manifest` and a runtime `definition`; this amends ADR-0017's "same image". Also from ADR-0008 (Accepted) follow-ups for task-3:
  - the image split per pool and the `manifest`/`definition` split of each game (amends ADR-0017);
  - the preview environment mechanism used by `ci.yml`'s `preview` job;
  - where the per-environment release manifest (deployable → image digest) lives;
  - IaC for the workload identity pool, the GitHub OIDC provider and the preview and release identities (attribute condition on `repository_id` 1485001503 and `repository_owner_id` 37348551).

### Work log (2026-12-05)

Evidence per acceptance criterion (all in `docs/research/003-gcp-runtime-and-deploys.md` unless named):

- Game rooms: "Facts" → Cloud Run, Compute Engine, GKE Autopilot and Agones; "Options" → Game rooms A–D; comparison table.
- Static site and API: "Facts" → Static hosting; "Options" → Static site and API A–C.
- Room record store: "Facts" → Room record store (Firestore free tier, TTL, Memorystore/Cloud SQL/Bigtable costs); "Options" → Room record store A–D; ADR-0007 → "Room record store".
- Three answers: section "What the three questions come down to" (1–3), with sources [rollouts], [max-instances], [websockets].
- Monthly cost: "Cost model" (idle; 1 room 2 h/day; 5 rooms at peak; Warsaw vs Belgium; Standard vs Premium egress; free tiers applied).
- Latency: "Facts" → Latency from Ukraine (WonderNetwork Kyiv–Warsaw 37.3 ms, Kyiv–Brussels 41.7 ms, 2026-12-05; task-14's measured 39 ms; gcping.com shut down).
- Previews: Recommendation 7; ADR-0007 → "Per-PR previews".
- Image split: Recommendation 4; ADR-0007 `Changes` line; ADR-0017 status line `Amended by ADR-0007 (Proposed, pending task-20)`.
- Release manifest: Recommendation 5; ADR-0007 → "Releases, drain and lineages".
- Federation IaC: Recommendation 10; ADR-0007 → "Workload identity federation".
- Spike list: ADR-0007 → "What the spike must confirm"; task-20 acceptance criteria.
- IaC tool: "Facts" → IaC tools; Recommendation 9 (OpenTofu).
- Runbook: `docs/runbooks/release-and-rollback.md` → "On Google Cloud (ADR-0007, Proposed)".

ADR-0008 follow-ups for task-3, all answered in ADR-0007: image split and `manifest`/`definition` split; preview mechanism for the `preview` job; release manifest location; federation IaC (pool, provider, attribute condition on `repository_id` 1485001503 and `repository_owner_id` 37348551, preview and release identities). Nothing was applied: no workflows, no IaC, no cloud resources (task-12 and task-20).

ADR-0017 follow-ups for task-3: room record store and TTL (Firestore, `expireAt`), the recover endpoint and `RoomHandoff` (through the record, one claim path), revision-tag routing with `max-instances = 1` (decided; verified in task-20), the Tier question (`europe-central2` is Tier 2, `europe-west1` Tier 1), both pools in the runbook. VM boot time and Cloud Run idle billing need live resources: task-20.

ADR-0006 follow-ups for task-3: container image built with `pnpm deploy` on a glibc Node 26 base (ADR-0007 → "Deploy only what changed: images"); storage service: Firestore.

Prices: Cloud Run from the regional tables embedded in https://cloud.google.com/run/pricing; Compute Engine, network and disk from the Cloud Billing Catalog API (same data as https://cloud.google.com/skus), queried with the owner's gcloud account. SKU IDs: E2 core/RAM Warsaw 955B-B00E-ED15 / 56D3-3D40-B0F6, Belgium 9FE0-8F60-A9F0 / F268-6CE7-AC16; T2D core/RAM Warsaw 939B-CAD6-F771 / BD8D-6329-AF14, Belgium 985B-2944-7653 / 0FAA-E6E0-A064; C4A Warsaw EA8F-772D-8C2D / FF56-B548-81DE; external IP on a standard VM C054-7F72-A02E; static IP Warsaw 8C72-8818-9026; Standard-tier egress Warsaw 6E6A-E116-F2FF, Belgium 7FC4-C42A-8832; Premium egress Warsaw to Eastern Europe 7A07-B28B-4509; Autopilot cluster fee F52D-A61F-C7D1.

Docs sweep (`git grep`, skipping history: completed tasks, earlier research reports, accepted ADR bodies):

- `git grep -n "task-3"`: living hits fixed in `docs/standards/engineering.md` (machine type → task-20, ADR-0007) and `docs/standards/live-compatibility.md` (verification → ADR-0007 + task-20); ROADMAP row updated, A3a row added; task-8/9/10/12 dependency and context lines still correct (task-12 now also depends on task-20). Hits in accepted ADRs 0005, 0006, 0008, 0016, 0017 are history.
- `git grep -n "apps/room-server"` and `"same image"`: only ADR-0017 (marked `Amended by`) and task-12 (note added: pending ADR-0007, follow-ups copied on acceptance). The ADR-0017 body is not rewritten.
- `git grep -n "0007–0013"`: ROADMAP and ADR index now reserve 0009–0013.
- `git grep -n "deploy-spike"`, `"gcping"`, `"Tier 1 or Tier 2"`, `"Firebase Hosting or Cloud Storage"`: no living hits besides task-20 and the ROADMAP row (the Tier line in ADR-0017's follow-ups is history).
- To do when ADR-0007 is accepted (task-20): copy its follow-ups into task-8, 9, 10, 11 and 12; sweep `apps/room-server` → `apps/room-server-standard` / `apps/room-server-realtime` in living docs (engineering.md rule 4 has none today; task-12 Notes); set ADR-0017's marker to the accepted form; update ROADMAP.

Owner's first review of ADR-0007 (2026-12-05, in chat):

- Costs stay as modelled; if realtime play gets expensive, lower the tick rate or the snapshot size later.
- TLS: the owner has a domain. ADR-0007 now uses a hostname on it, with the A record upserted at boot because the VM's IP is ephemeral (a static IP costs about $8.76 a month while stopped); the IP certificate is the fallback.
- Two projects: yes, nonprod kept cheap. It stays in place rather than being destroyed after tests: idle it costs about $0.5 a month (the stopped VM's disk, images, buckets).
- Region: Warsaw.
- Pending: Standard network tier (egress explained again) and the direction of ADR-0007 for task-20.

Updated: ADR-0007 (Facts, Realtime pool → TLS, spike item 8, Owner's verdict), research 003 (TLS, spike item 8, owner's answers), task-20 (TLS criterion, domain delegation note). Sweep: `git grep -n -i "IP certificate\|IP address certificate\|owner question"` — remaining hits are the fallback descriptions and the research's facts section.

Acceptance (2026-12-06): owner accepted ADR-0007 and confirmed Standard tier. Follow-ups copied into task-8, task-9, task-10, task-11, task-12. Sweep: `git grep -n "0007"` and `"Proposed"` in living docs — ADR-0007 status, ADR-0017 marker, ADR index, research 003 outcome, runbook heading, `live-compatibility.md` rule 1 origin, ROADMAP A3/A3a, task-8/task-12 notes updated; task-3/task-20 moved to `completed/`. Remaining hits are history (completed tasks, earlier research, ADR-0008's note on the proposal).
