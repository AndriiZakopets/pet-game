# Release and rollback

The generic procedure, and how it maps onto the Google Cloud services of ADR-0007 (Accepted; verified live in task-20) in "On Google Cloud" below. Concrete commands and pipeline wiring are filled in by [#28](https://github.com/AndriiZakopets/pet-game/issues/28) (bootstrap). Every step below is automated by the pipeline; the manual commands exist for emergencies only.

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
| **B. Canary fails (stage 3)** | Stop creating rooms on N+1 immediately. Rooms already on N+1 migrate back to N at their next safe point (possible because of expand/contract rule 6); a room that crashed restores from its last safe-point snapshot on N and clients reconnect. N+1 drains and is removed. Bug task opened with the SLI evidence. |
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
| 1. Deploy dark | Deploy to a channel (staging: preview channel; production: `hosting:clone` prepared, not yet live) | `gcloud run deploy --no-traffic --tag b-<build>`: reachable only by its tag URL | Push the image and write it as the entry's `candidate`: a running VM starts it as an extra container that gets no new rooms; a stopped VM is not started |
| 2. Smoke | Bots load the channel against the current servers | Bots create rooms via the tag URL and play | Bots start a realtime game on the candidate's build path (production: only if the VM is running; staging always) |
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
| D. After N was retired | Release N's digest again as a new build (`<build>-rN`) through the pipeline in express mode; the image is still in Artifact Registry and the revision may still exist. |
| E. Bad data migration | Roll back code only, as above; room records and snapshots are expand/contract. |
| F. Broken client bundle only | `firebase hosting:rollback` to the previous release (or redeploy its archive); servers untouched. |

Rollback is per deployable: the other entries of the manifest are not touched.

## Practice

An untested rollback is not a rollback. The staging pipeline runs the rollback drill (scenario B with a deliberately failing build) on a schedule and fails loudly if players' bots were disrupted.

## Sources

- Google SRE Workbook — Canarying Releases: https://sre.google/workbook/canarying-releases/
- Martin Fowler — Parallel Change: https://martinfowler.com/bliki/ParallelChange.html
- Agones — fleet updates and game server lifecycle: https://agones.dev/site/docs/
- Google Cloud facts behind "On Google Cloud": [docs/research/003-gcp-runtime-and-deploys.md](../research/003-gcp-runtime-and-deploys.md)
