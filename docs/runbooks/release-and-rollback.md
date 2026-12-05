# Release and rollback

The generic procedure. Concrete commands and pipeline wiring are filled in by task-3 (runtime) and task-12 (bootstrap). Every step below is automated by the pipeline; the manual commands exist for emergencies only.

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
| 3. Canary | A share of **new** rooms is created on N+1. Existing rooms stay where they are. Low-traffic rule: when too few real rooms exist for statistics, the canary is time-boxed (e.g. 30 min) with bots playing continuously on N+1 alongside any real rooms. | SLIs of N+1 within thresholds of N for the whole window. |
| 4. Promote | All new rooms go to N+1. Clients on old bundles get a "new version — reload at next safe point" signal. | — |
| 5. Drain N | Rooms on N finish, or migrate to N+1 at their next safe point. A drain deadline caps the wait. | N has zero rooms, or the deadline is reached and remaining rooms migrate. |
| 6. Retire N | N scaled to zero. Its image and static assets are **kept** (at least the last 3 releases) for rollback. | — |

## Rollback

The decision is automatic: any SLI breaching its threshold during stages 2–5 triggers it. A human (or an agent via the pipeline) can also trigger it manually with one command.

| Scenario | Response |
|---|---|
| **A. Smoke fails (stage 2)** | Release aborted. N+1 never saw players. Delete N+1, open a bug task. |
| **B. Canary fails (stage 3)** | Stop creating rooms on N+1 immediately. Rooms already on N+1 migrate back to N at their next safe point (possible because of expand/contract rule 6); a room that crashed restores from its last safe-point snapshot on N and clients reconnect. N+1 drains and is removed. Bug task opened with the SLI evidence. |
| **C. Problem after promotion, N still draining (stages 4–5)** | Same as B: N is still alive, so new rooms are pointed back to N and N+1's rooms migrate back at safe points. |
| **D. Problem after N was retired (after stage 6)** | Re-release the previous image as a new version through the same pipeline (express mode: smoke + short canary). The image is retained, so no rebuild is needed. Alternative when the fix is trivial: roll forward with a hotfix (ADR-0003 hotfix flow). |
| **E. Bad data migration** | Roll back code only. Expand steps never remove data, and contract steps ship in a later, separate release, so the old code still works with the current data. |
| **F. Broken client bundle only** | Point static hosting back to the previous release (assets are retained). The server stays as is because protocol N-1 compatibility holds. |

After any rollback: incident note in the bug task (what broke, which signal caught it, time to detect, time to recover), and a regression test before the fix ships.

## Practice

An untested rollback is not a rollback. The staging pipeline runs the rollback drill (scenario B with a deliberately failing build) on a schedule and fails loudly if players' bots were disrupted.

## Sources

- Google SRE Workbook — Canarying Releases: https://sre.google/workbook/canarying-releases/
- Martin Fowler — Parallel Change: https://martinfowler.com/bliki/ParallelChange.html
- Agones — fleet updates and game server lifecycle: https://agones.dev/site/docs/
