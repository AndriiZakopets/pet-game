# 013: Platform room runtime and per-game sync models

- Task: task-13
- Date: 2026-12-05
- Outcome: [ADR-0017](../adr/0017-platform-room-runtime.md) **Accepted** (2026-12-05), revision 2 after the owner's reviews (see "Owner's first review" and later sections)

## Question

The catalog will hold two kinds of games (`docs/VISION.md` → "Game categories"):

- **Realtime.** The co-op platformer: a 256 Hz fixed tick, input delay with whole-world client re-simulation, UDP first (ADR-0005).
- **Event-driven.** Codenames-style party games: state changes only on a player action or a timer, a few messages a minute.

What do all games share, and what does only a realtime game need? The goal is that one game's needs never become the whole platform's infrastructure. The task asks for:

- the **room runtime** that every game shares;
- the **sync models**, as kits a game opts into;
- a sketch of the **game contract**;
- the **infrastructure**, default and opt-in, with costs;
- **two walkthroughs**, end to end.

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| Platform core is game-agnostic; games are packages implementing a contract | `engineering.md` rule 4, AGENTS.md | The runtime knows rooms, seats and versions. It never knows a level, a card or a jump. |
| Functional core, imperative shell | ADR-0014 | Room lifecycle and game rules are pure reducers. Clocks, sockets and storage stay in the shell. |
| Server is authoritative; inputs are validated | `security-privacy.md` | Every game message is schema-checked, size-limited and rate-limited at the shell edge, for both kinds of game. |
| A release never drops a game in progress | `live-compatibility.md` rules 1–6 | Rooms are pinned to a version, the protocol accepts N-1, rooms move at safe points, and snapshots evolve expand/contract. |
| Realtime netcode: 256 Hz, UDP first with WebSocket fallback, one process per room | ADR-0005 | Only realtime games need a UDP-capable host. Cloud Run has no UDP ingress. |
| Custom room server on Node, TS 7, Zod at the boundary, no storage yet | ADR-0006 | The runtime is our own code. ADR-0006 defers room lifecycle, reconnect and the HTTP surface to this task. |
| Infrastructure ≈ $0–10/month, Google Cloud only, Warsaw | VISION, ADR-0016 | The default path must scale to zero. Paid capacity is opt-in per game. |
| Join by short code or link; anonymous now, accounts later | VISION | Identity sits behind an abstraction from day one. |

## Facts that shape the design

All from primary sources, accessed 2026-12-05.

**Cloud Run and WebSockets**

- WebSockets work on Cloud Run services "with no additional configuration required" ([websockets]).
- A WebSocket is a request. It is cut when the request timeout expires: 5 minutes by default, at most 60 minutes ([websockets], [timeout]). **Every connection to Cloud Run ends within an hour**, so reconnect must be seamless anyway.
- "A Cloud Run instance that has *any* open WebSocket connection is considered active, so CPU is allocated and the service is billed as instance-based billing" ([websockets]). The request-based free tier does not cover the time a socket is open.
- Session affinity is best effort: "you cannot assume that a client will always reconnect to the same instance, even when session affinity is enabled" ([affinity]). For state shared across instances, Google points to Memorystore pub/sub or Firestore realtime updates ([websockets]).
- The container contract describes only TCP/HTTP. UDP is not mentioned ([contract]); this matches research 001.

