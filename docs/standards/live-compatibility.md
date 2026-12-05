# Live compatibility

Goal: a release never interrupts a game in progress. Players notice at most a brief reconnect at a safe point (between levels or rounds).

How a release and a rollback are actually executed: [docs/runbooks/release-and-rollback.md](../runbooks/release-and-rollback.md).

## Rules

| # | Rule | Origin |
|---|---|---|
| 1 | **Rooms are pinned to a server version.** A room created on version N finishes on N or migrates to N+1 at a safe point. New rooms start on the newest version. Old versions drain, then shut down. | Established for session-based game servers (e.g. Agones fleets: allocated servers are not replaced during updates). Safe-point migration is our design choice (ADR-0005, ADR-0017) — proven in task-1, mechanism on Google Cloud proposed in ADR-0007 (task-3), to be verified live in task-20. |
| 2 | **The wire protocol is versioned.** A server accepts the current and previous protocol version (N-1). Breaking changes go add new → ship → migrate clients → remove old. | Standard API versioning / deprecation practice. |
| 3 | **Client and server negotiate on connect.** On mismatch the client is told what to do (`upgrade { now | next-safe-point }` or `reject`, ADR-0017). A client on a different `simVersion` draws server state only until it reloads (ADR-0005). It never crashes or hangs. | Standard. |
| 4 | **Static assets are content-hashed and retained** for at least the drain window, so an open tab never hits a 404 after a deploy. | Standard for SPAs (stale-chunk load errors). |
| 5 | **Players reconnect.** The browser identity (`playerId` + secret `identityToken`, ADR-0017) lets a player resume after a network drop, a connection timeout or a server move. The seat is held for the game's `seatHoldMs` (default 60 s); after that the player stays in the room as a spectator and gets a seat back if one is free. | Standard for realtime apps. |
| 6 | **Stored data and room snapshots change expand/contract.** Add new shape → write both → migrate → read new → remove old, each step its own release. Version N must still read what N+1 writes, so a rollback is always possible. | "Parallel change" (Martin Fowler); zero-downtime migrations. |
| 7 | **Unfinished features hide behind flags** so `main` stays releasable. | Standard continuous delivery. |
| 8 | **Releases are gradual and reversible**: smoke test → canary → promote → drain, with automatic rollback on failed health signals. | Google SRE Workbook, "Canarying Releases". |

## Verification

- An automated test releases a new version while bots play, and asserts the room keeps running and the bots stay connected.
- An automated rollback drill runs on staging: release a deliberately failing canary, assert the pipeline rolls it back and the bots are unaffected.
- Protocol compatibility tests run the previous client against the new server; snapshot tests load N+1 snapshots on version N.
