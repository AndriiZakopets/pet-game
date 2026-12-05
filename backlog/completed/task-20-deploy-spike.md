---
id: task-20
title: Spike session-safe deploys on Cloud Run and the realtime VM while a bot plays
status: Done
phase: A
labels: [spike, infra]
dependencies: [task-3]
created: 2026-12-05
---

## Goal

Prove on real Google Cloud resources that the deploy strategy proposed in ADR-0007 keeps a room running through a release, on both host pools, and measure the numbers task-3 could only source. ADR-0007 is accepted only after these results are recorded (owner, 2026-12-05). Split from task-3.

## Context

- `docs/adr/0007-runtime-and-deploys.md` (Proposed) → "What the spike must confirm"
- `docs/research/003-gcp-runtime-and-deploys.md`
- `docs/adr/0017-platform-room-runtime.md` (room record, `RoomHandoff`, safe points, start hand-off)
- `docs/standards/live-compatibility.md`, `docs/runbooks/release-and-rollback.md`
- `backlog/completed/task-14-live-netcode-spike.md` and `prototypes/netcode/deploy/gcp.sh` (how the last temporary project was created, budgeted and torn down)

## Deliverables

- `prototypes/deploy-spike/`: a minimal room server (one fake game with a safe point every few seconds), a bot, deploy scripts for both pools, and `setup` / `teardown` scripts in the style of `prototypes/netcode/deploy/gcp.sh`. Its README says it is throwaway and that task-12 deletes it.
- Results appended to `docs/research/003-gcp-runtime-and-deploys.md` ("Spike results") and folded into ADR-0007.

## Acceptance criteria

- [x] Before anything is created, the owner approved the list of resources and the expected cost (task Notes), and a budget alert exists for the temporary project. Evidence: Work log 2026-12-05 (approval); `gcloud billing budgets list` shows "deploy spike" $5 on `projects/412173308547`.
- [x] **Standard pool (Cloud Run):** with a bot in a room on revision N (reached by its revision tag URL), deploying N+1 leaves the bot's WebSocket on N open; a new room lands on N+1; a second bot that resolves the old room's code through the room record joins it on N; after the drain signal the room migrates to N+1 at its next safe point through the room record, and both bots resume. Every disconnect, its duration and the seq gap are logged by the bots. Evidence: research 003 → Spike results, items 1 and 3 (bots `bot1`, `botL`, `bot2`, `bot3`, `bot4`; 0 disconnects on b-1 after b-2 took the traffic; migration 330–389 ms, seq gap 0).
- [x] Cloud Run with `max-instances = 1` per revision: the number of instances per revision is observed during the run (Cloud Monitoring), and any second instance is recorded. Evidence: `deploy/run-metrics.py`, item 2: at most 1 instance per revision.
- [x] Cloud Run idle billing: how long an instance stays billed after the last WebSocket closes, from `billable_instance_time` (or the equivalent metric). Evidence: item 4: 20–30 s (two samples).
- [x] The 60-minute request timeout: a bot connected for over an hour is cut and resumes; the gap is recorded. Evidence: item 5: cut at 60 min (close 1006), resumed in 771–915 ms, 7–9 states missed.
- [x] **Realtime pool (VM):** the VM starts from stopped on request; time from the start call to a healthy room server, over at least 5 starts (and suspend/resume if tried), gives the start timeout for the Starting state. Evidence: item 6 (`deploy/spike.sh vm-timing`, 8 starts, 42.6–46.4 s; start timeout 90 s; suspend/resume not tried).
- [x] Two builds side by side on the VM: with a bot in a room on N, N+1 starts next to it, new rooms go to N+1, and the room on N migrates to N+1 at its safe point; the bot's experience is logged as above. UDP (WebRTC DataChannel) is used if `node-datachannel` runs in the container; otherwise WebSocket, and that is recorded. Evidence: item 7 (146 ms, seq gap 0; rooms over WebSocket, WebRTC in a container verified in item 9).
- [x] TLS on the VM: a `wss://` control channel works from an HTTPS page through a hostname on the owner's domain (ADR-0007): the VM upserts its A record at boot and the proxy serves a certificate kept on disk; the time this adds to the VM start is recorded. Evidence: research 003 → Spike results, item 8 (`rt.spike.game.snailz3.com`, Let's Encrypt, 43.9–46.1 s starts with the cached certificate; Node bot over `wss://` and a browser on an HTTPS page).
- [x] CPU of one 8-bot room at the accepted 256 Hz tick on the candidate machine type, to size the realtime pool (and check task-16's trigger). Evidence: item 9: about 21–22% of a t2d-standard-1 core; task-16's trigger not hit.
- [x] Teardown: every resource and the temporary project deleted, recorded in Notes with the commands' output. Evidence: Work log 2026-12-05 (teardown).
- [x] ADR-0007 updated with the results; owner's verdict on ADR-0007 recorded. Evidence: ADR-0007 → "What the spike confirmed" and Owner's verdict (accepted 2026-12-06).

## Notes

- Cloud resources only with the owner's explicit approval, stated per resource with its expected cost (expected total well under $1 for a few hours of testing: Cloud Run instance time, one small VM, Firestore within its free tier, Artifact Registry under 0.5 GB). Production changes ship only through CI/CD; this spike touches no production resources.
- Before the spike: the owner names the domain and its DNS host, and adds the NS records that delegate the spike's subdomain to a Cloud DNS zone in the temporary project (about $0.20 a month, prorated). The VM's IP is ephemeral, so no fixed IP is given to the DNS host.
- Optional, if cheap: measure the round trip from the owner's PC to `europe-west1` with a VM there for comparison (gcping.com is shut down; task-3 used WonderNetwork's Kyiv–Warsaw and Kyiv–Brussels data).
- When ADR-0007 is accepted: copy its follow-ups into task-8, 9, 10, 11 and 12, and run the sweep listed at the end of task-3's Notes (`apps/room-server`, ADR-0017's `Amended by` marker, ROADMAP).

