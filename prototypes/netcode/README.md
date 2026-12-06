# Netcode prototype (task-1, throwaway)

A throwaway prototype that tests the netcode model in [docs/research/001-netcode-architecture.md](../../docs/research/001-netcode-architecture.md). It is plain JavaScript with no build step and needs Node 20+. The simulated demo has no dependencies; the live server (task-14) uses `ws` and `node-datachannel`. ADR-0005 is accepted; the prototype stays until [#29](https://github.com/AndriiZakopets/pet-game/issues/29) (player-hosted rooms, which builds on it) is done or dropped, then [#28](https://github.com/AndriiZakopets/pet-game/issues/28) deletes or archives it. Nothing here is production code.

## Run it

```sh
cd prototypes/netcode
node serve.mjs          # open the URL it prints (default http://localhost:5180/web/)
node --test test/sim.test.mjs
node bench/bench.mjs    # prints the tables in bench/results.md
```

## What you see

There are three screens of one room, all running in a single browser tab:

- **Server (truth)** — the authoritative simulation.
- **Player 1 screen** — controlled with A / D / W.
- **Player 2 screen** — controlled with ← / → / ↑.

Up to six bots join as extra players.

The network between the clients and the server is simulated. For each player you can set the following, and change them live:

- **Ping** (round trip): 0/5/20/30/50/100/150/200/300 ms. The default is 30 ms, an estimate for Kyiv → Warsaw. 5 ms stands for a server in the same city.
- **Jitter**.
- **Packet loss**.
- **Transport**:
  - **WebSocket (TCP)** — reliable and in order. A lost packet is resent about one RTT later, and everything behind it waits.
  - **UDP-like (WebRTC DataChannel / WebTransport datagrams)** — a lost packet is gone. Each input message repeats the last 8 inputs, so a single loss costs nothing.

The room settings restart the room:

- **Tick rate**: 60/64/128/256 Hz. Physics is defined per second, so the game plays the same at every rate.
- **Snapshot rate**: every tick, or every 2nd, 3rd, 4th or 6th tick.
- **Interpolation delay**, the number of **bots**, and **correction smoothing**.

The dashed outlines show where the server really has everything at this moment.

In a real game each person sees only their own screen. Here you control both players in one tab, so the other player's screen always shows your own key presses arriving late. That delay is the ping, not a bug.

### Things to try

1. Press **Put P1 on P2**. Walk and jump with P2 (arrow keys), then switch each player's *Mode* between the six modes:
   - **input delay** (the default) — no interpolation at all. Your input is scheduled a few ticks into the future, the server forwards everyone's scheduled inputs early, and every screen simulates the same world at the same present moment.
     - *Input delay: auto* is about one ping, capped at 100 ms. At that delay nothing is ever guessed: no corrections, no phantoms, no gluing.
     - The price is that your own player reacts after that delay: 67–83 ms at a 50 ms ping.
     - Pick *min* or a fixed delay in ms to trade delay for small, smoothed corrections.
   - **server state only** — draw the newest server state as it arrives: no prediction, no interpolation, no added delay. This is how Steam Remote Play works. The lag is the same as *input delay: auto*, but with jitter (try ±10 ms) other players visibly hitch, because a tick can be drawn only when its snapshot arrives.
   - **hybrid** — your own player reacts instantly. Other players are drawn exactly where they really were, shortly in the past and smooth, never guessed. Bodies in contact are glued:
     - If you stand on someone, you are drawn on top of where they are drawn.
     - If someone stands on you or pushes with you, they are drawn relative to you.
   - **whole world** — everyone is guessed into the present. The stack stays together, but other players overshoot and slide back when they change direction. This is what looked weird.
   - **own player only** — on P2's screen, P1 trails behind the carrier and floats in the air. When P2 jumps, P2 bumps into a frozen P1.
   - **server state, smoothed** — everything drawn from server snapshots through a jitter buffer: consistent and even, but your own player reacts after the round trip plus the buffer.
2. Set **Tick rate 128 Hz** and **Snapshots 64 Hz** (the revision-3 proposal; ADR-0005 accepted 256 Hz with snapshots every tick), and compare with 60 Hz. At a 30 ms ping, own input → picture drops from about 83 to 55 ms. Try ping 5 ms to see what a server in the same city would give.
3. Set jitter to 30 ms and compare:
   - **server state only**: hitches, because it can only draw what arrived;
   - **server state, smoothed**: an adaptive jitter buffer (shown in the stats) plays back evenly, about 40–55 ms behind, and interpolates across lost packets;
   - **input delay** with *Smoothing buffer: auto*: the buffer grows only when another player's input arrived late *and* the guess was wrong, so it usually stays at 0–10 ms.
   *Interpolate between ticks* (Room) removes judder between ticks and screen frames; turn it off to see the difference.
4. Set P1's loss to 2% and switch the transport between WebSocket and UDP-like. With WebSocket, P1's screen briefly freezes and catches up (snapshot gaps of about 120 ms). With UDP-like, gaps stay at 33–50 ms. At 0% loss both are identical: UDP is not faster on a clean network.
5. Push the crate (marked ×2) together. It moves only when two players push it, one behind the other.
6. Press **Move room to new server**. The room is serialized into a snapshot of a few dozen bytes and restored on a new server instance after a 300 ms handover. The game carries on from the same tick.
7. Press **Drop P2 for 2 s**. P2 reconnects and resumes its seat. While P2 is gone, the server keeps P2's body still, so others can still stand on it. The client freezes and shows RECONNECTING after 250 ms without snapshots.

## Live test on a real server (task-14)

The same simulation and `Client` code over real sockets: one browser page per player.

```sh
npm ci                  # ws + node-datachannel (WebRTC); the simulated demo needs neither
npm run live            # http://localhost:5190/ — open it in two browsers or on two computers in your LAN
NETCODE_TICK_HZ=256 NETCODE_SNAPSHOT_EVERY=1 NETCODE_BOTS=2 npm run live   # any tunable via env (the cloud VM runs 256/256)
npm test                # includes WebSocket and WebRTC end-to-end tests against the real server
node live/probe.mjs <host>   # a headless active player: prints input delay, buffer, corrections, server timing (joining restarts the level)
```

Every tunable is in `src/config.js` and can be overridden with an `NETCODE_<SNAKE_CASE>` env variable. Examples: `NETCODE_DELAY_CAP_MS`, `NETCODE_SMOOTH_BUFFER`, `NETCODE_SMOOTH_BUFFER_MAX_MS`, `NETCODE_IDLE_AFTER_MS`, `NETCODE_UDP_PORT_MIN`. The server sends the effective values to every client on connect.

On the page you can choose:

- **Transport:** WebRTC DataChannel (UDP: unordered, no retransmits; the default, used as soon as it opens) or WebSocket (TCP; also the fallback while UDP connects or if it fails). You can switch live.
- **Mode** (default *input delay*, the chosen model), **input delay** and **smoothing buffer**.
- **Extra delay or jitter**, added on top of the real network.

For **real packet loss**, which affects TCP and UDP honestly, use a tool such as [clumsy](https://jagt.github.io/clumsy/) on Windows. The page shows the real round trip, snapshot loss, corrections, traffic, the server's timer lateness, process CPU and memory (also in `/healthz`), and **measured latency per key press**: until the server's confirmation arrives, and until the first frame that shows it (the display's own lag comes on top).

A player joining or leaving restarts the level, and so does the Restart button.

**Stacks and jumps.** A player standing on another is attached: it moves with its carrier sideways and down, even off a ledge, and can walk on top or jump off. Nobody lifts anybody: you cannot jump with someone on your head or falling onto it from close by, and a rising player stops at whatever is above. Assists: corner correction (6 px), jump buffer (100 ms), coyote time (80 ms). Tests: `test/sim.test.mjs`.

### Temporary cloud server

`deploy/gcp.sh` runs the live server on one Google Cloud VM in Warsaw: its own throwaway project, an e2-small VM, and tcp:80 and udp:40000-40099 open. Nothing runs now; the test servers were removed after task-14. Bring it back from zero in about 3 minutes (needs the Google Cloud CLI and an account with an open billing account):

```sh
gcloud auth login       # once per computer
deploy/gcp.sh setup     # new project netcode-proto-<random>: billing linked, compute API, $5 budget alert; becomes gcloud's default
deploy/gcp.sh up        # create or start the VM, push the code; prints the URL
deploy/gcp.sh push      # deploy the current code and deploy/netcode.env (the VM redeploys in seconds)
deploy/gcp.sh status    # state, URL, health
deploy/gcp.sh logs      # server log from the serial console
deploy/gcp.sh down      # stop (only the disk is billed, ≈ $0.5/month)
deploy/gcp.sh destroy   # delete the VM and the firewall rule
deploy/gcp.sh teardown  # delete everything setup and up made: VM, firewall rule, budget alert, project
```

- Code and settings travel through instance metadata, and a watcher on the VM redeploys when they change, so no SSH is needed.
- The VM **stops itself after 60 minutes without players** (`IDLE_MIN`). `deploy/gcp.sh up` starts it again.
- A $5 budget alert covers the project.
- `teardown` leaves nothing behind. Google keeps a deleted project recoverable for 30 days (`gcloud projects undelete`), and its ID cannot be reused, so `setup` picks a new random ID.

## Files

| File | Role |
|---|---|
| `src/sim.js` | Deterministic fixed-step simulation (60 Hz by default, `setTickRate` for 64–256 Hz; physics per second, integer sub-pixel math): movement, gravity, stacking and carrying (no lifting; no jump with someone on top), assists (corner correction, jump buffer, coyote time), two-player crate push. A pure `step(state, inputs)`. |
| `src/codec.js` | Binary snapshot codec, full and delta, plus JSON size measurement. |
| `src/net.js` | Simulated link: latency, jitter, loss; TCP-like (retransmit, in order) or UDP-like (drop, may reorder). |
| `src/server.js` | Authoritative room: input buffer per player (queued, or scheduled by tick in delay mode), tick, snapshots with input acks and relayed scheduled inputs, export/import for migration. |
| `src/client.js` | Modes (`none`, `raw`, `local`, `all`, `hybrid`, `delay`), reconciliation, interpolation, contact gluing, correction smoothing, reconnect freeze, metrics. |
| `src/room.js` | Wires the server and clients. Handles drop/reconnect and migration. Also holds the bot input policy. |
| `src/config.js` | Every tunable with its default; `NETCODE_*` env overrides (live server). |
| `src/wire.js` | Binary messages of the live prototype: snapshot + scheduled inputs, inputs, ping/pong. |
| `live/server.mjs` | Live server: HTTP, WebSocket, WebRTC DataChannel, one room, tick loop (sleeps; no busy-wait unless `NETCODE_SPIN_MS`), bots. |
| `live/probe.mjs` | Headless active player for measuring a live server. |
| `deploy/` | Temporary Google Cloud VM: `gcp.sh`, VM `startup.sh`, `netcode.env`. |
| `web/` | Browser demo (`index.html`, `main.js`), live client (`live.html`, `live.js`), shared `draw.js`. |
| `bench/` | Headless measurements. `results.md` is the output used in the report. `jitter-diag.mjs` counts hitches per mode under jitter. `tune.mjs [rttMs]` sweeps tick × snapshot rate for input delay at a given round trip. |
| `test/` | Determinism, purity, no-overlap invariant, stacking, jump and assist rules, pushing, the same walking speed and jump height at 60–256 Hz, codec round-trip. |

## Known simplifications

- All parties share one clock. A real client must run ahead of the server by about RTT/2 plus the input buffer, and needs clock sync (the server tells it to speed up or slow down).
- Loss is modelled, not real. TCP retransmission is modelled as one RTT plus three send intervals (fast retransmit). A real TCP timeout can be longer.
- The tick rate is a module-wide setting (`setTickRate`), changed only by restarting the room. A real game fixes one rate per `simVersion`.
- In the simulated demo, inputs are sent once per tick, so upload grows with the tick rate. The live client sends one message per display frame, plus one on every key change so that a press leaves at once.
- With a fixed *Interp. delay* (1–6 snapshots), the interpolation render clock restarts from each snapshot's arrival time, so jitter makes interpolated players hitch. That is how the earlier tables were measured. *auto* (the default now) uses a smooth clock and an adaptive jitter buffer instead.
- No real sockets, so per-message overhead is an estimate: TCP/TLS/WebSocket 76–80 bytes, UDP/DTLS/QUIC about 75 bytes. UDP snapshots are sent in full here. A real UDP codec would delta against the last snapshot the client acknowledged.