**Prices** (Google's pricing tables are rendered by JavaScript, so these come from cached copies and are **unverified**)

- Cloud Run instance-based billing: Tier 1 ≈ $0.000018 per vCPU-second and $0.000002 per GiB-second. Tier 2 ≈ $0.0000216 and $0.0000024 ([run-pricing]). Whether `europe-central2` is Tier 1 or Tier 2 is **unverified**. The estimates below use Tier 2 as the upper bound.
- Free tier, verified ([free]):
  - Cloud Run, request-based billing only: 180,000 vCPU-seconds, 360,000 GiB-seconds and 2 million requests a month, per billing account.
  - Cloud Run instance-based billing: a free tier exists (reported as 240,000 vCPU-seconds and 450,000 GiB-seconds in Tier 1). Whether it applies in our region is **unverified**.
  - Firestore: 50,000 reads, 20,000 writes and 20,000 deletes per day, 1 GiB stored, per project.
  - Compute Engine: the free e2-micro exists only in three US regions.
- Firestore realtime listeners bill one document read per changed result, plus a fresh query when a listener reconnects without offline persistence ([fs-pricing]).
- Compute Engine and egress figures come from research 001 ("Hosting implications", "Bandwidth and cost"). They are partly unverified there.

## What every game shares, and what only some games need

| Concern | Every game (room runtime) | Only realtime games (realtime kit) |
|---|---|---|
| Room lifecycle: lobby, start, rounds, end, close | yes | hand-off to the realtime pool at start |
| Join by code or link, seats, host, ready-check, settings | yes | — |
| Identity bound to the browser (anonymous now, accounts later) | yes | — |
| Control channel over WebSocket, JSON, schema-validated | yes | — |
| Reconnect as the same player | yes (resume the seat) | keyframe, idle body, smoothing (ADR-0005) |
| Protocol version negotiation, pinned build, drain | yes | — |
| Snapshots, safe points, migration to a new version | yes (mechanism) | mid-level move only with the same `simVersion` |
| Rate limits, size limits, idle and empty timeouts | yes | — |
| Fixed-step tick loop at 256 Hz | — | yes |
| Clock sync, scheduled inputs, input delay | — | yes |
| Binary delta snapshots, relayed inputs | — | yes |
| Client whole-world re-simulation, smoothing buffer | — | yes |
| WebRTC DataChannel (UDP) and its signalling | — | yes |
| A UDP-capable host (Compute Engine VM) | — | yes |

Everything in the left column is ordinary web-app work and runs on the cheapest host. Everything in the right column is one package and one optional host pool.

## Options

### Option A — One runtime sized for the most demanding game

Every room, including a word game, runs on the realtime stack: the tick loop, the binary codec and a UDP-capable VM.

- **Fit.** One code path. But a word game gets a 256 Hz loop it does not need, and its rooms wait for a VM to boot.
- **Monthly cost.** The VM runs whenever any room is open: about $0.70 at 20 room-hours on demand, about $11 if left on (research 001). It is paid for event-driven play too.
- **Risks.** Exactly the outcome task-13 exists to prevent: realtime needs become platform infrastructure. VM cold start for every game.

### Option B — Shared room runtime with opt-in sync kits and host pools (the starting hypothesis)

One room runtime that every game uses. Games choose a **sync kit**: event-driven or realtime tick. Both kits keep the rules pure; they differ in the shell's clock and transport. The same server image runs in two **host pools**:

- **standard pool** on Cloud Run, WebSocket only. The default for every game.
- **realtime pool** on an on-demand Compute Engine VM, WebRTC DataChannel plus WebSocket. Used only by games that declare it.

- **Fit.** Every non-negotiable holds. One lifecycle, one reconnect, one version-and-migration mechanism, written and tested once. Event-driven games never load the realtime kit or wait for a VM.
- **Monthly cost.** Event-driven play ≈ $0–2, realtime play ≈ $1.5–5 at 20 room-hours (see "Cost by host pool").
- **Risks.** Two host pools to deploy and drain (task-3). The room records have to span both pools and several versions, so they need a small shared store.

### Option C — Two separate stacks per category

Event-driven games run serverless:

- Clients subscribe to per-player view documents in Firestore.
- Actions go to a Cloud Run HTTP endpoint that runs `reduce` inside a Firestore transaction.
- Realtime games use a room server as in option B.

- **Fit.** Truly scale-to-zero for event-driven play, because no socket keeps an instance alive.
- **Monthly cost.** About $0 within Firestore's free tier. An 8-player game at about 200 actions an hour writes about 1,600 view documents and delivers about 1,600 reads an hour, so the free tier covers roughly 12 game-hours a day.
- **Risks.**
  - **Two runtimes.** Lobby, reconnect, versioning and migration are built twice, on two different models.
  - Every action costs a transaction plus N writes, and 100–300 ms of latency (**unverified**; Firestore does not publish a latency figure).
  - Timers need Cloud Tasks or a scheduler.
  - Hidden information needs one document per player and careful security rules.
  - Local and e2e testing needs the Firestore emulator.
- **Worth keeping.** Because the event kit's core is a pure reducer, this option can return later as a second *shell* for the same kit if Cloud Run instance time ever matters. Nothing in a game would change.

### Option D — Adopt a framework (Colyseus 0.18) as the shared runtime

Colyseus has rooms, matchmaking and `allowReconnection`.

- **Fit.** ADR-0006 already rejected it for the realtime game: no WebRTC transport, and a `Predict` model the owner rejected. Using it only for event-driven games means two runtimes again: Colyseus plus our own realtime server.
- **Monthly cost.** The same hosts as option B.
- **Risks.** Its Schema state sync replaces our pure reducer and view functions with its own mutable state model, which works against ADR-0014.

### Option E — Each game owns its server; the platform is only a catalog (simplest viable)

- **Fit.** The least shared code. But every game re-implements codes, reconnect, version pinning and migration, and none of the standards are enforced in one place.
- **Monthly cost.** Per game. Every game is a separate deployment.
- **Risks.** It breaks "platform core stays game-agnostic" in the other direction: there is no platform core. Live compatibility gets solved once per game.

## Comparison table

| | A: one realtime runtime | **B: shared runtime + kits + pools** | C: two stacks | D: Colyseus | E: per-game servers |
|---|---|---|---|---|---|
| Event-driven games pay for realtime infra | yes | **no** | no | no | no |
| Lifecycle, reconnect, versioning built once | yes | **yes** | no (twice) | no (twice) | no (per game) |
| FCIS: rules are pure reducers | yes | **yes** | yes | partly (Schema state) | depends |
| Live compatibility in one place | yes | **yes** | two mechanisms | two mechanisms | per game |
| Idle cost | VM off: ≈ $0.40 disk | **≈ $0.40 disk** (realtime pool) | ≈ $0.40 disk | ≈ $0.40 disk | per game |
| Event-driven play, 20 h/month | ≈ $0.70 VM | **≈ $0–1.7** | ≈ $0 | ≈ $0–1.7 | ≈ $0–1.7 |
| Cold start for a word game | VM boot | **Cloud Run (seconds)** | none | Cloud Run | Cloud Run |
| Solo-developer effort | low | **medium** | high | high | high, and grows per game |
| Agent friendliness | one model | **one model, two kits** | two models | framework docs + ours | many servers |

## Recommendation: option B

### 1. Package layout

```text
packages/
  room-core/          pure: room state machine, seats, codes, versions, safe-point policy
  room-protocol/      pure: control-channel messages (types + Zod schemas), handshake
  game-contract/      types only: GameDefinition, kit interfaces
  sync-event/         pure core + shell driver for event-driven games
  sync-realtime/      pure core + shell driver + client loop for tick games (ADR-0005)
  transport-ws/       shell adapter: WebSocket (server: ws; client: browser WebSocket)
  transport-webrtc/   shell adapter: DataChannel (server: node-datachannel) + signalling
apps/
  room-server/        the process: HTTP API, transports, room registry, game registry
  web/                platform SPA; game client bundles lazy-loaded per route
games/
  <game>/core         pure rules (reduce/step, view, safe points, snapshot migrations)
  <game>/client       rendering and UI (React, or PixiJS for realtime)
  <game>/definition   the GameDefinition object
```

Dependency rules, enforced by pnpm strict dependencies and oxlint (ADR-0006, task-11):

- The platform packages never import a game.
- A game imports `game-contract` and exactly one kit.
- Only `apps/room-server` imports transport adapters.
- `transport-webrtc`, with its native `node-datachannel` dependency, is loaded only when the realtime pool is enabled by config.

### 2. The room runtime

**Room lifecycle** is a pure state machine in `room-core`: `reduceRoom(room, event, ctx) → { room, effects }`. Effects are data (send, schedule timer, close, hand off), carried out by the shell.

```text
            create (always on the standard pool)
              │
              ▼
  ┌──────► Lobby ──start──► Starting ──host ready, room moved──► InGame ──round ends──► Intermission
  │          ▲                 │                                 │   ▲                     │
  │          │◄──start failed──┘                                 │   └─────next round──────┘
  │          └─────────────rematch──────────── Ended ◄──game over┘
  │                                              │
  └──── migrated in                              ▼
                                               Closed   (also from any state: empty timeout, idle timeout, host closes)
```

- **Lobby.** Seats, nicknames, ready-check, game settings, host controls (kick, start, transfer host). The platform renders it the same for every game. **Every room is created on the standard pool (Cloud Run)**, whatever the game. A realtime room moves to the realtime pool once, at its first start, and stays there until it closes (a rematch lobby is on the VM).
- **Starting.** Only for games on the realtime pool (owner, 2026-12-05: start the VM when the game starts).
  1. The host presses start; the room freezes the lobby and shows "preparing the game server…" (a message key).
  2. The shell asks for a realtime host: it starts the VM if it is stopped and waits for its health check.
  3. The room hands its snapshot to that host through the same `RoomHandoff` port that release migration uses, updates the room record and sends `migrate`. Clients reconnect to the VM and the game begins there.
  4. If the host does not come up within a timeout, the room returns to Lobby with an error message. There is no WebSocket-on-Cloud-Run fallback for the platformer; the owner chose UDP from the start, and the WebSocket fallback of ADR-0005 runs on the VM itself, for clients whose DataChannel cannot open.

  Games on the standard pool go from Lobby to InGame directly.
- **InGame.** The kit owns the game state. The room only routes messages and watches for the kit's `roundEnded`, `gameOver` and `safePoint` signals.
- **Intermission.** Between rounds or levels. Always a safe point.
- **Ended.** Results, then rematch (back to Lobby with the same seats) or leave.
- **Closed.** The room is released and its code unregistered.
- **Draining.** An overlay flag, not a state. It is set when the process's build is being replaced. A draining room accepts no new joiners, finishes or migrates at the next safe point, and existing seats keep playing.

Events: `join`, `leave`, `disconnect`, `resume`, `kick`, `setReady`, `setSettings`, `transferHost`, `start`, `hostReady`, `startFailed`, `gameSignal`, `timer`, `drain`, `migrateOut`, `migrateIn`. Each has property-based tests, for example "a room never has more seated players than the game's maximum" and "exactly one host while any seat is connected".

**Join by code.**

- Codes are 6 characters from a 31-character alphabet with no look-alikes (`0/O`, `1/I/L` removed), for example `K7M-Q4X`. That is 31⁶ ≈ 887 million codes, about 29.7 bits.
- With join attempts rate-limited per IP and per session (`security-privacy.md`), guessing is impractical for a handful of live rooms.
- A code lives as long as its room, plus a short grace period, and is not reissued within 24 hours.
- The invite link is `/<locale>/join/<code>`. The locale prefix only picks the first language; the player can still switch.
- A **room record** in a `RoomStore` port is the room as an entity (owner, 2026-12-05). Joins resolve the code through it. See "Persistence".
  - It must work across both pools and across the old and new build during a drain, so it lives outside the processes. The expected adapter is Firestore, well inside the free tier. Task-3 confirms it.
  - The in-memory adapter serves tests and a single process.

**Identity is bound to the browser** (owner, 2026-12-05). A player never turns into someone else because a timer ran out.

- `Principal = { kind: 'anonymous', playerId, nickname } | { kind: 'account', accountId, playerId, nickname }`, behind an `IdentityProvider` port. Only the anonymous provider exists now.
- **Anonymous browser identity.** On the first visit the browser creates and keeps in `localStorage`:
  - `playerId`: a random public id, used in game state and shown to nobody;
  - `identityToken`: 128 random bits, the secret that proves "I am this `playerId`";
  - the nickname and locale.

  Every tab and every room in that browser is the same player. The token is sent only over TLS, never in a URL or a log. The whole browser identity (`playerId`, token, nickname) is kept for 30 days from its last use and then replaced (owner, 2026-12-05; `security-privacy.md` rule 5). Playing at least once a month keeps it forever.
- **The nickname is not part of the token.** The token is an opaque random secret and proves only "I am this `playerId`". The nickname is a separate field beside it. Renaming changes only that field: the browser sends `setNickname` to the room (validated and filtered like a join), and `playerId` and token stay the same, so the player keeps their seat, team and progress.
- **Rooms keep only a hash.** On join the room stores `playerId → hash(identityToken)`. On resume it checks the hash. No central identity store and no signing secret are needed. A hand-off carries the hashes to the new process.
- **Two tabs, one player.** If the same identity connects from a second tab, the newer connection takes over the seat and the older tab shows "this game is open in another tab". E2E tests already use one browser context per player (ADR-0006), so each test player has its own identity.
- When accounts arrive, signing in links the browser's `playerId` to the account; the room contract does not change.
- Nicknames are normalized, limited and filtered at join (`security-privacy.md`).

**Transport.**

- A connection is a port with logical channels:
  - `control`: reliable and ordered; JSON validated by Zod.
  - `game-reliable`.
  - `game-unreliable`: realtime only.
- The WebSocket adapter provides all three on one socket. Unreliable maps to reliable, and binary frames carry realtime data.
- The WebRTC adapter adds an unreliable, unordered DataChannel. Its signalling (SDP offer and answer, ICE candidates) runs over the control channel.
- The control channel is always a WebSocket, for every game and every pool. WebRTC is an upgrade of the game channel only.

**Reconnect.**

- On a drop the client retries with exponential backoff and jitter: 250 ms start, 5 s cap, a "reconnecting" banner after 1 s (ADR-0005 shows it after 250 ms for realtime).
- It sends `resume { code, playerId, identityToken, lastSeq }`.
- Seats belong to a `playerId`, and game state is keyed by `playerId`. A returning player is always the same player, with the same nickname, team, role or body, for as long as the room exists.
- **Room members are players or spectators.** A member is anyone in the room: a **player** holds a seat, a **spectator** watches (`view(state, 'spectator')`, or the realtime snapshot stream). Both keep their browser identity and nickname.
- **Seat hold is short, and nobody is thrown out of the room** (owner, 2026-12-05). `seatHoldMs` defaults to **60 s** for every game; a game may change it.
  - Within the hold: the seat stays theirs, nobody else can take it, and the game treats them as briefly absent (the platformer idles the body; the word game lets the team continue).
  - After the hold: the player becomes a **spectator** and the seat is free for others. The room sends the game a `seatVacated` signal; the game decides what that means (the platformer removes the idle body at the next safe point; the word game keeps the player's team and role in its state under their `playerId`).
  - On return: a spectator gets their old seat back automatically if it is still free. If someone took it, they stay a spectator, can take any free seat, and the game decides whether a mid-game seat is allowed (`joinInProgress`).
- A member leaves the room entirely only by an explicit "leave", a kick by the host, or the room closing.
- The host role passes to the longest-seated connected player if the host is gone longer than 30 s.
- The kit decides what to resend on resume: a fresh player view (event-driven) or a keyframe (realtime).
- The same path serves a network drop, Cloud Run's 60-minute connection cut, and a migration.

**Protocol and simulation versioning.** Four versions, each with one job:

| Version | Owned by | Changes when | Compatibility rule |
|---|---|---|---|
| `build` | release | every deploy | rooms are pinned to the build that created them |
| `protocol` | `room-protocol` | the control envelope changes | server accepts N and N-1 (`live-compatibility.md` rule 2) |
| `gameProtocol` | each game | the game's messages change | server accepts N and N-1 per game |
| `simVersion` | each game | the same inputs could give a different state (rules, tick rate, level tuning) | a mid-round move needs equal `simVersion`; otherwise wait for a safe point (ADR-0005) |

**Handshake.**

1. The client sends `hello { protocol: [min, max], build, game: { id, gameProtocol: [min, max], simVersion } }`.
2. The server answers one of:
   - `welcome { protocol, gameProtocol, config }`;
   - `upgrade { when: 'now' | 'next-safe-point' }`: the client reloads at the next safe point, and the room can keep it seated in a degraded mode until then, as ADR-0005 does with server-state-only drawing for realtime;
   - `reject { reason }`: a message key, never a crash.

**Safe points, snapshots and migration.**

- A game declares `isSafePoint(state)`.
  - Intermission is always a safe point.
  - Event-driven games may also declare one after every completed turn.
  - Realtime games declare only between levels.
- The room snapshot is binary: `{ snapshotVersion, room: {seats, host, settings, phase}, game: { id, simVersion, gameSnapshotVersion, bytes } }`. The game encodes its own part.
- **Migration** (`live-compatibility.md` rules 1 and 6) runs when a room is draining and reaches a safe point:
  1. The room freezes input.
  2. It encodes the snapshot.
  3. It hands the snapshot off through a `RoomHandoff` port to a process on the newest build in the same pool.
  4. It updates the room record and sends `migrate { hostUrl }`.
  5. Clients reconnect with their browser identity behind a "loading next round" screen.
- If the new build has the same `simVersion`, a realtime room may move mid-level (ADR-0005, item 7).
- How the hand-off travels (a direct authenticated call or a short-lived object in storage) is task-3's choice; the port hides it.
- **Snapshot evolution.** A game provides a pure `migrateSnapshot(fromVersion, bytes)` chain. Version N must read N+1's snapshot so a rollback works. Contract tests load N-1 and N+1 snapshots (`engineering.md`, contract level).

**Persistence.**

The live room runs in its process; the **room record** is its durable copy (owner, 2026-12-05).

- **Fields:**
  - `code`, `gameId`, `settings`, `createdAt`;
  - `members`: `playerId`, nickname, player or spectator, seat, hash of the identity token; and the host;
  - `status`: lobby, starting, in game, intermission, ended, closed;
  - `location`: `{ pool, hostUrl, build }`;
  - `lastActivityAt`;
  - `snapshot`: the latest safe-point snapshot with its `simVersion` and snapshot version.
- **When it is written** (never per action or per tick):
  - on create, on member changes (join, leave, seat freed, nickname change), on status and location changes;
  - at every safe point: each completed turn of an event-driven game, each level end of a realtime game.

  For a word game that is about one write a minute; for the platformer, a few per level. Firestore's free tier allows 20,000 writes a day.
- **Crash recovery.** If a client cannot resume, it calls `POST /api/rooms/{code}/recover`. The API checks the host in `location`. If the host is down or no longer knows the room, the API restores the room from `snapshot` on a live process in its pool (starting the VM if needed), updates `location`, and clients reconnect. The room comes back at its last safe point: the current turn or the current level is replayed. No heartbeat writes are needed.
- **Hand-off.** Release migration and the start hand-off write the snapshot to the record first; the receiving process reads it from there. That makes the store the default `RoomHandoff` adapter (task-3 can still choose a direct call).
- **Inactivity.** A room closes when it is empty for its empty timeout, or has no actions for its idle timeout, measured by `lastActivityAt`. The record is then marked closed, and a store TTL deletes it 24 hours later, so nicknames are not kept (`security-privacy.md`, personal data).
- Later, accounts and stats get their own ports.

### 3. Sync models (kits)

Both kits keep game logic in the functional core. Only the shell's clock and transport differ.

**Event-driven kit (`sync-event`).** The game supplies pure functions:

```ts
type EventSync<S, A, V> = {
  kind: 'event';
  init(setup: GameSetup): S;                                  // seats, settings, seeded RNG
  reduce(state: S, action: A, ctx: ActionCtx): Result<{ state: S; signals: Signal[] }, Rejection>;
  view(state: S, seat: SeatId | 'spectator'): V;              // hides secret information per player
  timers(state: S): readonly { id: string; at: Tick | Instant }[]; // declarative; the shell schedules them
  isSafePoint(state: S): boolean;
};
// ActionCtx = { seat, now: Instant, rng: SeededRng }. `now` is data, never read from a clock.
```

- **Shell.**
  1. Validate the message against the game's Zod `actions` schema.
  2. Rate-limit it.
  3. Call `reduce`.
  4. On success, bump `seq` and send each seat `view(state, seat)` with that `seq`.
  5. On rejection, send the rejection to the sender only, as a message key.
  6. Reconcile timers with `timers(state)`. When one fires, call `reduce(state, { type: 'timer', id })`.
- **Broadcast: per-player views, not events.** Hidden information (a word game's key card) makes a shared event stream unsafe. Views are small JSON, and resume just sends the newest view.
  - A generic JSON-patch diff of consecutive views is an optional optimization in the shell. No game code changes.
- **Clock:** wall-clock timers in the shell only; tests use a fake clock.
- **Transport:** the control WebSocket, JSON. No prediction on the client: a 40 ms round trip is invisible in a turn-based game. The UI shows a pending state until the next view arrives.

**Realtime tick kit (`sync-realtime`, ADR-0005).** The game supplies:

```ts
type RealtimeSync<S, I> = {
  kind: 'realtime';
  tickHz: number;                                // part of simVersion
  init(setup: GameSetup): S;
  step(state: S, inputs: ReadonlyMap<SeatId, I>, tick: Tick): { state: S; signals: Signal[] };
  inputCodec: BinaryCodec<I>;                    // input actions → bits; bounded and fuzzed
  snapshotCodec: DeltaCodec<S>;                  // exact binary state, delta against a base
  isSafePoint(state: S): boolean;                // e.g. level complete
};
```

- The kit owns everything in ADR-0005:
  - the non-busy-wait fixed-step loop;
  - clock sync, scheduled inputs at *t + D*, and repeating a missing input for 100 ms;
  - snapshots with relayed scheduled inputs;
  - the client loop: whole-world re-simulation, the adaptive smoothing buffer and drawing interpolation;
  - transport selection (DataChannel first, WebSocket fallback, switchable at runtime);
  - every tunable as config sent to clients.
- A missing seat idles its body; the kit, not the room, decides that.
- The kit works over WebSocket alone too (degraded under loss, ADR-0005). On the realtime host that is the per-client fallback when a DataChannel cannot open. The platformer does not run on the standard pool: the owner chose UDP from the start, since task-14 already proved it on a Google Cloud VM.

**What is identical across kits:** the room lifecycle, seats, codes, the control protocol, reconnect, versions, snapshots and migration, rate limits, and the definition shape. A third kit (for example a turn-based game with clocks, or a slower "simulation at 10 Hz" game) is a new package against the same contract.

### 4. The game contract (sketch)

```ts
type GameDefinition<S, M, Set> = {
  id: string;                                    // 'skyline' (working name), 'clue-grid' (working name)
  versions: { simVersion: number; gameProtocol: number; snapshot: number };
  players: { min: number; max: number; joinInProgress: 'seat' | 'spectate' | 'never'; seatHoldMs: number };
  settings: { schema: ZodType<Set>; defaults: Set };   // labels are i18n message ids
  messages: ZodType<M>;                          // event kit: action schema; realtime kit: control-only messages
  sync: EventSync<S, M, unknown> | RealtimeSync<S, unknown>;
  snapshot: { encode(s: S): Uint8Array; decode(b: Uint8Array): S; migrate(from: number, b: Uint8Array): Uint8Array };
  hosting: { pool: 'standard' | 'realtime' };    // where InGame runs; the lobby is always on 'standard'
  i18n: { namespace: string; catalogs: Record<Locale, () => Promise<Catalog>> };
  client: () => Promise<GameClientModule>;       // lazy-loaded renderer and HUD
  catalog: { titleKey: MessageId; descriptionKey: MessageId; tags: readonly ('realtime' | 'party' | 'co-op')[] };
};
```

- **Sync model:** `sync.kind`. The server picks the kit's shell driver from it.
- **Player limits:** `players.min` and `players.max` are enforced by `room-core` at join and start. There is no platform-wide cap: about 8 is a sizing guideline (VISION).
- **Settings:** a Zod schema and defaults. The lobby renders the form from the schema plus i18n keys, and the server validates on `setSettings`.
- **Messages:** a Zod schema per game, at the shell edge. Realtime inputs use the bounded binary codec instead.
- **Safe points:** `sync.isSafePoint`, plus Intermission.
- **Hosting:** which pool runs the game. Lobbies always run on the standard pool.
- Every function in `sync` and `snapshot` is pure and is tested with fast-check and Stryker. The definition object itself is shell glue and holds no logic.

### 5. Infrastructure: default and opt-in

**Default for every game: the standard pool.**

- `apps/room-server` on **Cloud Run**, WebSocket only, in `europe-central2`.
  - It serves the HTTP API (create, resolve code, health) and the control channel.
  - It hosts every lobby and every event-driven game.
- All players of a room must reach the process that holds it. Session affinity is only best effort ([affinity]), so the expected setup is one instance per revision (`max-instances = 1`), reachable by revision tag, with the room record storing which revision holds each code. That is task-3's hypothesis to prove.
- The static SPA goes on Firebase Hosting or Cloud Storage (task-3).
- Room records go on Firestore's free tier (task-3).

**Opt-in per game: the realtime pool.**

- The **same image** of `apps/room-server` runs on a **Compute Engine VM** with `transport-webrtc` enabled and UDP ports open.
- It is started on demand **when a realtime game starts** (the host presses start), not when the room or the lobby is created. It stops after an idle period with no games.
- Only games with `hosting.pool: 'realtime'` cause it to start.
- Players wait in the Starting state while it boots. Boot time is not measured yet (task-3); it decides whether that wait needs more than a progress message.

**Cost by host pool** (Tier 2 upper bound, prices **unverified**; see Facts):

| Item | Standard pool (Cloud Run) | Realtime pool (VM on demand) |
|---|---|---|
| Idle | $0: scales to zero | ≈ $0.40/month for a 10 GB disk while the VM is stopped (research 001) |
| Compute while rooms are open | instance-based while any socket is open: 1 vCPU and 512 MiB ≈ $0.082 per **instance**-hour. Rooms share the instance. 20 instance-hours ≈ **$1.6**, or $0 if the instance-based free tier applies | e2-micro ≈ $0.01/h plus an external IP at $0.005/h. 20 room-hours ≈ **$0.30**, plus disk ≈ $0.70 in total |
| Egress | event-driven: a few KB a minute per room, ≈ $0 | 128/64 Hz binary delta ≈ **$0.79**; 256/256 full snapshots ≈ **$4** at 20 room-hours (ADR-0005) |
| Other | Firestore room records: free tier | — |
| **Total at 20 room-hours/month** | **≈ $0–1.7** | **≈ $1.5–4.7** |

- Both pools together stay within the ≈ $0–10 infrastructure target at the owner's expected usage.
- The realtime pool costs nothing until a realtime game is played.
- A Cloud Run instance with open sockets may stay billed for an idle period after the last request. Its length is **unverified**; task-3 measures it.

### 6. Walkthrough: the co-op platformer (working name `skyline`)

The definition says `sync.kind: 'realtime'`, `tickHz: 256`, `players: { min: 2, max: 8 }`, `hosting: { pool: 'realtime' }`, `seatHoldMs: 60000`.

1. **Catalog.** The player opens the game's page. The SPA shows the catalog entry (i18n keys). Nothing is started yet.
2. **Create.** `POST /api/rooms { gameId, settings }` goes to the standard pool (Cloud Run). It validates the settings with the game's schema, and `room-core` puts the room in **Lobby** there. It issues the code `K7M-Q4X`, binds the creator's browser identity to the first seat, and the room record stores the code, members and `location: standard pool, revision URL, build`. The response is `{ code, hostUrl }`.
3. **Connect.** The client opens the control WebSocket and exchanges `hello` → `welcome` (protocol, `gameProtocol`, `simVersion`, config). Friends open `/uk/join/K7M-Q4X`; the API resolves the code through the room record, and they connect and take seats with their own browser identities.
4. **Start.** The host presses start once everyone is ready.
   - The room enters **Starting**, and everyone sees "preparing the game server…".
   - The shell starts the realtime VM (if it is not already running for another room) and waits for its health check.
   - The room hands its snapshot (seats, identity hashes, settings) to the VM's room server, the room record now points at the VM, and clients get `migrate` and reconnect there.
   - If the VM does not come up within the timeout, the room goes back to Lobby with an error, and the host can try again.
5. **Play.** On the VM the room enters **InGame**, and the realtime kit:
   - calls `init` with level 1;
   - starts the 256 Hz loop;
   - negotiates a WebRTC DataChannel over the control channel for each client, falling back to the WebSocket for any client whose DataChannel fails to open;
   - starts clock sync, and clients schedule inputs at *t + D*.
6. **Drop.** One player's Wi-Fi blips. The kit repeats their input for 100 ms, then idles the body, which others can still stand on. Their client reconnects with its browser identity, gets a keyframe and resumes as the same player.
7. **Release mid-game.** The pipeline ships build N+1 and marks the old VM process as draining. New rooms go to N+1. When the level is completed, `isSafePoint` is true and the room enters **Intermission**. It encodes its snapshot and hands it to the N+1 process, the room record is updated, and clients get `migrate`. They reconnect behind "loading next level" and play level 2 on N+1.
   - If N+1 has the same `simVersion`, the move could happen mid-level instead, with an emergency-drain deadline.
8. **End.** After the last level the room is **Ended**: results, rematch or leave. A rematch stays on the VM: a room moves to the realtime pool once, at its first start, and stays there until it closes. When the last seat leaves, the room closes after its empty timeout and the code is unregistered. With no rooms left for the idle period, the VM stops.
9. **Cost** of a 2-hour evening with 8 players: VM ≈ $0.03, egress ≈ $0.08–0.40 depending on snapshot rate.

### 7. Walkthrough: a Codenames-like word game (working name `clue-grid`, original content)

Two teams. A clue-giver on each team sees a secret key over a 5×5 word grid, gives a one-word clue and a number, and teammates pick cards.

The definition says `sync.kind: 'event'`, `players: { min: 4, max: 12 }`, `hosting: { pool: 'standard' }`, `seatHoldMs: 60000`, `joinInProgress: 'seat'`, and settings `{ wordPack, turnTimerSec | null }`.

1. **Create.** `POST /api/rooms` goes to Cloud Run. There is no VM. `room-core` puts the room in **Lobby**, issues a code and writes the room record.
2. **Lobby and start.** Seats, ready-check and settings are rendered by the platform. On start, `init` seeds the grid and key from the room's seeded RNG and enters the game's own `teamSetup` phase. Teams and clue-givers are chosen there, because they are game rules, not platform concepts.
3. **Turn.**
   - The clue-giver sends `{ type: 'giveClue', word, count }`. The shell validates it against the Zod schema and rate-limits it.
   - `reduce` checks that it is this seat's role and turn, and that the clue is one word not on the grid. It returns the new state.
   - The shell sends each seat its `view`. Clue-givers see the key; guessers see only revealed cards. `seq` is bumped.
   - Guessers send `{ type: 'guess', card }`. Each guess is one reduce and one view broadcast.
   - With a turn timer set, `timers(state)` returns its deadline. The shell schedules it, and on expiry `reduce` receives `{ type: 'timer', id: 'turn' }`.
4. **Drop.** A phone sleeps for 30 seconds: the seat is held, and the client resumes with its browser identity and gets its current view, on the same team and in the same role. Had it slept for 3 minutes, the player would have become a spectator after 60 s, and on return would get the seat back automatically if nobody took it; the team and role are kept in the game state under their `playerId`. Either way they are never thrown out of the room. Cloud Run's 60-minute connection cut is handled the same way, invisibly.
5. **Release mid-game.** The old revision is draining. Every completed turn is a safe point, so at the next turn end the room hands off its snapshot (a few hundred bytes of JSON-equivalent binary) to the new revision. Clients reconnect, and the game continues on the same turn.
6. **End.** A team finds all their words or reveals the trap card: `gameOver` signal, then **Ended**, then rematch with the same seats or close.
7. **Cost.** The instance is billed while sockets are open, and is shared with every other room on it. An evening of 3 hours ≈ $0.25 at the Tier 2 upper bound, or $0 within the free tier. Egress ≈ 0.

## Owner's first review (2026-12-05)

1. **Option B accepted** as the shape: one room runtime, two kits, two host pools from one image.
2. **The platformer runs on UDP from the start.** UDP was already proven on a Google Cloud VM in task-14, so the platformer is not run on the standard pool over WebSocket. The realtime pool is part of the walking skeleton (task-12). WebSocket stays only as the per-client fallback on the VM (ADR-0005).
3. **Start the VM when the game starts**, not when the game's page opens or the room is created. The lobby lives on Cloud Run, and the room hands off to the VM at start (the Starting state in section 2).
4. **No crash checkpoints now.** Losing a room on a process crash is acceptable.
5. **Identity is bound to the browser.** The owner asked what happens when the seat hold runs out: in revision 1 the seat was freed and a per-tab seat token was lost, so a returning player could come back as someone else. Revision 2 replaces the per-tab seat token with a browser identity (`playerId` + `identityToken` in `localStorage`). A returning player is always the same player for as long as the room exists; the hold only reserves their place against newcomers in a full room (section 2, "Identity" and "Reconnect").

## Owner's second review (2026-12-05)

- **Identity lifetime: 30 days, together with the nickname.** Renaming must keep the identity: the nickname is stored beside the token, not inside it (section 2, "Identity").

- **Seat hold: short, and an absent player becomes a spectator instead of being thrown out.** Default 60 s; the returning spectator gets their seat back if it is still free (section 2, "Reconnect").

## Owner's third review (2026-12-05)

- **Room records are added.** The owner asked whether "saving" concerned releases. It does not: releases hand off at safe points without storage. The owner still chose a stored room record (code, game, members, status, last activity, latest safe-point snapshot) with closing on inactivity, which also gives crash recovery from the last safe point. This replaces "no crash checkpoints" from the first review (section 2, "Persistence").
- With that, every open question is answered, and ADR-0017 is accepted.

## Sources

All accessed 2026-12-05. Pages on `cloud.google.com/run/docs` redirect to `docs.cloud.google.com`.

- [websockets]: Cloud Run, using WebSockets: https://cloud.google.com/run/docs/triggering/websockets
- [timeout]: Cloud Run, request timeout: https://cloud.google.com/run/docs/configuring/request-timeout
- [affinity]: Cloud Run, session affinity: https://cloud.google.com/run/docs/configuring/session-affinity
- [contract]: Cloud Run, container runtime contract: https://cloud.google.com/run/docs/container-contract
- [free]: Google Cloud free tier: https://cloud.google.com/free/docs/free-cloud-features
- [run-pricing]: Cloud Run pricing: https://cloud.google.com/run/pricing. The tables are JavaScript-rendered; figures were taken from cached copies and are **unverified**.
- [fs-pricing]: Understand Cloud Firestore billing, realtime listeners: https://firebase.google.com/docs/firestore/pricing
- Colyseus 0.18 facts: research 002, section 6.
- Compute Engine, IP, disk and egress prices: research 001, "Hosting implications" and "Bandwidth and cost".
