# ADR-0017: Platform room runtime with opt-in sync kits and host pools

- **Status:** Accepted (2026-12-05, revision 2, after the owner's reviews). Amended by [ADR-0007](0007-runtime-and-deploys.md) (Accepted 2026-12-06): the two host pools run one thin entry app each (`apps/room-server-standard`, `apps/room-server-realtime`) over a shared `packages/room-server` instead of the same image, and each game splits into `manifest` and `definition`; the realtime VM is started when a realtime lobby is created, not when the game starts. Amended by [ADR-0013](0013-observability-security-cost.md) (Accepted 2026-12-06): wind-down as a room close cause; it adds a third way a room closes: a cost guard's 30-minute wind-down ends it (Ended, reason `server-limit`).
- **Date:** 2026-12-05
- **Research:** [docs/research/013-platform-room-runtime.md](../research/013-platform-room-runtime.md)
- **Changes:** [ADR-0006](0006-stack.md) → Storage: "no database now" becomes a room record behind a `RoomStore` port (Firestore expected).

## Context

The catalog mixes **realtime** games and **event-driven** games (VISION → "Game categories"):

- The platformer needs a 256 Hz tick, UDP and a Compute Engine VM (ADR-0005).
- A Codenames-style word game needs a few messages a minute.

The platform must serve both without making one game's needs everyone's infrastructure.

The rules that apply:

- Platform core is game-agnostic.
- Functional core, imperative shell (ADR-0014).
- The server is authoritative.
- Releases never drop a game in progress (`live-compatibility.md`).
- Infrastructure costs about $0–10 a month, on Google Cloud (ADR-0016).

ADR-0006 chose a custom Node room server and left the room lifecycle, reconnect and the HTTP surface to this decision.

Facts that shape it (research → "Facts"):

- Cloud Run supports WebSockets but cuts every connection within 60 minutes.
- An open WebSocket switches the instance to instance-based billing.
- Session affinity is only best effort.
- Cloud Run has no UDP.

## Options considered

1. **One runtime sized for the realtime game.** Every room runs on the UDP VM stack.
   - Simple.
   - Every word game pays for and waits on a VM: about $0.70 a month at 20 room-hours on demand, about $11 if left on.
2. **A shared room runtime, opt-in sync kits, and two host pools from one image** (chosen).
   - Lifecycle, reconnect, versioning and migration are built once.
   - Event-driven games run on Cloud Run for about $0–1.7 a month. The VM costs about $1.5–4.7 a month at 20 room-hours, only when realtime games are played.
3. **Two stacks.** Event-driven games on Firestore listeners and HTTP, realtime games on a room server.
   - About $0 for event-driven play.
   - But lobby, reconnect and versioning are built twice, timers need a scheduler, and every action costs a transaction. Kept as a possible later *shell* for the event kit.
4. **Colyseus as the shared runtime.**
   - Already rejected for realtime in ADR-0006, so this means two runtimes.
   - Its Schema state works against pure reducers.
5. **Each game owns its server.** Live compatibility gets solved once per game, and there is no platform core.

## Decision

### Room runtime (every game)

- **`room-core` is a pure room state machine:** Lobby → (Starting) → InGame ⇄ Intermission → Ended → Closed, with a `draining` flag.
  - Events: join, leave, disconnect, resume, kick, ready, settings, host transfer, start, host ready, start failed, game signals, timers, drain, migrate.
  - Effects are returned as data.
- **Every room is created on the standard pool.** For a realtime-pool game the shell starts the VM when the room is created, so the boot overlaps the lobby. The room passes through **Starting** when the host presses start: it waits for the VM only if it is not ready yet, then hands off to it through `RoomHandoff` (the same port as release migration), and clients reconnect there. The room stays on the VM until it closes, rematches included. If the VM does not come up in time, the room returns to Lobby with an error. *(Amended by ADR-0007, 2026-12-06: the VM starts when a realtime lobby is created, not when the game starts.)*
- **Join by code.**
  - 6 characters from a 31-character alphabet with no look-alikes (≈ 29.7 bits). Joins are rate-limited.
  - Codes are not reissued within 24 hours.
  - Invite link: `/<locale>/join/<code>`.
- **Room record** behind a `RoomStore` port: the room as an entity. Joins resolve codes through it.
  - Fields: code, game, settings, members (`playerId`, nickname, player or spectator, seat, identity token hash), host, status, `location { pool, hostUrl, build }`, `lastActivityAt`, and the latest safe-point snapshot.
  - It spans both pools and both builds during a drain.
  - The expected adapter is Firestore's free tier; task-3 confirms it. An in-memory adapter serves tests.
- **Identity is bound to the browser.**
  - `Principal = anonymous | account`, both carrying a `playerId`, behind an `IdentityProvider` port. Only anonymous exists now.
  - On first visit the browser keeps in `localStorage` a random public `playerId`, a secret 128-bit `identityToken`, the nickname and the locale. Every tab and room in that browser is the same player.
  - The token goes only over TLS, never in a URL or a log. The whole browser identity (`playerId`, token, nickname) lasts 30 days from its last use. Rooms store only the token's hash, so no central store or signing secret is needed.
  - The nickname is a separate field, not part of the token. Renaming sends `setNickname` and keeps `playerId` and token, so seat, team and progress stay.
  - A second tab with the same identity takes the seat over; the older tab is told the game is open elsewhere.
- **Transport port** with logical channels: `control` (WebSocket, JSON, Zod-validated, every game), `game-reliable`, and `game-unreliable` (realtime only).
  - The WebSocket adapter carries all channels. *(As built, 2026-12-28, [#315](https://github.com/AndriiZakopets/pet-game/issues/315), decided by agent, listed in [#300](https://github.com/AndriiZakopets/pet-game/issues/300): it pings every open connection every 25 s and terminates one that sent nothing since the last ping, no pong and no message, so a peer whose path died unseen leaves its room within 25–50 s and the room server logs `connection dropped: no answer to the heartbeat`. Browsers answer pings on their own; a client noticing a dead server is [#52](https://github.com/AndriiZakopets/pet-game/issues/52).)*
  - The WebRTC adapter adds a DataChannel, signalled over `control`.
- **Reconnect.**
  - The client retries with backoff (250 ms to 5 s) and sends `resume { code, playerId, identityToken, lastSeq }`.
  - Seats and game state are keyed by `playerId`, so a returning player is always the same player while the room exists.
  - Room members are players (with a seat) or spectators. The game's `seatHoldMs` (default 60 s) keeps a disconnected player's seat. After it the player becomes a spectator, the seat is free, and the game gets `seatVacated`. On return a spectator gets the old seat back if it is still free, otherwise takes any free seat the game allows. Nobody is removed from the room except by leaving, a kick, or the room closing.
  - The host passes on after 30 s away.
  - The same path serves drops, Cloud Run's connection cut, and migrations.
- **Versions.**
  - `build`: rooms are pinned to it.
  - `protocol` and per-game `gameProtocol`: the server accepts N and N-1.
  - `simVersion`: a mid-round move needs it to be equal.
  - The handshake is `hello` → `welcome` | `upgrade { now | next-safe-point }` | `reject`.
- **Safe points and migration.**
  - Each game declares `isSafePoint(state)`. Intermission always counts.
  - A draining room at a safe point freezes, encodes a versioned binary snapshot, and hands it off through a `RoomHandoff` port to the newest build in its pool. It then updates the room record and sends `migrate`, and clients resume with their browser identity.
  - Games supply pure `migrateSnapshot` chains, and N reads N+1's snapshots.
- **Persistence.**
  - The live room runs in its process; the room record is its durable copy.
  - The record is written on create, on member, status and location changes, and at every safe point (each turn, each level end). Never per action or tick.
  - **Crash recovery:** a client that cannot resume calls `POST /api/rooms/{code}/recover`; the API restores the room from the record's snapshot on a live process in its pool and updates `location`. The game resumes at its last safe point.
  - Hand-offs (release migration and game start) go through the record by default.
  - A room closes when empty, when inactive (by `lastActivityAt`), or when a cost guard's 30-minute wind-down ends it (Ended, reason `server-limit`, "server limit reached"; ADR-0013); the record is deleted by a store TTL 24 hours after closing. *(Amended by ADR-0013, 2026-12-06: wind-down as a close cause.)*

### Sync kits (games opt in to one)

- **`sync-event`.**
  - The game supplies pure `init`, `reduce(state, action, ctx) → Result`, `view(state, seat)`, declarative `timers(state)` and `isSafePoint`.
  - The shell validates and rate-limits, reduces, and sends each seat its own view with a `seq`.
  - Wall-clock timers live only in the shell.
  - No client prediction.
- **`sync-realtime`.**
  - The game supplies pure `step(state, inputs, tick)`, `tickHz`, a bounded input codec, an exact delta snapshot codec and `isSafePoint`. *(As built, 2026-12-26, [#69](https://github.com/AndriiZakopets/pet-game/issues/69), decided by agent, owner to confirm, [#300](https://github.com/AndriiZakopets/pet-game/issues/300): the input bound is the game's `inputMask`, one byte per seat per tick in the kit's own input message. A game's bit-packed input codec is not used on the wire: client → server traffic is ingress, which the egress budget does not count, and packing would need a new protocol version. The delta codec (`RealtimeGame.delta`) and the game's own snapshot rate (`RealtimeGame.snapshotEvery`) are optional; without a delta codec every snapshot is a keyframe.)* *(As built, 2026-12-26, [#301](https://github.com/AndriiZakopets/pet-game/issues/301), decided by agent, listed in [#300](https://github.com/AndriiZakopets/pet-game/issues/300): an optional `RealtimeGame.restart(state)` is the host's restart, sent as the room protocol's host-only `restart`. The server applies it between two ticks and the next snapshot carries it to every client, as it does a seat change; a game frozen for a move refuses it.)*
  - The kit owns everything in ADR-0005: the loop, clock sync, scheduled inputs, relayed inputs, client re-simulation, smoothing, transport selection and config.
  - It also runs over WebSocket alone, degraded under loss; on the VM that is the per-client fallback when a DataChannel cannot open. The platformer runs on UDP from the start and never on the standard pool.
- Both kits keep the rules in the functional core. Only the shell's clock and transport differ.

### Game contract

A game package exports a `GameDefinition`:

- `id`;
- `versions { simVersion, gameProtocol, snapshot }`;
- `players { min, max, joinInProgress, seatHoldMs }`;
- `settings { Zod schema, defaults }`;
- `messages` (a Zod schema);
- `sync` (one kit);
- `snapshot { encode, decode, migrate }`;
- `hosting { pool: 'standard' | 'realtime' }` (where the game runs; lobbies are always on `standard`);
- `i18n` (a namespace and lazy catalogs);
- a lazy `client` module;
- `catalog` metadata as message keys.

The sketch is in the research report, section 4. Phase C turns it into code.

### Packages and dependencies

- `room-core`, `room-protocol`, `game-contract`, `sync-event`, `sync-realtime`, `transport-ws`, `transport-webrtc`, the shared server package `packages/room-server`; one thin entry app per pool, `apps/room-server-standard` and `apps/room-server-realtime`, and `apps/web`; `games/<id>/{core,client,manifest,definition}`, where the lobby-facing `manifest` is split from the runtime `definition`.
- The platform never imports a game. A game imports the contract and one kit. Only the server package and the entry apps import transports; only `apps/room-server-realtime` imports `transport-webrtc`. *(Amended by ADR-0007, 2026-12-06: one entry app per pool over a shared package instead of one `apps/room-server` image; games split into `manifest` and `definition`.)*
- `transport-webrtc` (the native `node-datachannel`) loads only when the realtime pool is enabled.

### Infrastructure

| Pool | Runs | Default or opt-in | Cost at 20 room-hours/month (prices partly unverified) |
|---|---|---|---|
| **standard** | `apps/room-server-standard` on Cloud Run, WebSocket only, `europe-central2`; API, control channel, every lobby, event-driven games | default for every game | $0 idle; ≈ $0–1.7 |
| **realtime** | `apps/room-server-realtime` (its own image over the same `packages/room-server`, *amended by ADR-0007*) on a Compute Engine VM with UDP (WebRTC) and WebSocket, started when a realtime lobby is created and stopped when idle | opt-in: `hosting.pool: 'realtime'` | ≈ $0.40 idle (disk); ≈ $1.5–4.7 including egress |

All players of a room must reach its process. On Cloud Run the expected setup is one instance per revision, addressed by revision tag through the room record. Task-3 proves it.

## Consequences

**Easier**

- A new event-driven game costs no infrastructure and no netcode work. It writes `reduce` and `view`.
- Lifecycle, reconnect, versioning and migration are written once and tested with property-based tests in one pure package.
- The realtime VM runs only while realtime lobbies and games are open; lobbies never wait for it. *(Amended by ADR-0007.)*
- A returning player is never a stranger: identity survives drops, long absences and releases.
- Cloud Run's 60-minute connection cut, network drops and releases all go through one resume path.

**Harder**

- Two host pools to deploy, drain and monitor (task-3, task-10).
- A shared store for room records from the start, because joins must work across pools and builds. About one write a minute per word game and a few per level, inside Firestore's free tier.
- Crash recovery replays at most the current turn or level.
- A realtime game start waits for the VM boot only when the VM is not ready by then (it starts with the lobby, ADR-0007), and every start includes a hand-off.
- Anyone with access to the browser's storage is that player. Acceptable for anonymous play among friends; accounts later add real sign-in.
- Per-player views cost one encode per seat per action. That is trivial at a few actions a minute.
- Cloud Run instance time is billed while sockets are open, so many idle-but-connected rooms cost money. Mitigations: idle timeouts, and the Firestore shell (option 3) if it ever matters.

**Follow-ups**

- **task-3:**
  - Room record store (Firestore expected), its TTL policy and the recover endpoint.
  - The `RoomHandoff` mechanism.
  - Revision-tag routing with `max-instances = 1`.
  - VM boot time at game start, and the start timeout.
  - Cloud Run idle billing after the last socket.
  - The Tier 1 or Tier 2 region price for `europe-central2`.
  - Both pools in the release runbook.
- **task-11:** lint rules for the package boundaries above.
- **task-12:**
  - `room-core`, `room-protocol`, `game-contract`, `sync-realtime`, `transport-ws` and `transport-webrtc`, and both host pools with the start hand-off, for the walking skeleton.
  - `sync-event` can follow.
- **Phase C:** turn the contract sketch into code; lobby UI from the settings schema.

**Revisit if**

- Cloud Run instance time for event-driven rooms exceeds about $3 a month: add the Firestore shell for `sync-event`.
- A game needs neither kit, for example a slow 10 Hz simulation: add a third kit against the same contract.
- Room-record writes approach the free tier: write snapshots less often (every few turns).

## Owner's verdict

- **First review (2026-12-05):**
  - Option 2 (shared runtime, kits, pools) accepted.
  - The platformer runs on UDP from the start (proven on a Google Cloud VM in task-14); no WebSocket-only phase on Cloud Run.
  - The VM starts when a game starts, not when its page opens; lobbies live on Cloud Run with a hand-off at start.
  - No crash checkpoints now.
  - Asked what happens when the seat hold expires, and required identity bound to the browser, not lost after a timeout. Revision 2 replaces the per-tab seat token with a browser identity.
- **Second review (2026-12-05):** identity lasts 30 days together with the nickname; renaming keeps the identity.
- **Seat hold (2026-12-05):** short, and an absent player becomes a spectator instead of being thrown out.
- **Third review (2026-12-05):** room records are added (room as an entity with members, status, last activity and the safe-point snapshot; closing on inactivity), replacing "no crash checkpoints".
- **Accepted (2026-12-05).**

## Revision log

- 2026-12-05, accepted (revision 2, see Owner's verdict).
- 2026-12-10, amended in place ([#155](https://github.com/AndriiZakopets/pet-game/issues/155), ADR-0025's rule): Room runtime, Packages, Infrastructure and Consequences follow ADR-0007 (one entry app per pool over `packages/room-server`, `manifest`/`definition` split, the VM starts with a realtime lobby); Persistence follows ADR-0013 (a cost guard's wind-down closes a room).
- 2026-12-26, as-built note ([#69](https://github.com/AndriiZakopets/pet-game/issues/69), decided by agent, owner to confirm, [#300](https://github.com/AndriiZakopets/pet-game/issues/300)): `sync-realtime`: the input bound is `inputMask` and a game's packed input codec is not on the wire; the delta codec and the snapshot rate are optional game hooks.
