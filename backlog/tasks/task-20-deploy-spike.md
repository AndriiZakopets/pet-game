---
id: task-20
title: Spike session-safe deploys on Cloud Run and the realtime VM while a bot plays
status: To Do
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

- [ ] Before anything is created, the owner approved the list of resources and the expected cost (task Notes), and a budget alert exists for the temporary project.
- [ ] **Standard pool (Cloud Run):** with a bot in a room on revision N (reached by its revision tag URL), deploying N+1 leaves the bot's WebSocket on N open; a new room lands on N+1; a second bot that resolves the old room's code through the room record joins it on N; after the drain signal the room migrates to N+1 at its next safe point through the room record, and both bots resume. Every disconnect, its duration and the seq gap are logged by the bots.
- [ ] Cloud Run with `max-instances = 1` per revision: the number of instances per revision is observed during the run (Cloud Monitoring), and any second instance is recorded.
- [ ] Cloud Run idle billing: how long an instance stays billed after the last WebSocket closes, from `billable_instance_time` (or the equivalent metric).
- [ ] The 60-minute request timeout: a bot connected for over an hour is cut and resumes; the gap is recorded.
- [ ] **Realtime pool (VM):** the VM starts from stopped on request; time from the start call to a healthy room server, over at least 5 starts (and suspend/resume if tried), gives the start timeout for the Starting state.
- [ ] Two builds side by side on the VM: with a bot in a room on N, N+1 starts next to it, new rooms go to N+1, and the room on N migrates to N+1 at its safe point; the bot's experience is logged as above. UDP (WebRTC DataChannel) is used if `node-datachannel` runs in the container; otherwise WebSocket, and that is recorded.
- [ ] TLS on the VM: a `wss://` control channel works from an HTTPS page through a hostname on the owner's domain (ADR-0007): the VM upserts its A record at boot and the proxy serves a certificate kept on disk; the time this adds to the VM start is recorded.
- [ ] CPU of one 8-bot room at the accepted 256 Hz tick on the candidate machine type, to size the realtime pool (and check task-16's trigger).
- [ ] Teardown: every resource and the temporary project deleted, recorded in Notes with the commands' output.
- [ ] ADR-0007 updated with the results; owner's verdict on ADR-0007 recorded.

## Notes

- Cloud resources only with the owner's explicit approval, stated per resource with its expected cost (expected total well under $1 for a few hours of testing: Cloud Run instance time, one small VM, Firestore within its free tier, Artifact Registry under 0.5 GB). Production changes ship only through CI/CD; this spike touches no production resources.
- Before the spike: the owner names the domain and its DNS host, and adds the NS records that delegate the spike's subdomain to a Cloud DNS zone in the temporary project (about $0.20 a month, prorated). The VM's IP is ephemeral, so no fixed IP is given to the DNS host.
- Optional, if cheap: measure the round trip from the owner's PC to `europe-west1` with a VM there for comparison (gcping.com is shut down; task-3 used WonderNetwork's Kyiv–Warsaw and Kyiv–Brussels data).
- When ADR-0007 is accepted: copy its follow-ups into task-8, 9, 10, 11 and 12, and run the sweep listed at the end of task-3's Notes (`apps/room-server`, ADR-0017's `Amended by` marker, ROADMAP).
