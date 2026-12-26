# Glossary

One line per domain term: the preferred word, what it means here, the words to avoid, and the document that defines it. The definition there wins; fix this file when they differ.

## Rooms and people

- **room** — one live game among friends: code, game, settings, members, host, status; runs in one server process. Avoid: session, match, game session; "lobby" for the whole room. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **room code** — 6 characters from a 31-character alphabet with no look-alikes, used to join; not reissued within 24 hours. Avoid: PIN, room ID. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **room record** — the room's durable copy behind the `RoomStore` port (Firestore): members, status, `location`, `lastActivityAt`, latest safe-point snapshot; written on changes and at safe points, never per tick. Avoid: room document, checkpoint. → [ADR-0017](adr/0017-platform-room-runtime.md), [ADR-0007](adr/0007-runtime-and-deploys.md)
- **member** — anyone in a room: a player or a spectator; leaves only by leaving, a kick, or the room closing. Avoid: participant, user. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **player** — in a room, a member with a seat; outside a room, the person behind a `playerId`. Avoid: user. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **spectator** — a member without a seat, e.g. after the seat hold ran out; gets a seat back if one is free. Avoid: observer, viewer. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **seat** — a player's place in the game, keyed by `playerId`; the game sets how many (`players.max`). Avoid: slot. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **seat hold** — how long a disconnected player keeps the seat: the game's `seatHoldMs`, default 60 s; then the player becomes a spectator and the game gets `seatVacated`. Avoid: grace period, reservation. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **host** — the member who runs the lobby (settings, kick, start, transfer host); passes on after 30 s away. Never a machine: say host pool, process or VM. Avoid: owner, admin, leader. → [ADR-0017](adr/0017-platform-room-runtime.md)

## Site and catalog

