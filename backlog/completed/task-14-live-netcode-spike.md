---
id: task-14
title: Test the netcode model on a real server, WebSocket vs UDP
status: Done
phase: A
labels: [prototype, infra]
dependencies: []
created: 2026-12-05
---

## Goal

The netcode model of ADR-0005 (Proposed) has only been measured on a simulated network. Run it on a real server in Warsaw, with real players on separate computers, over both WebSocket (TCP) and WebRTC DataChannel (UDP), and record how it feels and what the real numbers are. The result feeds the owner's verdict on ADR-0005 and task-3 (runtime).

## Context

- `docs/research/001-netcode-architecture.md`, `docs/adr/0005-netcode-model.md`
- `prototypes/netcode/README.md` → "Live test on a real server"
- `docs/VISION.md` (budget, region), ADR-0016 (Google Cloud only)

## Deliverables

- `prototypes/netcode/live/server.mjs`, `web/live.html`, `web/live.js`, `src/wire.js`, `src/config.js`: live server and client, every tunable in `NETCODE_*` env variables.
- `prototypes/netcode/deploy/`: temporary VM scripts (`gcp.sh up|push|status|logs|down|destroy`), VM startup script, `netcode.env`.
- Measurements and the owner's verdict appended to the research report.

## Acceptance criteria

- [x] The live server runs locally and in Google Cloud (`europe-central2`), serving the client page, a WebSocket channel and a WebRTC DataChannel (unordered, no retransmits).
- [x] Every netcode tunable can be set through `NETCODE_*` env variables (`src/config.js`), and the server sends the values to clients.
- [x] End-to-end tests cover both transports against the real server process.
- [x] The VM costs nothing while unused: it stops itself after 60 minutes without players, and a $5 budget alert exists.
- [x] The owner and a second player have played from two computers over both transports; real round trip, loss, server timer jitter and the felt difference are recorded in the report. *(report → "Live test on a real server", "Tuning for the best feel", "Second live play"; owner: UDP clearly better, latency much better after the fixes)*
- [x] After the decision: VM, firewall rule and project deleted (`deploy/gcp.sh destroy`, then the project), and this task's notes say so. *(2026-12-05: `deploy/gcp.sh teardown`; see Notes)*

## Notes

- Project `netcode-proto-6bcde8` (labels `purpose=netcode-prototype`), VM `netcode-proto`, e2-small, firewall rule `netcode-proto-allow` (tcp:80, udp:40000-40099). Budget "netcode prototype", $5, alerts at 50% and 100%.
- Deploys go from the owner's PC through `deploy/gcp.sh push` (instance metadata; a watcher on the VM redeploys). It is a throwaway preview, so no CI/CD (task-4 decides that). A deploy restarts the room: the "live sessions survive releases" rule does not apply to this spike.
- Snapshots are always sent in full on both transports (simpler; the latency comparison does not depend on delta encoding).
- Windows timers are 1–15 ms coarse, so a local server on Windows ticks in bursts (lateness p99 ≈ 13 ms measured). Measure server timing on the Linux VM.
- Evidence so far: `npm test` in `prototypes/netcode` → 22 pass (includes `test/live.test.mjs`: WebSocket and WebRTC end to end, `test/config.test.mjs`, and the stack/toss tests in `test/sim.test.mjs`).
- 2026-12-05, first play: the owner reported that it works great, even with jitter. On request, the VM moved to a 256 Hz tick with 256 Hz snapshots. The live headless check at 38 ms round trip shows D = 12 ticks = 47 ms, 0 own corrections on TCP and UDP, server tick ≈ 0.2 ms and timer lateness p99 0.26 ms. The stack mechanics were added (attached riders, toss). Report → "Tuning for the best feel".
- 2026-12-05, second play: lag felt worse and riders looked interpolated. Two causes were found and fixed (report → "Second live play"):
  - the server's busy-wait tick loop exhausted the e2-small's CPU credits; the VM was throttled to ticks 10–150 ms late;
  - snapshots were wrongly counted late, which grew the smoothing buffer.
  After the fixes: round trip 39 ms, D 43 ms, buffer 16–20 ms with very busy inputs, server lateness p99 1.6 ms. `live/probe.mjs` is the headless measuring tool. New jump rules and assists were added (22 tests pass).
- 2026-12-05, verdict: latency "feels much better", a clear difference in favour of UDP, stack physics feels right. The page now also measures key press → server confirmation and → own frame (live server: ≈ 62 ms and ≈ 50–66 ms). ADR-0005 accepted.
- Owner's own measurement (browser, UDP): key press → server confirmation median 69 / p95 77 ms, → on screen median 51 / p95 60 ms, plus the display's lag. The server process uses about 6% of a core per player-pair at 256/256 and about 96 MB of memory (`/healthz`). Defaults are now mode *input delay* and transport UDP.
- 2026-12-05, removed at the owner's request. `deploy/gcp.sh teardown` deleted the VM, the firewall rule, the "netcode prototype" budget alert and project `netcode-proto-6bcde8` (state DELETE_REQUESTED, recoverable for 30 days). gcloud's default project was unset.
- The prototype stays in the repository as history. To make it easy to raise again, `deploy/gcp.sh setup` and `teardown` were added. They were tested from zero the same day: `setup` + `up` took 2 min 19 s to a working server (UDP, 38 ms round trip, D 39 ms); `teardown` then removed project `netcode-proto-ad20e4` and its budget alert. Only the owner's own "$1 Monthly Budget Alert" remains on the billing account.
