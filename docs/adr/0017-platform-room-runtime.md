# ADR-0017: Platform room runtime with opt-in sync kits and host pools

- **Status:** Proposed
- **Date:** 2026-12-05
- **Research:** [docs/research/013-platform-room-runtime.md](../research/013-platform-room-runtime.md)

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

- **`room-core` is a pure room state machine:** Lobby → InGame ⇄ Intermission → Ended → Closed, with a `draining` flag.
  - Events: join, leave, disconnect, resume, kick, ready, settings, host transfer, start, game signals, timers, drain, migrate.
  - Effects are returned as data.
- **Join by code.**
  - 6 characters from a 31-character alphabet with no look-alikes (≈ 29.7 bits). Joins are rate-limited.
  - Codes are not reissued within 24 hours.
  - Invite link: `/<locale>/join/<code>`.
- **Room directory port:** `code → { pool, hostUrl, build, gameId, state }`.
  - It spans both pools and both builds during a drain.
  - The expected adapter is Firestore's free tier; task-3 confirms it. An in-memory adapter serves tests.
- **Identity.**
  - `Principal = anonymous | account`, behind an `IdentityProvider` port. Only anonymous exists now.
  - A room-scoped random **seat token** (128 bits, in `sessionStorage`) is the only reconnect credential. It is never put in a URL or a log.
- **Transport port** with logical channels: `control` (WebSocket, JSON, Zod-validated, every game), `game-reliable`, and `game-unreliable` (realtime only).
  - The WebSocket adapter carries all channels.
  - The WebRTC adapter adds a DataChannel, signalled over `control`.
- **Reconnect.**
  - The client retries with backoff (250 ms to 5 s) and sends `resume { code, seatToken, lastSeq }`.
  - The seat is held for the game's `seatGraceMs`.
  - The host passes on after 30 s away.
  - The same path serves drops, Cloud Run's connection cut, and migrations.
- **Versions.**
  - `build`: rooms are pinned to it.
  - `protocol` and per-game `gameProtocol`: the server accepts N and N-1.
  - `simVersion`: a mid-round move needs it to be equal.
  - The handshake is `hello` → `welcome` | `upgrade { now | next-safe-point }` | `reject`.
- **Safe points and migration.**
  - Each game declares `isSafePoint(state)`. Intermission always counts.
  - A draining room at a safe point freezes, encodes a versioned binary snapshot, and hands it off through a `RoomHandoff` port to the newest build in its pool. It then updates the directory and sends `migrate`, and clients resume with their seat tokens.
  - Games supply pure `migrateSnapshot` chains, and N reads N+1's snapshots.
- **Persistence.**
  - Room state lives in its process.
  - Only directory entries and in-transit snapshots are stored, both with a TTL.
  - Crash checkpoints at safe points are a later opt-in, not built now.

### Sync kits (games opt in to one)

- **`sync-event`.**
  - The game supplies pure `init`, `reduce(state, action, ctx) → Result`, `view(state, seat)`, declarative `timers(state)` and `isSafePoint`.
  - The shell validates and rate-limits, reduces, and sends each seat its own view with a `seq`.
  - Wall-clock timers live only in the shell.
  - No client prediction.
- **`sync-realtime`.**
  - The game supplies pure `step(state, inputs, tick)`, `tickHz`, a bounded input codec, an exact delta snapshot codec and `isSafePoint`.
  - The kit owns everything in ADR-0005: the loop, clock sync, scheduled inputs, relayed inputs, client re-simulation, smoothing, transport selection and config.
  - It also runs over WebSocket alone, degraded under loss.
- Both kits keep the rules in the functional core. Only the shell's clock and transport differ.

### Game contract

A game package exports a `GameDefinition`:

- `id`;
- `versions { simVersion, gameProtocol, snapshot }`;
- `players { min, max, joinInProgress, seatGraceMs }`;
- `settings { Zod schema, defaults }`;
- `messages` (a Zod schema);
- `sync` (one kit);
- `snapshot { encode, decode, migrate }`;
- `hosting { pool: 'standard' } | { pool: 'realtime', fallback? }`;
- `i18n` (a namespace and lazy catalogs);
- a lazy `client` module;
- `catalog` metadata as message keys.

The sketch is in the research report, section 4. Phase C turns it into code.

### Packages and dependencies

- `room-core`, `room-protocol`, `game-contract`, `sync-event`, `sync-realtime`, `transport-ws`, `transport-webrtc`; `apps/room-server` and `apps/web`; `games/<id>/{core,client,definition}`.
- The platform never imports a game. A game imports the contract and one kit. Only `apps/room-server` imports transports.
- `transport-webrtc` (the native `node-datachannel`) loads only when the realtime pool is enabled.

### Infrastructure

| Pool | Runs | Default or opt-in | Cost at 20 room-hours/month (prices partly unverified) |
|---|---|---|---|
| **standard** | `apps/room-server` on Cloud Run, WebSocket only, `europe-central2`; API, control channel, event-driven rooms, realtime fallback | default for every game | $0 idle; ≈ $0–1.7 |
| **realtime** | the **same image** on an on-demand Compute Engine VM with UDP (WebRTC) and WebSocket | opt-in: `hosting.pool: 'realtime'` | ≈ $0.40 idle (disk); ≈ $1.5–4.7 including egress |

All players of a room must reach its process. On Cloud Run the expected setup is one instance per revision, addressed by revision tag through the directory. Task-3 proves it.

## Consequences

**Easier**

- A new event-driven game costs no infrastructure and no netcode work. It writes `reduce` and `view`.
- Lifecycle, reconnect, versioning and migration are written once and tested with property-based tests in one pure package.
- The realtime VM exists only while realtime games are played, and the platformer can run on the standard pool until it does.
- Cloud Run's 60-minute connection cut, network drops and releases all go through one resume path.

**Harder**

- Two host pools to deploy, drain and monitor (task-3, task-10).
- A shared directory store from the start, because joins must work across pools and builds.
- Per-player views cost one encode per seat per action. That is trivial at a few actions a minute.
- Cloud Run instance time is billed while sockets are open, so many idle-but-connected rooms cost money. Mitigations: idle timeouts, and the Firestore shell (option 3) if it ever matters.

**Follow-ups**

- **task-3:**
  - Directory store (Firestore expected).
  - The `RoomHandoff` mechanism.
  - Revision-tag routing with `max-instances = 1`.
  - VM boot time and pre-start.
  - Cloud Run idle billing after the last socket.
  - The Tier 1 or Tier 2 region price for `europe-central2`.
  - Both pools in the release runbook.
- **task-11:** lint rules for the package boundaries above.
- **task-12:**
  - `room-core`, `room-protocol`, `game-contract`, `sync-realtime` and `transport-ws` for the walking skeleton.
  - `sync-event` and `transport-webrtc` can follow.
- **Phase C:** turn the contract sketch into code; lobby UI from the settings schema.

**Revisit if**

- Cloud Run instance time for event-driven rooms exceeds about $3 a month: add the Firestore shell for `sync-event`.
- A game needs neither kit, for example a slow 10 Hz simulation: add a third kit against the same contract.
- Losing rooms on a crash becomes a real complaint: turn on safe-point checkpoints.

## Owner's verdict

Pending.
