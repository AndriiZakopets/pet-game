---
id: task-3
title: Choose the Google Cloud runtime and a session-safe deploy strategy
status: To Do
phase: A
labels: [research, infra, spike]
dependencies: [task-1, task-2]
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
- [ ] Shared state: none (single instance), Firestore, Memorystore (for the record, with cost).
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
