# 013: Platform room runtime and per-game sync models

- Task: task-13
- Date: 2026-12-05
- Outcome: [ADR-0017](../adr/0017-platform-room-runtime.md) **Proposed**, awaiting the owner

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
| Room lifecycle: lobby, start, rounds, end, close | yes | — |
| Join by code or link, seats, host, ready-check, settings | yes | — |
| Identity (anonymous now, accounts later) and seat tokens | yes | — |
| Control channel over WebSocket, JSON, schema-validated | yes | — |
| Reconnect with a seat token | yes (resume the seat) | keyframe, idle body, smoothing (ADR-0005) |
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
- **Risks.** Two host pools to deploy and drain (task-3). The room directory has to span both pools and several versions, so it needs a small shared store.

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
            create
              │
              ▼
  ┌──────► Lobby ──start (host, enough ready seats)──► InGame ──round ends──► Intermission
  │          ▲                                          │   ▲                     │
  │          │                                          │   └─────next round──────┘
  │          └─────────────rematch──── Ended ◄──game over┘
  │                                      │
  └──── migrated in                      ▼
                                       Closed   (also from any state: empty timeout, idle timeout, host closes)
```

- **Lobby.** Seats, nicknames, ready-check, game settings, host controls (kick, start, transfer host). The platform renders it the same for every game.
- **InGame.** The kit owns the game state. The room only routes messages and watches for the kit's `roundEnded`, `gameOver` and `safePoint` signals.
- **Intermission.** Between rounds or levels. Always a safe point.
- **Ended.** Results, then rematch (back to Lobby with the same seats) or leave.
- **Closed.** The room is released and its code unregistered.
- **Draining.** An overlay flag, not a state. It is set when the process's build is being replaced. A draining room accepts no new joiners from the directory, finishes or migrates at the next safe point, and existing seats keep playing.

Events: `join`, `leave`, `disconnect`, `resume`, `kick`, `setReady`, `setSettings`, `transferHost`, `start`, `gameSignal`, `timer`, `drain`, `migrateOut`, `migrateIn`. Each has property-based tests, for example "a room never has more seated players than the game's maximum" and "exactly one host while any seat is connected".

**Join by code.**

- Codes are 6 characters from a 31-character alphabet with no look-alikes (`0/O`, `1/I/L` removed), for example `K7M-Q4X`. That is 31⁶ ≈ 887 million codes, about 29.7 bits.
- With join attempts rate-limited per IP and per session (`security-privacy.md`), guessing is impractical for a handful of live rooms.
- A code lives as long as its room, plus a short grace period, and is not reissued within 24 hours.
- The invite link is `/<locale>/join/<code>`. The locale prefix only picks the first language; the player can still switch.
- A **room directory** port maps `code → { pool, hostUrl, build, gameId, state }`.
  - Every create registers an entry, every close removes it, and joins resolve through it.
  - It must work across both pools and across the old and new build during a drain, so it needs a store outside the processes. The expected adapter is Firestore: a handful of writes per room, well inside the free tier. Task-3 confirms it.
  - The in-memory adapter serves tests and a single process.

**Identity.**

- `Principal = { kind: 'anonymous', nickname } | { kind: 'account', accountId, nickname }`, behind an `IdentityProvider` port. Only the anonymous provider exists now; it stores the nickname in the browser.
- On join, the room issues a **seat token**: 128 random bits, scoped to one room and one seat, expiring when the room closes.
  - It is the only thing that grants reconnect. It never appears in a URL or a log.
  - It is kept in `sessionStorage`, so two tabs are two players, as the e2e tests need.
  - The room process issues and checks it, so no signing secret is needed.
  - Migration carries a hash of it to the new process.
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
- It sends `resume { code, seatToken, lastSeq }`.
- The room holds the seat for a **seat grace** period set by the game: for example 5 minutes for a word game, 2 minutes for the platformer.
- After the grace period the seat is freed, and the game decides what an empty seat means.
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
  4. It updates the directory and sends `migrate { hostUrl }`.
  5. Clients reconnect with their seat tokens behind a "loading next round" screen.
- If the new build has the same `simVersion`, a realtime room may move mid-level (ADR-0005, item 7).
- How the hand-off travels (a direct authenticated call or a short-lived object in storage) is task-3's choice; the port hides it.
- **Snapshot evolution.** A game provides a pure `migrateSnapshot(fromVersion, bytes)` chain. Version N must read N+1's snapshot so a rollback works. Contract tests load N-1 and N+1 snapshots (`engineering.md`, contract level).

**Persistence.**

- Room state lives in its process. Nothing is written per action.
- The only stored data:
  - directory entries, with a TTL;
  - snapshots in transit during a hand-off, with a TTL of minutes;
  - later, accounts and stats behind their own ports.
- A process crash loses its rooms. That is acceptable for casual games.
- If it ever is not, a later opt-in `checkpoint: 'safe-points'` can store the same snapshot at each safe point. For an event-driven game that is a few writes a minute, which is free. It is listed as a follow-up idea, not built now.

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
- Run on the standard pool, the same kit works over WebSocket alone. It is degraded under loss, as ADR-0005 describes, but it works. That keeps the platformer playable before the realtime pool exists.

**What is identical across kits:** the room lifecycle, seats, codes, the control protocol, reconnect, versions, snapshots and migration, rate limits, and the definition shape. A third kit (for example a turn-based game with clocks, or a slower "simulation at 10 Hz" game) is a new package against the same contract.

### 4. The game contract (sketch)

```ts
type GameDefinition<S, M, Set> = {
  id: string;                                    // 'skyline' (working name), 'clue-grid' (working name)
  versions: { simVersion: number; gameProtocol: number; snapshot: number };
  players: { min: number; max: number; joinInProgress: 'seat' | 'spectate' | 'never'; seatGraceMs: number };
  settings: { schema: ZodType<Set>; defaults: Set };   // labels are i18n message ids
  messages: ZodType<M>;                          // event kit: action schema; realtime kit: control-only messages
  sync: EventSync<S, M, unknown> | RealtimeSync<S, unknown>;
  snapshot: { encode(s: S): Uint8Array; decode(b: Uint8Array): S; migrate(from: number, b: Uint8Array): Uint8Array };
  hosting: { pool: 'standard' } | { pool: 'realtime'; fallback?: 'standard' };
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
- **Hosting:** which pool, with an optional fallback.
- Every function in `sync` and `snapshot` is pure and is tested with fast-check and Stryker. The definition object itself is shell glue and holds no logic.

### 5. Infrastructure: default and opt-in

**Default for every game: the standard pool.**

- `apps/room-server` on **Cloud Run**, WebSocket only, in `europe-central2`.
  - It serves the HTTP API (create, resolve code, health) and the control channel.
  - It hosts event-driven rooms, and realtime rooms in fallback mode.
- All players of a room must reach the process that holds it. Session affinity is only best effort ([affinity]), so the expected setup is one instance per revision (`max-instances = 1`), reachable by revision tag, with the directory recording which revision holds each code. That is task-3's hypothesis to prove.
- The static SPA goes on Firebase Hosting or Cloud Storage (task-3).
- The room directory goes on Firestore's free tier (task-3).

**Opt-in per game: the realtime pool.**

- The **same image** of `apps/room-server` runs on a **Compute Engine VM** with `transport-webrtc` enabled and UDP ports open.
- It is started on demand when a realtime room is requested, and stopped after an idle period.
- Only games with `hosting.pool: 'realtime'` cause it to start.
- To hide the boot, the platform can pre-start the VM when a player opens a realtime game's page. Boot time is not measured yet (task-3).

**Cost by host pool** (Tier 2 upper bound, prices **unverified**; see Facts):

| Item | Standard pool (Cloud Run) | Realtime pool (VM on demand) |
|---|---|---|
| Idle | $0: scales to zero | ≈ $0.40/month for a 10 GB disk while the VM is stopped (research 001) |
| Compute while rooms are open | instance-based while any socket is open: 1 vCPU and 512 MiB ≈ $0.082 per **instance**-hour. Rooms share the instance. 20 instance-hours ≈ **$1.6**, or $0 if the instance-based free tier applies | e2-micro ≈ $0.01/h plus an external IP at $0.005/h. 20 room-hours ≈ **$0.30**, plus disk ≈ $0.70 in total |
| Egress | event-driven: a few KB a minute per room, ≈ $0 | 128/64 Hz binary delta ≈ **$0.79**; 256/256 full snapshots ≈ **$4** at 20 room-hours (ADR-0005) |
| Other | Firestore directory: free tier | — |
| **Total at 20 room-hours/month** | **≈ $0–1.7** | **≈ $1.5–4.7** |

- Both pools together stay within the ≈ $0–10 infrastructure target at the owner's expected usage.
- The realtime pool costs nothing until a realtime game is played.
- A Cloud Run instance with open sockets may stay billed for an idle period after the last request. Its length is **unverified**; task-3 measures it.

### 6. Walkthrough: the co-op platformer (working name `skyline`)

The definition says `sync.kind: 'realtime'`, `tickHz: 256`, `players: { min: 2, max: 8 }`, `hosting: { pool: 'realtime', fallback: 'standard' }`, `seatGraceMs: 120000`.

1. **Catalog.** The player opens the game's page. The SPA shows the catalog entry (i18n keys) and asks the API to pre-start the realtime VM.
2. **Create.** `POST /api/rooms { gameId, settings }` goes to the standard pool, which:
   - validates the settings with the game's schema;
   - sees the realtime pool and waits for the VM to report healthy, or uses the fallback pool if it fails to start in time;
   - asks the VM's room server to create the room.

   `room-core` puts the room in **Lobby**, issues the code `K7M-Q4X` and a seat token, and the directory records `code → realtime pool, VM URL, build`. The response is `{ code, hostUrl, seatToken }`.
3. **Connect.** The client opens the control WebSocket to the VM and exchanges `hello` → `welcome` (protocol, `gameProtocol`, `simVersion`, config). Friends open `/uk/join/K7M-Q4X`; the API resolves the code through the directory, and they connect and take seats.
4. **Start.** The host presses start once everyone is ready. The room enters **InGame**, and the realtime kit:
   - calls `init` with level 1;
   - starts the 256 Hz loop;
   - negotiates a WebRTC DataChannel over the control channel for each client, falling back to the WebSocket for any client whose DataChannel fails to open;
   - starts clock sync, and clients schedule inputs at *t + D*.
5. **Drop.** One player's Wi-Fi blips. The kit repeats their input for 100 ms, then idles the body, which others can still stand on. Their client reconnects with the seat token, gets a keyframe and resumes.
6. **Release mid-game.** The pipeline ships build N+1 and marks the old VM process as draining. New rooms go to N+1. When the level is completed, `isSafePoint` is true and the room enters **Intermission**. It encodes its snapshot and hands it to the N+1 process, the directory is updated, and clients get `migrate`. They reconnect behind "loading next level" and play level 2 on N+1.
   - If N+1 has the same `simVersion`, the move could happen mid-level instead, with an emergency-drain deadline.
7. **End.** After the last level the room is **Ended**: results, rematch or leave. When the last seat leaves, the room closes after its empty timeout and the code is unregistered. With no rooms left for the idle period, the VM stops.
8. **Cost** of a 2-hour evening with 8 players: VM ≈ $0.03, egress ≈ $0.08–0.40 depending on snapshot rate.

### 7. Walkthrough: a Codenames-like word game (working name `clue-grid`, original content)

Two teams. A clue-giver on each team sees a secret key over a 5×5 word grid, gives a one-word clue and a number, and teammates pick cards.

The definition says `sync.kind: 'event'`, `players: { min: 4, max: 12 }`, `hosting: { pool: 'standard' }`, `seatGraceMs: 300000`, `joinInProgress: 'seat'`, and settings `{ wordPack, turnTimerSec | null }`.

1. **Create.** `POST /api/rooms` goes to Cloud Run. There is no VM. `room-core` puts the room in **Lobby**, issues a code and registers it in the directory.
2. **Lobby and start.** Seats, ready-check and settings are rendered by the platform. On start, `init` seeds the grid and key from the room's seeded RNG and enters the game's own `teamSetup` phase. Teams and clue-givers are chosen there, because they are game rules, not platform concepts.
3. **Turn.**
   - The clue-giver sends `{ type: 'giveClue', word, count }`. The shell validates it against the Zod schema and rate-limits it.
   - `reduce` checks that it is this seat's role and turn, and that the clue is one word not on the grid. It returns the new state.
   - The shell sends each seat its `view`. Clue-givers see the key; guessers see only revealed cards. `seq` is bumped.
   - Guessers send `{ type: 'guess', card }`. Each guess is one reduce and one view broadcast.
   - With a turn timer set, `timers(state)` returns its deadline. The shell schedules it, and on expiry `reduce` receives `{ type: 'timer', id: 'turn' }`.
4. **Drop.** A phone sleeps for 3 minutes. The seat is held for its 5-minute grace, and the client resumes and gets its current view. Cloud Run's 60-minute connection cut is handled the same way, invisibly.
5. **Release mid-game.** The old revision is draining. Every completed turn is a safe point, so at the next turn end the room hands off its snapshot (a few hundred bytes of JSON-equivalent binary) to the new revision. Clients reconnect, and the game continues on the same turn.
6. **End.** A team finds all their words or reveals the trap card: `gameOver` signal, then **Ended**, then rematch with the same seats or close.
7. **Cost.** The instance is billed while sockets are open, and is shared with every other room on it. An evening of 3 hours ≈ $0.25 at the Tier 2 upper bound, or $0 within the free tier. Egress ≈ 0.

## Open questions for the owner

1. **Option B as the shape?** One room runtime, two kits, two host pools from one image.
2. **The platformer before the VM pool exists.** Run it on the standard pool over WebSocket only (degraded under loss; ADR-0005 accepts that as the fallback) until task-3 builds the realtime pool? Or block the walking skeleton on the VM?
3. **Where a realtime room's lobby lives.** Recommended: on its realtime host from creation, with the VM pre-started when the game's page opens. The alternative is a lobby on Cloud Run with a hand-off to the VM at start. That hides the boot entirely, but adds a migration to every game start.
4. **Crash checkpoints.** Is losing a room on a process crash acceptable for now (recommended), or should safe-point checkpoints be built from the start?
5. **Seat grace defaults.** About 5 minutes for word games and 2 minutes for the platformer?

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
