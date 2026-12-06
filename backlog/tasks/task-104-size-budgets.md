---
id: task-104
title: Check the shell KB budget and the realtime wire-size budget in CI
status: To Do
phase: B
labels: [tooling, performance, netcode, phase-b]
dependencies: [task-11]
created: 2026-12-06
---

## Goal

Two budgets in `engineering.md` are requirements with numbers; make them fail the build when broken: the platform shell's initial load in KB, and `sync-realtime`'s egress per 8-player room-hour. Part of the Phase B bootstrap (task-12 epic).

## Context

- `docs/standards/engineering.md` → Netcode (wire size: ≤ 0.5 GB per 8-player room-hour; wire-size check), Performance budgets (shell: JavaScript ≤ 130 KB, CSS ≤ 20 KB, critical path ≤ 170 KB gzip; game client ≤ 250 KB gzip), Enforcement.
- ADR-0005 and ADR-0017 (`sync-realtime`), ADR-0007 (egress is the main running cost), task-14 (1.7 GB per room-hour with full snapshots), ADR-0006 (React adds ≈ 66 KB; Preact 11 fallback).
- size-limit: https://github.com/ai/size-limit; web.dev budgets: https://web.dev/articles/performance-budgets-101

## Deliverables

- size-limit config in `apps/web` with `gzip: true`: the shell's initial JavaScript, CSS and critical-path total; one entry per game `client` bundle. Runs in CI `checks` when `apps/web` or a game client is affected; prints sizes in the job summary.
- A deterministic egress test in `sync-realtime`: replays a recorded 8-player session (inputs only, fixed seed) through the real encoder for at least 60 simulated seconds, sums bytes on the wire including per-message headers, projects to a room-hour and fails above 0.5 GB. It stores bytes per tick as a baseline file and prints the change against it; growth above 5% fails unless the baseline file is updated in the same PR (so the PR shows it).

## Acceptance criteria

- [ ] WHEN the shell's initial JavaScript exceeds 130 KB gzip, THE `checks` job SHALL fail naming the bundle and its size (demonstrated).
- [ ] WHEN a change makes the projected egress exceed 0.5 GB per 8-player room-hour, THE egress test SHALL fail with the projected figure (fixture or demonstrated).
- [ ] WHEN bytes per tick grow more than 5% without a baseline update, THE egress test SHALL fail.
- [ ] Current shell sizes and the projected egress are recorded in Notes; engineering.md updated if a budget needs the owner's revision.
- [ ] Docs sweep recorded.

## Notes

- The shell and game budgets were set by task-11 (decided by agent, 2026-12-06; confirmed by the owner 2026-12-06) from the spike's ≈ 86 KB shell and web.dev's 170 KB baseline.
- Real-network egress (UDP/DTLS/SCTP headers, WebSocket fallback) is measured on staging by task-12; this test covers the encoder.
