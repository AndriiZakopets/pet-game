# Live compatibility

Goal: a release never interrupts a game in progress. Players notice at most a brief reconnect at a safe point (between levels or rounds).

How a release and a rollback are actually executed: [docs/runbooks/release-and-rollback.md](../runbooks/release-and-rollback.md).

## Rules

| # | Rule | Origin |
|---|---|---|
| 1 | **Rooms are pinned to a server version.** A room created on version N finishes on N or migrates to N+1 at a safe point. New rooms start on the newest version. Old versions drain, then shut down. | Established for session-based game servers (e.g. Agones fleets: allocated servers are not replaced during updates). Safe-point migration is our design choice (ADR-0005, ADR-0017) — proven in task-1, mechanism on Google Cloud in ADR-0007 (task-3), verified live in task-20. |
| 2 | **The wire protocol is versioned.** A server accepts the current and previous protocol version (N-1). Breaking changes go add new → ship → migrate clients → remove old. A new client message may be added within a version when an older server's `invalid-message` answer to it is harmless (the client shows a generic failure and the room is unchanged), as `cancelStart` was in protocol 1 ([#50](https://github.com/AndriiZakopets/pet-game/issues/50)) and `restart` in protocol 2 ([#301](https://github.com/AndriiZakopets/pet-game/issues/301)); anything else bumps the version. One version covers both channels: a connection's game channel version is its room protocol version ([#69](https://github.com/AndriiZakopets/pet-game/issues/69)). A client offers N and N-1, and once N-1 is negotiated it speaks N-1's control and game messages on that connection. | Standard API versioning / deprecation practice. |
| 3 | **Client and server negotiate on connect.** On mismatch the client is told what to do (`upgrade { now | next-safe-point }` or `reject`, ADR-0017). A client on a different `simVersion` refuses the room's snapshot stream and says which side is behind: an older page asks for a reload, and a newer page says the room is finishing its game on the previous version (ADR-0005 → Decision 5, amended by the owner 2026-12-26; the matching game client is [#299](https://github.com/AndriiZakopets/pet-game/issues/299)). It never crashes or hangs. So a game that adds a delta codec (`RealtimeGame.delta`) or changes what it writes bumps its `simVersion`: a client that cannot read the room's deltas then refuses the stream instead of misreading it ([#69](https://github.com/AndriiZakopets/pet-game/issues/69)). | Standard. |
| 4 | **Static assets are content-hashed and retained** for at least the drain window, so an open tab never hits a 404 after a deploy. | Standard for SPAs (stale-chunk load errors). |
| 5 | **Players reconnect.** The browser identity (`playerId` + secret `identityToken`, ADR-0017) lets a player resume after a network drop, a connection timeout or a server move. The seat is held for the game's `seatHoldMs` (default 60 s); after that the player stays in the room as a spectator and gets a seat back if one is free. | Standard for realtime apps. |
| 6 | **Stored data and room snapshots change expand/contract.** Add new shape → write both → migrate → read new → remove old, each step its own release. Version N must still read what N+1 writes, so a rollback is always possible. | "Parallel change" (Martin Fowler); zero-downtime migrations. |
| 7 | **Unfinished features hide behind flags** so `main` stays releasable. | Standard continuous delivery. |
| 8 | **Releases are gradual and reversible**: smoke test → canary → promote → drain, with automatic rollback on failed health signals. | Google SRE Workbook, "Canarying Releases". |

## Verification

- An automated test releases a new version while bots play, and asserts the room keeps running and the bots stay connected.
- An automated rollback drill runs on staging: release a deliberately failing canary, assert the pipeline rolls it back and the bots are unaffected.
- Protocol compatibility tests run the previous client against the new server; snapshot tests load N+1 snapshots on version N.

How and where they run is ADR-0011 (Accepted 2026-12-06), all built in [#28](https://github.com/AndriiZakopets/pet-game/issues/28):

| Rule | Check | Runs in |
|---|---|---|
| 1: rooms pinned, drain, migrate at a safe point | release simulation (Form A) with bots; deploy-during-game on staging (Form B) | CI `compat` on ready PRs; `release.yml` |
| 2: protocol N and N-1 | immutable golden fixtures per released version (`tests/release/fixtures/protocol/v<k>/`); a version bump without new fixtures, or a changed released fixture, fails (a fixture edited with its hash too: `tests/release/src/fixtures/frozen.ts` against the base); live N-1 client and server pairs | CI `checks` (tests; "Golden fixtures stay frozen against the base"); CI `compat` |
| 3: negotiation on connect | live N-1: a client offers its N and N-1 and plays on any server that speaks one of them; a client with no version in common gets `upgrade` or `reject` and shows a localized message. A delta codec change bumps `simVersion`: review-only | CI `compat`; review |
| 4: hashed assets retained | every web release carries the `assets/` of the lineage's two earlier web releases (the last 3 in all) and checks that the channel serves one carried asset of each as that file | `release.yml` |
| 5: reconnect | release harness assertions: same room, `playerId` and seat; resume gap ≤ 1 s (Form A), ≤ 2 s (Form B) | CI `compat`; `release.yml` |
| 6: expand/contract | snapshot fixtures (`tests/release/fixtures/snapshot/v<k>/`) decode and migrate; a game's own snapshot codec fixtures too (Hurtom: `games/hurtom/core/fixtures/codec/snapshot/v<k>/`, `src/codec/fixtures.test.ts`); both sets frozen, also against the base (`tests/release/src/fixtures/frozen.ts`); N restores a snapshot N+1 wrote | CI `checks` (tests; "Golden fixtures stay frozen against the base"); CI `compat` |
| 7: unfinished features behind flags | — | review-only |
| 8: gradual, reversible releases | smoke, canary, automatic rollback; weekly rollback drill on staging | `release.yml`; weekly |