## Work log

- 2026-12-05: owner approved every listed resource and the expected cost in chat ("Погоджую все"): a temporary project with billing link and a $5 budget alert; Artifact Registry (under 0.5 GB); Cloud Run `room-standard` (1 vCPU, 512 MiB, at most 1 instance per revision, within the free tier); Firestore `(default)` (free tier); a Cloud Storage bucket for the manifest; a t2d-standard-1 VM with a 10 GB disk, ephemeral IP, Standard tier (≈ $0.06 per running hour, ≈ $0.4 in total); briefly e2-standard-2 and Premium tier (≈ $0.05); a Cloud DNS zone (≤ $0.20). Expected total under $1. The domain name comes later, at the TLS step.
- 2026-12-05: project `deploy-spike-e881db` created by `deploy/spike.sh setup` (budget alert "deploy spike", $5). Cloud Run tests (b-1 → b-2, 60-minute cut), VM tests (8 starts, two builds, 8-bot CPU, Standard vs Premium) done; results in research 003 → Spike results and ADR-0007. Fixed on the way: Caddyfile generation, `HOME` for registry credentials in the supervisor, `/healthz` → `/health` (reserved on Cloud Run). The VM stopped itself after 15 idle minutes. Remaining: TLS through the owner's domain, teardown.
- 2026-12-05: TLS through `rt.spike.game.snailz3.com` confirmed (owner added 4 NS records for `spike.game` in Cloudflare, pointing at the spike's Cloud DNS zone `spike-game`). Second idle-billing sample: 20 s on b-2.
- 2026-12-05 23:3x UTC, teardown with `deploy/spike.sh teardown`:

  ```
  Deleted budget [227b7c23-1c33-4083-aacc-1b3d4c3008dc].
  Deleted [https://cloudresourcemanager.googleapis.com/v1/projects/deploy-spike-e881db].
  project deploy-spike-e881db deleted (recoverable for 30 days, then gone); budget alert removed
  ```

  `gcloud projects describe deploy-spike-e881db` → `DELETE_REQUESTED`; `gcloud billing projects describe` → `billingEnabled: False`. Deleting the project removed everything in it: Cloud Run service and revisions, the VM and its disk, the firewall rule, Firestore, Artifact Registry, the bucket, the Cloud DNS zone, IAM bindings. Outside Google Cloud: the 4 NS records for `spike.game` in Cloudflare are removed by the owner. Expected spend: well under $1 (VM about 1.5 running hours, Cloud Run within the free tier); the billing report shows the final figure a day later.

Acceptance (2026-12-06): owner accepted ADR-0007 and confirmed Standard tier. Follow-ups copied into task-8, task-9, task-10, task-11, task-12. Sweep: `git grep -n "0007"` and `"Proposed"` in living docs — ADR-0007 status, ADR-0017 marker, ADR index, research 003 outcome, runbook heading, `live-compatibility.md` rule 1 origin, ROADMAP A3/A3a, task-8/task-12 notes updated; task-3/task-20 moved to `completed/`. Remaining hits are history (completed tasks, earlier research, ADR-0008's note on the proposal).