- **catalog** — the list of games a player can start, built only from game manifests; the home page shows it. In the i18n standard "catalog" means a translation file; say **message catalog** where both could be meant. Avoid: game list, store, library. → [#41](https://github.com/AndriiZakopets/pet-game/issues/41), [research 016](research/016-pidval-platform-ux.md)
- **home page** — the page at `/<locale>/`: the catalog and the room code box (joining takes only the code; a browser with no nickname is asked for one on the invite page). `?game=<id>` on it opens that game's page. Avoid: landing page, start page, catalog page. → [#41](https://github.com/AndriiZakopets/pet-game/issues/41), [research 016](research/016-pidval-platform-ux.md)
- **game card** — one game's entry in the catalog: title (a link to the game page), short pitch and player range (MVP; tags later); a one-click "create room" on the card is proposed (#107 decides). Avoid: tile, thumbnail. → [research 016](research/016-pidval-platform-ux.md)
- **game page** — the page per game at `/<locale>/games/<id>` with its description, how to play, controls, nickname and "create room" (#259; #107 may drop it; open question 2 in research 016). A hidden game has one too, which the home page does not link. Avoid: game screen (that is in-game). → [#41](https://github.com/AndriiZakopets/pet-game/issues/41)
- **rules page** — a page that explains one game's rules outside any room (proposed; #107 decides whether the platform has them). Avoid: manual, tutorial (that is the first-time guide). → [research 016](research/016-pidval-platform-ux.md)
- **first-time guide** — a short step-by-step explanation of a game shown once per browser when a player first enters its room (proposed; #107 decides whether it is a platform feature). Avoid: tutorial, onboarding. → [research 016](research/016-pidval-platform-ux.md)
- **invite link** — the URL `/<locale>/join/<code>` that opens a room's join flow; shared instead of, or beside, the room code. Avoid: share link, room URL. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **team** — a game-defined group of seats (for example two teams in a word-explaining game); the game owns teams, the platform only knows seats. "Team restart" in the first game means the whole room. Avoid: squad, side. → [research 013](research/013-platform-room-runtime.md), [research 016](research/016-pidval-platform-ux.md)

## Room lifecycle

- **Lobby → Starting → InGame ⇄ Intermission → Ended → Closed** — the states of `room-core`'s pure room state machine; written capitalized. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **Starting** — between Lobby and InGame for a realtime-pool game: waits for the VM if it is not ready yet (host ready), then the start hand-off; back to Lobby with an error after the 90 s timeout, or with none when the host cancels before host ready. The lobby is frozen meanwhile: no kick, no host transfer. Avoid: loading, booting. → [ADR-0017](adr/0017-platform-room-runtime.md), [ADR-0007](adr/0007-runtime-and-deploys.md)
- **Intermission** — the state between rounds or levels; always a safe point. Avoid: pause, break. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **safe point** — a moment where the game's `isSafePoint(state)` is true (Intermission always); the only time a room may migrate, and when its room record is written. Avoid: checkpoint, save point. → [ADR-0017](adr/0017-platform-room-runtime.md), [live-compatibility](standards/live-compatibility.md)
- **draining** — a room's flag, and a process's mode once the release manifest names a newer build for its pool: no new joiners; rooms migrate at their next safe point. Avoid: shutting down. → [ADR-0017](adr/0017-platform-room-runtime.md), [ADR-0007](adr/0007-runtime-and-deploys.md)
- **hand-off** — moving a live room to another process through the `RoomHandoff` port and the room record (freeze, snapshot, `migrate`, clients resume); covers release migration, the start hand-off to the VM, crash recovery and a stray second instance. Avoid: handover, transfer (that is host transfer). → [ADR-0017](adr/0017-platform-room-runtime.md), [ADR-0007](adr/0007-runtime-and-deploys.md)

## Platform and hosting

- **realtime game / event-driven game** — the two game categories: continuous physics at many updates a second, or state changes only on actions and timers. → [VISION](VISION.md)
- **host pool** — where rooms run: **standard** (Cloud Run, WebSocket only; the API, every lobby, event-driven games) or **realtime** (an on-demand Compute Engine VM with UDP and WebSocket; realtime games). Avoid: cluster, fleet, tier. → [ADR-0017](adr/0017-platform-room-runtime.md), [ADR-0007](adr/0007-runtime-and-deploys.md)
- **sync kit** — the package a game opts into for state sync: **`sync-event`** (pure `reduce` and `view`, no prediction) or **`sync-realtime`** (pure `step` at a fixed tick; owns ADR-0005's netcode). Avoid: netcode mode, engine. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **game definition** — what a game package gives the platform, split into a lobby-facing **manifest** (`GameManifest`: id, versions, players, settings, messages, hosting pool, catalog keys, i18n), a runtime **definition** (`GameDefinition`: the manifest plus the sync kit's functions and the snapshot codec) and a lazy **client** (`GameClientModule`). Avoid: plugin, game module. → [ADR-0017](adr/0017-platform-room-runtime.md), [ADR-0007](adr/0007-runtime-and-deploys.md)
- **conformance kit** — `@pet-game/game-contract/testing`: the checks every game runs in its own tests to prove its manifest, catalogs, snapshot codec and sync functions meet the game contract. Avoid: contract tests (a test level in `engineering.md` → Testing). → [game-contract README](../packages/game-contract/README.md)
- **lineage** — one environment's release line: `production`, `staging`, `pr-<n>`, each with one **release manifest** naming the build per deployable; `local` (a developer machine or sandbox) and `ci` (the CI stack) use a manifest file and never touch the cloud. → [ADR-0007](adr/0007-runtime-and-deploys.md), [ADR-0011](adr/0011-environments-testing.md)
- **CI stack** — the whole platform started inside one CI job on `localhost` (Firestore emulator, manifest file, both pools) for integration, release simulation and live N-1 tests. Avoid: test environment, ephemeral env. → [ADR-0011](adr/0011-environments-testing.md)
- **realtime supervisor** — the program on the realtime VM (`apps/realtime-supervisor`) that runs one room-server container per wanted build of each lineage it follows, routes `/<lineage>/b/<build>` to it through Caddy, and stops the idle VM. Avoid: agent, daemon, orchestrator. → [ADR-0007](adr/0007-runtime-and-deploys.md), [release and rollback](runbooks/release-and-rollback.md)
- **port block** — the ports one room-server container gets on the realtime VM: an HTTP port (8081–8084) and 25 UDP ports inside 40000–40099; four per VM. Avoid: slot (a seat). → [release and rollback](runbooks/release-and-rollback.md)
- **probe game** — the test-only game `games/probe` (`probe-event`; `probe-realtime`: squares that stand on each other, with the tick as its counter, a state hash and a configurable safe point, every 5 s by default), deployed to every environment and hidden from the catalog; platform tests and production smoke use it, never a real game's rules. Avoid: test game, dummy game. → [ADR-0011](adr/0011-environments-testing.md)

## Cost guards

- **cost brake** — the `ops/brake` flag a guard function sets when a project reaches its budget: no new rooms ("busy"), running rooms wind down; only the owner lifts it. Avoid: kill switch (that disables billing). → [ADR-0013](adr/0013-observability-security-cost.md)
- **Cloud Run spend cap** — the `prod-cloud-run` / `nonprod-cloud-run` budget at whose 100 % the guard function sets `ops/cloud-run-cap` in the project: the standard pool takes no new rooms; open sockets finish. Avoid: brake (that is the whole project's budget). → [ADR-0013](adr/0013-observability-security-cost.md)
- **kill switch** — the guard that detaches billing from both projects at the Google Cloud budget G; every room drops. Avoid: brake. → [ADR-0013](adr/0013-observability-security-cost.md)
- **VM-hour cap** — the monthly limit on realtime VM hours per project (80 h prod, 12 h nonprod); "busy" and wind-down start 0.75 h before it. → [ADR-0013](adr/0013-observability-security-cost.md)
- **egress guard** — the realtime supervisor's monthly sent-bytes counter; at its share of the 200 GiB free tier the VM takes no new rooms. → [ADR-0013](adr/0013-observability-security-cost.md)
- **wind-down** — the 30-minute announced end of running rooms after a cap or brake: the room ends at its next safe point after 20 minutes, at 30 at the latest (Ended, reason `server-limit`). Avoid: shutdown, drain (that is a release). → [ADR-0013](adr/0013-observability-security-cost.md)

## Identity and versions

- **`playerId`** — the random public ID a browser keeps in `localStorage`; every tab and room in that browser is the same player; lasts 30 days from last use. Avoid: userId, session ID. → [ADR-0017](adr/0017-platform-room-runtime.md)
- **identity token** (`identityToken`) — the secret 128-bit token next to the `playerId`; sent only over TLS, never in a URL or log; rooms keep only its hash. Avoid: seat token (an earlier design), session token. → [ADR-0017](adr/0017-platform-room-runtime.md), [security-privacy](standards/security-privacy.md)
- **`build`** — one built release of a deployable; a room is pinned to its build until it migrates. `release.yml` names builds `<commit 7>-r<run number>`. Avoid: "version" alone; revision (a Cloud Run revision runs one build). → [ADR-0017](adr/0017-platform-room-runtime.md), [ADR-0007](adr/0007-runtime-and-deploys.md)
- **candidate** — a build deployed dark and named in its release manifest entry for smoke and canary; it gets no new rooms until it is promoted to the entry's build. Avoid: canary build, staging build. → [ADR-0007](adr/0007-runtime-and-deploys.md), [release and rollback](runbooks/release-and-rollback.md)
- **`protocol` / `gameProtocol`** — the platform wire protocol and a game's own message protocol; the server accepts N and N-1. → [ADR-0017](adr/0017-platform-room-runtime.md), [live-compatibility](standards/live-compatibility.md)
- **`simVersion`** — the version of a game's simulation rules (the tick rate included); a mid-round move needs equal `simVersion`; a mismatched client refuses the room's snapshots (an older page asks for a reload; a newer one says the room is finishing its game on the previous version, [#299](https://github.com/AndriiZakopets/pet-game/issues/299)). Avoid: game version. → [ADR-0005](adr/0005-netcode-model.md), [ADR-0017](adr/0017-platform-room-runtime.md)
- **product version** — the one SemVer version of the whole product, `vX.Y.Z` (from `0.1.0`; `1.0.0` at public launch), tagged when a Release PR merges; distinct from a deployable's `build`. Avoid: build, release number. → [ADR-0003](adr/0003-git-workflow.md)

## Netcode

- **input delay** (D) — how many ticks ahead a client schedules its own inputs: auto ≈ RTT + 1 tick, capped at 100 ms. Avoid: lag, latency, frame delay. → [ADR-0005](adr/0005-netcode-model.md)
- **snapshot** — a binary copy of state. Say which: a **netcode snapshot** (exact state each tick with relayed inputs, delta-encoded) or a **room snapshot** (versioned, taken at a safe point for hand-off and crash recovery). Avoid: save, state dump. → [ADR-0005](adr/0005-netcode-model.md), [ADR-0017](adr/0017-platform-room-runtime.md)
- **golden replay** — a recorded input sequence checked in with the state hashes it must play to; a test plays it on Node and in every browser and fails on any other hash. Avoid: snapshot test. → [engineering.md → Testing](standards/engineering.md#testing), [first game's core](../games/hurtom/core/README.md#replays)
- **keyframe** — a full, not delta-encoded, netcode snapshot, sent on (re)connect. Avoid: full sync, baseline. → [ADR-0005](adr/0005-netcode-model.md)

## First game

The game is **Гуртом** (uk) / **Hurtom** (en), stable id `hurtom` ([name decision](games/hurtom/design.md#name)). The demo's rules are in [its design document](games/hurtom/design.md); the full one is #60. The reference's mechanics are in [research 015](research/015-pico-park-mechanics.md).

- **level** — one puzzle with spawn points, an exit and objects; levels come in **level groups** that each introduce one mechanic. Avoid: stage, map, world (for a group). → [research 015](research/015-pico-park-mechanics.md)
- **tile** — one 16 px square cell of a level's grid, empty or solid; a level is 18 tiles high, as the view. Avoid: block (a crate's old name), cell (in prose). → [design](games/hurtom/design.md#owner-decisions)
- **body** — a player's 24 × 24 px square in the simulation, solid to tiles and (with stacking) to other bodies. Avoid: sprite, avatar, character (for the simulated shape). → [design](games/hurtom/design.md#players-and-input)
- **spawn point / respawn point** — where seat N's body starts the level (a level has 8, one per seat) / where a fallen player returns; spawn points double as respawn points. Avoid: start position, checkpoint. → [design](games/hurtom/design.md#falling-out-respawn-and-restart)
- **mechanic** — a recurring rule or object players must use (key, crate, plate, platform). Avoid: gimmick, feature. → [research 015](research/015-pico-park-mechanics.md)
- **shared camera** — the one view every player sees, stepped by the simulation and part of the authoritative state; players cannot leave its bounds. Avoid: viewport (the screen area that draws it), split screen. → [VISION](VISION.md#references), [research 015](research/015-pico-park-mechanics.md)
- **jump assists: corner correction / step-up / jump buffer / coyote time** — forgiveness for near misses: a rising head that clips a tile corner slides around it / feet that clip a tile's top while moving sideways climb onto it / a jump pressed shortly before landing happens on landing / a jump still works shortly after walking off an edge. Avoid: grace period, double jump (a second jump in the air, which the game does not have). → [design](games/hurtom/design.md#movement-and-jump)
- **carrier / rider / tower** — a player with others standing on them / a player standing on another, moving with them / a stack of riders on one carrier. Avoid: lifting for standing on someone (lifting is the jump the rules forbid), stack (for the support graph). → [research 001](research/001-netcode-architecture.md#stacks-and-jump-rules-owner-requests)
- **key carrier** — the player holding the level's key; shown by a non-colour marker. Avoid: key holder, owner. → [research 015](research/015-pico-park-mechanics.md)
- **exit** — the door or zone every seated player must reach to complete the level; a locked door needs the key first. Avoid: goal, finish. → [research 015](research/015-pico-park-mechanics.md)
- **crate** — a pushable body; a heavy crate moves only when `pushersNeeded` players push it the same way. Avoid: block, box. → [research 015](research/015-pico-park-mechanics.md)
- **plate / button / gate** — a plate is held down while something stands on it; a button toggles on interact; a gate is a solid body they open and close. In the MVP demo the held kind is called a button and a gate is open while any linked button is held ([design](games/hurtom/design.md#button-and-gate)). Avoid: switch, pressure pad, barrier. → [research 015](research/015-pico-park-mechanics.md)
- **moving platform** — a solid or one-way platform on a path that carries what stands on it. Avoid: elevator; "lift" for the platform (it reads as lifting a player). → [research 015](research/015-pico-park-mechanics.md)
- **respawn / team restart** — one fallen player returns at a respawn point / the whole level resets for everyone; the demo respawns the fallen player and only the host restarts the level ([design](games/hurtom/design.md#falling-out-respawn-and-restart)); a team restart as a mode is open in #60. Avoid: death, lives, checkpoint. → [research 015](research/015-pico-park-mechanics.md)
- **escort loop** — the first game's core loop: the group gets the key carrier to the key, then to the locked door, and everyone to the exit. Avoid: key run. → [research 015](research/015-pico-park-mechanics.md)
- **quick message** — a preset, localized message a player sends to the room instead of typing (an open question for the platform, #106). Avoid: emote, chat. → [research 015](research/015-pico-park-mechanics.md)
- **tether** — a link that keeps players within a distance of each other; proposed out of launch scope (owner to confirm in #108). Avoid: rope, chain. → [research 015](research/015-pico-park-mechanics.md)

## Word game

Game terms of the second game, until its design document ([#83](https://github.com/AndriiZakopets/pet-game/issues/83)) defines them; the reference analysis is in [research 017](research/017-pidval-games-mechanics.md).

- **explainer** — the player who sees the word during a turn and explains it to their team without saying it. Avoid: speaker, presenter, host (that is the room's host). → [research 017](research/017-pidval-games-mechanics.md)
- **guesser** — a player on the explainer's team during a turn; never sees the word. Avoid: guessing player, agent. → [research 017](research/017-pidval-games-mechanics.md)
- **watcher** — a seated player of another team during a turn; may see the word to keep explanations fair. Not a spectator (a member without a seat). Avoid: observer, viewer. → [#83](https://github.com/AndriiZakopets/pet-game/issues/83), [research 017](research/017-pidval-games-mechanics.md)
- **turn** — one team's timed go with one explainer; game-internal, not a platform state. Avoid: move, round. → [research 017](research/017-pidval-games-mechanics.md)
- **game round** — every team taking the same number of turns; ends in the platform's Intermission. Say "round" alone only inside one game's docs. Avoid: cycle, set. → [research 017](research/017-pidval-games-mechanics.md)
- **word pack** — one curated, versioned list of words in one locale with a difficulty per word; the room's **deck** is drawn from it at game start (proposed, owner to confirm in [#109](https://github.com/AndriiZakopets/pet-game/issues/109)). Avoid: dictionary, card set. → [#85](https://github.com/AndriiZakopets/pet-game/issues/85), [research 017](research/017-pidval-games-mechanics.md)
- **final word** — the word still showing when the turn timer ends, and the rule for whether it can still score. Avoid: last word. → [#83](https://github.com/AndriiZakopets/pet-game/issues/83), [research 017](research/017-pidval-games-mechanics.md)
- **turn review** — the step after a turn where marks can be corrected before the score changes. Avoid: dispute, appeal. → [#83](https://github.com/AndriiZakopets/pet-game/issues/83), [research 017](research/017-pidval-games-mechanics.md)
- **skip penalty** — the points a skipped word costs (0 when skips are free). Avoid: pass penalty, fine. → [#83](https://github.com/AndriiZakopets/pet-game/issues/83), [research 017](research/017-pidval-games-mechanics.md)
- **target score** — the score that ends a game when a team reaches it; a room setting next to the number of rounds. Avoid: points to win, goal. → [#83](https://github.com/AndriiZakopets/pet-game/issues/83), [research 017](research/017-pidval-games-mechanics.md)

## Git workflow

- **topic branch** — a short-lived branch for one change, `<type>/<slug>` from `main`, merged by squash through a PR; `try/<slug>` branches only test topics together and are never merged. Avoid: feature branch, `next`. → [ADR-0003](adr/0003-git-workflow.md), [git-workflow](git-workflow.md)
- **Release PR** — release-please's pull request that carries the next product version and changelog; the owner merges it to tag `vX.Y.Z` and promote the staged builds to production. Avoid: release branch, deploy PR. → [ADR-0003](adr/0003-git-workflow.md)
