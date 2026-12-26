# ADR-0005: Netcode model — authoritative server, input delay, shared present

- **Status:** Accepted (2026-12-05, revision 4, after four rounds of owner feedback and a live play test). Amended by the owner (2026-12-26, [PR #297](https://github.com/AndriiZakopets/pet-game/pull/297), [#69](https://github.com/AndriiZakopets/pet-game/issues/69)): a client with a mismatched `simVersion` refuses the snapshot stream instead of drawing server state, and says which side is behind.
- **Date:** 2026-12-05
- **Research:** [docs/research/001-netcode-architecture.md](../research/001-netcode-architecture.md); prototype in [prototypes/netcode/](https://github.com/AndriiZakopets/pet-game/tree/909decce2e573a107ca5e6e04025c5ff0032569c/prototypes/netcode/) (deleted by [#28](https://github.com/AndriiZakopets/pet-game/issues/28); the link points at the last commit that had it)

## Context

The first game is a co-op platformer. Up to about 8 friends stand on each other, carry and lift each other, and push objects together.

The standards require:

- an authoritative server, with clients sending inputs only;
- a deterministic fixed-step simulation;
- rooms that survive releases.

The infrastructure budget is about $0–10/month. Usage is occasional (owner). Hosting is Google Cloud in Warsaw (ADR-0016, VISION). The round trip from the owner's PC in Ukraine to a Warsaw VM measured about 39 ms (task-14, 2026-12-05), with 50–150 ms as stress cases.

Owner feedback so far:

- **Revision 1** predicted and drew the whole world. Other players looked strange, overshooting and sliding back, and everything felt laggy. The owner asked for 60 Hz updates and a UDP-based transport.
- **Revision 2** drew others interpolated, with bodies in contact glued (hybrid). The owner asked:
  - why not simply show what is on the server and accept the lag that follows;
  - to try 64–256 Hz tick rates;
  - why desktop games feel instant;
  - whether a Kyiv server would be noticeably better than Warsaw.
- The owner also reported that friends found movement lag **unnoticeable** when playing Pico Park, a co-op platformer, over Steam Remote Play. Remote Play is a pure "server state only" model: video from the host, inputs to the host.

## Options considered

1. **Prediction of your own player only, others interpolated** (Gambetta / Valve).
   - Simple.
   - Breaks contacts: riders float 26–39 px behind their carriers on other screens.
2. **Whole-world prediction, drawn as predicted** (Rocket League-style; revision 1).
   - Contacts are right.
   - Other players are drawn up to 24–30 px from anywhere they ever were. The owner rejected this.
3. **Whole-world prediction, hybrid rendering** (revision 2).
   - Own input is instant, contacts look right, and others are never guessed.
   - Others appear about RTT/2 + 50 ms in the past.
   - Needs contact gluing, ride locks and source blending on the client.
4. **Server state only** (the owner's idea; how Steam Remote Play works).
   - Draw the newest server state as it arrives.
   - One consistent world, nothing guessed. Own lag is the round trip plus about three ticks.
   - Hitches on 28–43% of ticks under ±5–20 ms jitter, and freezes on TCP loss.
5. **Input delay, shared present** (A4; the frame-delay idea from rollback, on an authoritative server).
   - Own inputs are scheduled D ticks ahead. The server relays everyone's scheduled inputs with each snapshot. Every client simulates the whole world at the present tick.
   - At D ≈ RTT + 1 tick: the same own lag as option 4, the same consistent world (zero corrections, zero phantoms, exact contacts), and **no hitches** (0% under the same jitter).
   - Beyond a 100 ms cap, the rest is predicted, which bounds lag on bad connections.
6. **Deterministic lockstep.**
   - Same consistency as option 5, but one laggy player stalls the room.
7. **Rollback over an input relay.**
   - Same "guessed players" look as option 2.
   - Requires bit-exact determinism.
   - No maintained JS library.
8. **Host / peer-to-peer over WebRTC.**
   - Violates server authority.
   - Gives the host an advantage, and the room dies with the host.

**Tick rates** (with option 4 or 5, own input → picture at a 30 ms round trip, before the screen's refresh):

| Tick rate | Own input → picture | Room egress per hour |
|---|---|---|
| 60 Hz | 83 ms | 349 MB |
| 128 Hz, 128 Hz snapshots | 55 ms | 757 MB |
| 128 Hz, 64 Hz snapshots | 55 ms | 380 MB |
| 256 Hz | 47–51 ms | 446–1708 MB |

At the measured 39 ms round trip to Warsaw: 128/64 ≈ 70 ms, 256/128 ≈ 59 ms, **256/256 ≈ 55 ms** (report → "Tuning for the best feel").

**Transports:**

- **WebSocket (TCP).** Works everywhere. A lost packet freezes the stream for about 120 ms (head-of-line blocking).
- **WebRTC DataChannel or WebTransport datagrams (UDP).** No faster on a clean network, but loss costs at most 33–50 ms. With option 5 over UDP, 5% loss still gives own corrections of at most 3 px. UDP needs UDP-capable hosting and more moving parts.

## Decision

**Option 5, with option 3 as the fallback if play tests find the input lag too heavy.**

1. **Server-authoritative.** One authoritative simulation per room, in one server process. Clients send only scheduled, validated input commands.
2. **Shared deterministic simulation.** A pure `step(state, inputs) → state` at a **256 Hz fixed tick** (chosen after the live test; 128 Hz was the revision-3 proposal).
   - Integer or fixed-point math, and no implementation-approximated `Math` in the rules.
   - Physics constants are defined per second. The tick rate is part of `simVersion`, and levels are tuned at that rate.
   - It runs on the server, the client, in tests and in replays.
3. **Inputs.**
   - Each input is scheduled for tick *t + D*. The inputs of one display frame are sent at once in one message.
   - D is adaptive per client: **auto ≈ RTT + 1 tick**, never below the trip to the server, **capped at 100 ms**. A player may choose a lower D in settings.
   - The server applies each input at its scheduled tick. It never accepts an input for a tick it has already simulated.
   - A missing input repeats the last one for at most 100 ms, then the player idles.
   - Clock sync aligns every client to the server's tick timeline.
4. **Snapshots.**
   - **Every tick (256 Hz)** by default, binary, exact state. The rate is a config value: every second tick (128 Hz) halves egress for about 4 ms more own lag, if the budget needs it.
   - Carry per-player acks, each player's last applied input, and **every already-received scheduled input**.
   - Delta-encoded: against the previous snapshot on reliable transports, against the last acknowledged snapshot on unreliable ones. *(As built, 2026-12-26, [#69](https://github.com/AndriiZakopets/pet-game/issues/69), decided by agent, owner to confirm, [#300](https://github.com/AndriiZakopets/pet-game/issues/300): always against the last acknowledged snapshot, on both transports, taken only from the server's own history of the last 64 snapshots sent to that connection; otherwise a keyframe. One rule for both is simpler, and a WebSocket client's acknowledgement trails by only a round trip. Deltas come only from a game with a delta codec.)*
   - A full keyframe on (re)connect.
   - No JSON on the game channel.
5. **Client.**
   - Every tick, re-simulates the **whole world** from the last snapshot to the present tick with every known scheduled input. An unknown input repeats that player's last one.
   - Draws that present state, with correction smoothing. There is no interpolation buffer and no contact gluing.
   - **Adaptive smoothing buffer:** draws up to 50 ms behind the present only while other players' inputs arrive late *and* were guessed wrong. It grows and shrinks by changing playback speed, never by jumping. Measured: 2–10 ms, 0% uneven ticks at 30 ms jitter with 2% loss.
   - **Interpolates between ticks** when drawing, so display refresh and tick rate never beat.
   - Freezes and shows "reconnecting" after 250 ms without snapshots.
   - A client with a mismatched `simVersion` refuses the room's snapshot stream and never decodes it: a game's delta codec reads its own tuning, so a state decoded under other rules would be wrong without an error. It says which side is behind. When its game is older than the room's, the page asks for a reload, which loads the newer game. When it is newer (a new tab meeting a room that finishes its game on the previous build), a reload cannot help, so the page says the room is finishing its game on the previous version and offers to leave and create a new room. Known gaps, for [#299](https://github.com/AndriiZakopets/pet-game/issues/299) (loading the game client that matches the room): a game never ends today, so such a room stays on the previous build while anyone is in it; and during a rollback a reload can bring back the older page. *(Amended by the owner, 2026-12-26, [PR #297](https://github.com/AndriiZakopets/pet-game/pull/297): was "draws server state only, until it reloads".)*
6. **Transport.**
   - The protocol is transport-agnostic (a port with adapters).
   - **UDP first: WebRTC DataChannel (unordered, no retransmits) via `node-datachannel`, with WebSocket as the fallback** when a DataChannel cannot open, switchable at runtime. In the live test the owner felt a clear difference in favour of UDP.
   - Cloud Run has no UDP ingress, so the adapter requires game rooms on a Compute Engine VM. Started on demand, that costs about $0.70/month at 20 room-hours; left on, about $11/month.
7. **Room snapshots.**
   - Versioned binary snapshots carrying `simVersion` serve reconnects and version migration.
   - Rooms move to a new version at safe points.
   - A mid-level move is allowed only between versions with the same `simVersion`.
8. **Configuration.** Every tunable (tick and snapshot rate, input delay and cap, smoothing buffer, correction smoothing, thresholds, ports) is a config value with an env override. The server sends the effective values to clients.
9. **Region.** Game rooms run in `europe-central2` (Warsaw), as VISION and ADR-0016 require. A server in Kyiv would save about 30 ms of own lag, but needs a host outside Google Cloud. It is not pursued unless play tests show that Warsaw feels slow.

## Consequences

**Easier**

- Every player sees the same world at the same moment. Stacking, carrying, lifting and co-op pushing are exact on every screen, with nothing guessed and nothing drawn in the past.
- Motion stays smooth under network jitter, unlike drawing raw server state.
- A simpler client than option 3: no interpolation buffer, no gluing, no ride locks, no blending.
- Determinism helps but is not critical: snapshots correct any drift.
- One snapshot mechanism serves reconnects and migration.
- Room egress at 256/256 with full snapshots is about 1.7 GB per room-hour for 8 players, ≈ $4/month at 20 room-hours. Delta encoding or 128 Hz snapshots bring it down if needed. A room needs a few percent of one core; game rooms must not busy-wait on shared-core VMs (task-14).

**Harder**

- Own lag of about 43 ms input delay plus up to one frame and the adaptive smoothing buffer (measured on the live server at a 39 ms round trip: key press → server confirmation ≈ 62 ms, → own frame ≈ 50–66 ms). The owner's play test found it acceptable.
- Above the 100 ms cap, the remainder is predicted. That gives small smoothed corrections: 6–12 px phantoms at 100–150 ms ping (measured at 60 Hz).
- Over WebSocket, a loss stall pushes inputs past their tick and gives 24–58 px corrections. The UDP adapter removes that.
- Client work:
  - whole-world re-simulation per tick (≈ 1.5% of a core at 256 Hz for 8 players);
  - clock sync;
  - per-frame input batching;
  - a binary delta codec with N/N-1 contract tests;
  - relaying scheduled inputs.
- The tick rate is baked into level tuning. Changing it later means a new `simVersion` and re-tuning levels.

**Follow-ups**

- **task-2:** the server framework must allow a 256 Hz fixed tick, whole-world re-simulation, scheduled inputs relayed in snapshots, a custom binary codec and swappable transports. Colyseus 0.18's `Predict` documents only option 1.
- **task-3:**
  - All players of a room must reach one process.
  - Compare Cloud Run (WebSocket only) with an on-demand Compute Engine VM for game rooms (UDP-capable).
  - Verify safe-point migration.
  - Real round trip from Ukraine to `europe-central2`: about 39 ms (task-14).
- **task-12:**
  - Real sockets, clock sync, the "reconnecting" state, and snapshot contract tests.
  - Delete or archive `prototypes/netcode/`.
- **task-14:** live server in Warsaw over WebSocket and WebRTC DataChannel; owner's play test from two computers.
- **task-15:** player-hosted rooms experiment ([#29](https://github.com/AndriiZakopets/pet-game/issues/29); not planned, owner 2026-12-07; reopen if needed).
- **task-2:** a faster server language (Rust) gives no measurable latency gain (a tick is microseconds; latency is network plus tick waiting); weigh it only for density, heavy physics or a shared WASM simulation.

**Revisit if**

- play tests show the input lag feels heavy (lower the cap, or switch to option 3);
- the round trip to Warsaw (39 ms measured) feels slow in play tests (revisit the region or player-hosted rooms, task-15);
- WebSocket loss stalls are noticeable in real play (bring the UDP adapter forward);
- egress grows beyond the budget (lower the snapshot rate or add interest management).

## Owner's verdict

- **Revision 1:** rejected the look of whole-world drawing; asked for 60 Hz and UDP (2026-12-05).
- **Revision 2:** asked for "server state only" instead of interpolation and for 64–256 Hz tick rates; reported that Remote Play lag in Pico Park felt unnoticeable; asked about Warsaw versus Kyiv (2026-12-05). These became revision 3.
- **Revision 3:** "a bit jerky" at 30 ms jitter; asked for client-only smoothing even at the cost of a few ticks, env-configurable settings, a real-server test over WebSocket and UDP, later player-hosted rooms, and whether Rust helps (2026-12-05). These became revision 4.
- **Revision 4:** first play on the live server: "works great, even with jitter" (2026-12-05). Asked to maximise the feel by tuning; the live VM now runs a 256 Hz tick with 256 Hz snapshots (about 15 ms less own lag than 128/64 on a clean line, about 4.5× the egress, ≈ $4/month at 20 room-hours; report → "Tuning for the best feel"). The final tick and snapshot rate awaited the owner's verdict after more play; item 2 then said 128/64 and was set to 256/256 on acceptance.
- **Accepted (2026-12-05):** "the netcode is clear": UDP with a switch to WebSocket, the server with physics and netcode on Node, infrastructure on Google Cloud. Latency now "feels much better", UDP is noticeably better than WebSocket, and stack physics feels right. Server language and runtime are formally decided in task-2; Rust/WebAssembly stays an option with explicit triggers (task-16).
- **Revision 4, second play:** lag felt worse and riders looked interpolated. The causes were VM CPU throttling from a busy-wait tick loop, and a client bug that grew the smoothing buffer; both are fixed (report → "Second live play"). Jump rules changed (no lifting, no jump with someone on top) and assists were added; these are game rules, not part of this decision.

## Revision log

- 2026-12-05, accepted (see Owner's verdict).
- 2026-12-26, amended by the owner ([PR #297](https://github.com/AndriiZakopets/pet-game/pull/297), [#69](https://github.com/AndriiZakopets/pet-game/issues/69)): Decision 5, a client with a mismatched `simVersion` refuses the snapshot stream and says which side is behind; the full solution is [#299](https://github.com/AndriiZakopets/pet-game/issues/299).
- 2026-12-26, as-built note ([#69](https://github.com/AndriiZakopets/pet-game/issues/69), decided by agent, owner to confirm, [#300](https://github.com/AndriiZakopets/pet-game/issues/300)): Decision 4, deltas always against the last acknowledged snapshot, from the server's own history.
