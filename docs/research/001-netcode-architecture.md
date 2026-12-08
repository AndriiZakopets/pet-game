# 001: Multiplayer architecture and netcode model

- Task: task-1
- Date: 2026-12-05 (revision 4: client smoothing and a live test on a real server)
- Outcome: [ADR-0005](../adr/0005-netcode-model.md) **Accepted** (2026-12-05). The chosen setup:
  - input delay with a shared present (A4);
  - 256 Hz tick, snapshots every tick;
  - UDP (WebRTC DataChannel) first, WebSocket as the fallback;
  - an authoritative room server on Node, on Google Cloud.

  The recommendation below was written at 128/64 Hz; the tick and snapshot rate changed after the live test (Part 4).
- Prototype: [`prototypes/netcode/`](https://github.com/AndriiZakopets/pet-game/tree/909decce2e573a107ca5e6e04025c5ff0032569c/prototypes/netcode/) (throwaway; deleted by [#28](https://github.com/AndriiZakopets/pet-game/issues/28), the links point at the last commit that had it); measurements in [`prototypes/netcode/bench/results.md`](https://github.com/AndriiZakopets/pet-game/blob/909decce2e573a107ca5e6e04025c5ff0032569c/prototypes/netcode/bench/results.md)

## Question

How should game state be simulated and synchronized in a browser co-op platformer where up to about 8 friends physically interact: they stand on each other, carry each other, lift each other by jumping, and push objects together?

Which browser transport should carry it?

How does the model handle reconnects and moving a room to a new server version?

## Owner feedback on revision 1

After the owner tried the prototype:

1. **Whole-world prediction looks very strange.** Other players overshoot and slide back. The owner also prefers **60 Hz** updates: there will only ever be a few rooms, used occasionally by friends.
2. **Everything feels laggy.** The owner asked whether a faster, UDP-based browser protocol exists for movement.

Revision 2 answers both points:

- It adds a **hybrid** rendering mode and measures it.
- It switches the defaults to 60 Hz snapshots, a 50 ms interpolation delay and a realistic 50 ms ping.
- It adds packet loss and a UDP-like transport to the network simulator.

Revision 1 defaulted to 100 ms ping, 20 Hz snapshots and 100 ms interpolation, so other players were drawn about 200 ms late. That accounts for much of the "laggy" impression.

## Owner feedback on revision 2

The owner asked: what if we drop interpolation entirely and add **input delay** instead?

Revision 3 adds that model as **A4 · delay** and measures it against A3 hybrid. The model is "delay-based" netcode: the frame-delay technique of rollback games, run on an authoritative server. It turns out to be the cleanest fit for this game, and it is now the recommendation.

Follow-up questions from the owner, answered in Part 3:

1. Try **higher tick rates**: 64, 128 or even 256 Hz. CS:GO ran 128 on community servers.
2. "Input delay" was meant as **"just show what is really on the server"**, with the player's lag following from that, not as an artificial delay.
3. Why do Steam games not have this lag? Is it interpolation, or a different approach? Browser games seem to share an unpleasant delay.
4. The owner played Pico Park with friends over **Steam Remote Play**. The friends said movement lag was unnoticeable.
5. Does **server location** matter: Warsaw versus somewhere in Kyiv?

## Constraints that matter here

| Constraint | Source | What it means for netcode |
|---|---|---|
| Server is authoritative; clients send inputs only | `docs/standards/security-privacy.md` | Rules out pure peer-to-peer state ownership. |
| Live sessions survive releases; rooms move between versions at safe points | `docs/standards/live-compatibility.md` | Room state must serialize to a small, versioned snapshot. |
| Deterministic fixed-step simulation; functional core | `docs/standards/engineering.md`, ADR-0014 | The same `step(state, inputs)` runs on the server, the client, in tests and in replays. |
| About 8 players per room; friends; Ukraine and EU; occasional use | `docs/VISION.md`, owner | Cheating is not a real threat, but correctness and feel are. Traffic volume is small. |
| Infrastructure about $0–10/month; Google Cloud only | `docs/VISION.md`, ADR-0016 | Egress is billed. Browsers can only use WebSocket (TCP), WebRTC or WebTransport (UDP-based). |
| Solo developer working through AI agents | `docs/VISION.md` | Prefer well-documented techniques with few moving parts. |

**Latency context.** WonderNetwork server-to-server pings from Kyiv, accessed 2026-12-05:

| Destination | Ping |
|---|---|
| Warsaw | ≈ 37 ms |
| Frankfurt | ≈ 29 ms |
| Brussels (stand-in for `europe-west1`) | ≈ 42 ms |

Home connections add last-mile delay. Realistic play is therefore **≈ 50 ms RTT**, 100 ms is a bad day, and 150 ms is the stress case.

## Part 1 — how state is synchronized

### A. Server-authoritative snapshots with client-side prediction and reconciliation

Clients send input commands. The server simulates on a fixed tick and broadcasts snapshots with per-player input acknowledgements.

Each client applies its own inputs immediately (prediction). When a snapshot arrives, it rewinds to that snapshot and re-applies the inputs the server has not yet acknowledged (reconciliation).

This is the classic model from Gambetta's *Fast-Paced Multiplayer* and from Valve's Source engine, which defaults to a 66 Hz tick, 20 snapshots/s and 100 ms interpolation.

There are three ways to handle **other** players:

| Variant | Prediction | What is drawn |
|---|---|---|
| **A1 · local** | Own player only. Other bodies are frozen at the last snapshot. | Own player predicted; others interpolated in the past. |
| **A2 · all** (Rocket League-style: "the client predicts everything", and corrections roll back all physics actors — Cone, GDC 2018) | Whole world. Others are assumed to repeat their last input. | The predicted world, so others are *guessed* into the present. |
| **A3 · hybrid** (new) | Whole world, so your own physics against others is right. | Own player predicted. Others **interpolated** (drawn where they really were, never guessed). Bodies in contact are **glued** — see below. |

**Gluing in A3:**

- If you stand on someone, you are drawn on top of where *they* are drawn, and you stay in their timeline while they throw you into the air.
- If someone stands on you or pushes together with you, they are drawn relative to you.
- When a body switches between sources, the switch is blended rather than popped.

This targets the owner's complaint about A2 directly: guessed players.

**Measurements** come from `bench/results.md`: 60 Hz snapshots, 50 ms interpolation, jitter ±5 ms. Two metrics:

- **Stack dev** — how far the drawn rider is from its real spot on the carrier, mean / max px. A player is 24 px.
- **Phantom** — how far a drawn player is from *anywhere it really was* within ±0.5 s, p99 / max px. Interpolation only delays, which gives ≈ 0. Guessing draws positions that never happened.

| Scenario, RTT 100 ms | none | A1 local | A2 all | **A3 hybrid** |
|---|---|---|---|---|
| Own input → screen | 167 ms | 17 ms | 17 ms | **17 ms** |
| Ride: stack dev in rider's view | 0 / 0 | 6.3 / 10.4 | 0 / 0 | **0.2 / 3.0** |
| Ride: stack dev in carrier's view | 0 / 0 | 26.5 / 33.0 | 0 / 0 | **0.3 / 3.0** |
| Ride: phantom in rider's view | 0 / 0 | 1.5 / 1.5 | **21.0 / 24.0** | **1.2 / 1.4** |
| Lift: stack dev rider / carrier view (max) | 8 / 8 | 20 / 52 | 2 / 2 | **2 / 8** |
| Push: phantom (max) | 0 | 0.7 | 0.7 | **0.7** |

How this looks to players under each variant:

- **A1** breaks contacts. On other screens a rider floats 26–39 px behind its carrier. A jumping carrier bumps its head on a frozen rider.
- **A2** keeps contacts but draws other players up to 24–30 px from anywhere they ever were, every time they change direction. That is the "strange" look.
- **A3** keeps contacts **and** draws others truthfully. The cost:
  - Others are shown about RTT/2 + 50 ms in the past, which matters only when you are not touching them.
  - Your own predicted corrections stay hidden while you ride someone.

  The lift case shows the same small interpolation artefacts as "none" (max 8 px). At 20 Hz snapshots, A3's lift case degrades to a 40 px max on the carrier's screen, so 60 Hz fits it better.

**Fit:**

- Server authority: yes.
- Reconnect: send a full snapshot, then deltas.
- Version migration: the snapshot *is* the room.
- Determinism: helpful but not critical, because the server corrects any drift.

### A4. Input delay instead of interpolation ("delay-based", new in revision 3)

**How it works:**

- Every client and the server share one tick timeline (clock sync).
- When you press a key at tick *t*, the input is **scheduled for tick t + D** and sent at once.
- The server applies each player's input at its scheduled tick. It also **forwards everyone's already-received future inputs with each snapshot**.
- Every client re-simulates the whole world from the last snapshot up to the **present** tick, using every scheduled input it knows. An input it does not know yet is assumed to repeat the player's last one, and any correction is smoothed.

**Two thresholds for D:**

- **min ≈ one-way latency:** your own input reaches the server in time.
- **auto ≈ RTT + 1 tick:** other players' inputs also reach *you* before their tick. Then every screen shows **the same world at the same moment**, and nothing is ever guessed or interpolated.

The client measures latency from snapshot age and picks D. The prototype caps auto at 100 ms; beyond the cap, the missing part is predicted.

**Lineage.** This is GGPO's "frame delay" combined with rollback (option C), with two differences: the server stays authoritative, and the server sends state snapshots, so there is no pure input-only lockstep and no bit-exact desync risk. It is also lockstep (option B) **without the stall**: a late input is predicted rather than waited for.

**Measured** (`bench/results.md` → "Input delay instead of interpolation"; ride, lift and push scenarios). Own input → screen includes one display tick.

| RTT | Variant | Effective D | Own input → screen | Others drawn behind real time | Phantom max | Stack dev max (ride / lift) | Corrections max |
|---|---|---|---|---|---|---|---|
| 50 | A3 hybrid | – | 17 ms | ≈ 75 ms | 1.4 px | 3 / 8 px | own 29 px (hidden while riding) |
| 50 | none, no interpolation | – | 83 ms | ≈ 25 ms | 0 | 0 / 8 px | 0 |
| 50 | A4 delay min | 3 ticks | 50 ms | **0** | 6 px | 0 / 0 | 15.5 px |
| 50 | A4 delay min + 1 | 4 ticks | 67 ms | **0** | 3 px | 0 / 0 | 8 px |
| 50 | **A4 delay auto** | 5 ticks | **83 ms** | **0** | **0** | **0 / 0** | **0** |
| 100 | A3 hybrid | – | 17 ms | ≈ 100 ms | 1.4 px | 3 / 8 px | own 50 px (hidden while riding) |
| 100 | A4 delay auto, cap 100 ms | 6 ticks | 117 ms | 0 | 6 px | 0 / 0 | 15.5 px |
| 100 | A4 delay auto, no cap | 9 ticks | 150 ms | 0 | 0 | 0 / 0 | 0 |
| 150 | A4 delay auto, cap 100 ms | 6 ticks | 117 ms | 0 | 12 px | 0 / 0 | 29 px |

**How it looks to players:**

- At realistic ping, around 50 ms, every screen is **identical and live**:
  - stacks, lifts and co-op pushes are exact;
  - no one is drawn in the past;
  - there is no interpolation, no gluing and no guessing.
- Your own character reacts after D, which is **67–83 ms at 50 ms ping**. That is the same as drawing raw server state without interpolation, but there everyone else is also 25 ms in the past and jitter causes stutter.
- At high ping, the cap keeps input lag bounded. The remaining uncertainty shows up as small smoothed corrections of 6–12 px phantoms, still smaller than A2's 24–30 px.
- **Unverified:** whether 67–83 ms of input lag, plus the device's own display latency, feels acceptable for precise jumps. Only the owner's trial can answer that.

**Under packet loss** (8 bots, RTT 50 ms):

- A4 over **UDP** stays exact up to 5% loss: own corrections 0–3 px, phantoms ≤ 6.5 px. Redundant scheduled inputs arrive well before their tick.
- Over **TCP**, a stall pushes inputs past their tick, giving 24–58 px corrections. That is still better than A3 over TCP (66–75 px). See Part 2.

**Fit:**

- Server authority: yes. The server applies inputs at their tick, and a late input is repeated-last rather than trusted.
- Reconnect and migration: same as A, via snapshots.
- Determinism: helpful but not critical, because snapshots correct drift.
- Client code is **simpler** than A3. There is no interpolation buffer, no contact gluing, no ride locks and no source blending: just "simulate the present from the last snapshot with known inputs".
- Bandwidth: relaying scheduled inputs adds about 3.5 kB/s per client (12.0 instead of 8.5 kB/s down at 60 Hz over TCP).

### B. Deterministic lockstep

Clients exchange only inputs. Tick T advances once every input for T has arrived. This needs exact determinism: Fiedler's *Deterministic Lockstep* notes that floating-point results differ across compilers, operating systems and builds.

- **Contacts:** consistent.
- **Feel:** every action is delayed by the slowest player's RTT plus a buffer, and one laggy friend stalls all 8.
- A4 keeps lockstep's consistency without the stall: late inputs are predicted rather than waited for, and the delay is capped.
- **Bandwidth:** sending inputs instead of state saves little at our message sizes, because headers dominate.
- **Verdict:** rejected in favour of A4.

### C. Rollback over an input relay (GGPO / Photon Quantum-style)

Each client predicts the missing remote inputs, simulates immediately, and rolls back when the real inputs arrive.

- **Libraries:** GGPO (MIT) is effectively unmaintained; its last commit to `master` was 2019-11-07. NetplayJS (TypeScript, WebRTC) is dormant: last release 2023-04. Photon Quantum is C#/Unity and commercial.
- **Contacts:** behave like A2. It draws guessed players, the same look the owner rejected.
- **Determinism:** correctness requires bit-identical simulation on every client. ECMA-262 makes `+ − × ÷` IEEE 754 binary64, but `Math.sin`, `Math.exp` and `**` are *implementation-approximated*.
- **Desync:** needs hash checks and a resync, which means snapshots anyway.
- **Verdict:** pure input-relay rollback is rejected. Its **frame-delay** idea is adopted in A4, on top of authoritative snapshots.

### D. Host / peer-to-peer over WebRTC

One player's browser hosts the room.

- **Server authority:** violated.
- **Fairness:** the host has zero latency.
- **Host leaving:** the room dies with it.
- **Connectivity:** needs STUN/TURN. The share of sessions needing TURN, often quoted at 12–22%, is **unverified**. Google's public STUN server is undocumented and has no SLA.
- **Cost:** no game server, but signaling and TURN are still needed.
- **Verdict:** rejected.

### Comparison

| | A1 local | A2 all | A3 hybrid | **A4 delay (auto, cap 100 ms)** | B lockstep | C rollback | D host/P2P |
|---|---|---|---|---|---|---|---|
| Own input → screen at 50 ms ping | 17 ms | 17 ms | 17 ms | **83 ms** | 83 ms+, stalls | 17 ms | 0 host / RTT others |
| Others shown in the present | ✗ (past) | ✓ (guessed) | ✗ (past) | **✓ (exact)** | ✓ | ✓ (guessed) | – |
| Contacts look right | ✗ | ✓ | ✓ (glued) | **✓ (exact)** | ✓ | ✓ | host only |
| No phantoms (nothing guessed) | ✓ | ✗ | ✓ | **✓ at ≤ cap; small beyond** | ✓ | ✗ | – |
| Server authority | ✓ | ✓ | ✓ | **✓** | relay + simulation | relay + simulation | ✗ |
| Needs bit-exact determinism | no | no | no | **no (helps)** | yes | yes | no |
| Client complexity | low | medium | high (glue, locks, blending) | **medium** | medium | high | high |

## Part 2 — transport: WebSocket (TCP) or UDP in the browser

Browsers cannot open raw UDP sockets. They have two UDP-based options:

- **WebRTC DataChannel** in unordered mode with no retransmits (`ordered:false`, `maxRetransmits:0`) — MDN.
- **WebTransport datagrams** over HTTP/3/QUIC. Supported by Chrome 97+, Edge 98+, Firefox 114+ and Safari 26.4+ (caniuse data).

**UDP is not faster on a clean network.** Both transports cross the same physical path, so the ping is the same. The difference appears only when packets are lost:

- **TCP:** the lost packet is retransmitted after about one RTT, and *everything behind it waits* (head-of-line blocking, Fiedler "UDP vs TCP").
- **UDP:** the lost packet is simply gone. Inputs carry redundancy (each message repeats the last 8 inputs), and the next snapshot replaces a lost one.

The prototype modelled both (8 bots, mode A3, RTT 50 ms, 60 s):

| Transport | Loss | Input reaches server p50 / p99 / max | Snapshot gap p99 / max | Phantom p99 / max |
|---|---|---|---|---|
| TCP | 0% | 33 / 33 / 33 ms | 17 / 17 ms | 3.0 / 29 px |
| TCP | 1% | 67 / 100 / 133 ms | **117 / 117 ms** | 6.7 / 62 px |
| TCP | 5% | 100 / 133 / 133 ms | **117 / 117 ms** | 7.1 / 73 px |
| UDP-like | 0% | 33 / 33 / 33 ms | 17 / 17 ms | 3.0 / 29 px |
| UDP-like | 1% | 50 / 50 / 50 ms | 33 / 50 ms | 4.5 / 33 px |
| UDP-like | 5% | 50 / 67 / 67 ms | 33 / 50 ms | 4.3 / 37 px |

The TCP retransmission model is simplified to fast retransmit: one RTT plus three send intervals, which RFC 5681 triggers on the third duplicate ACK. When no later packets follow, recovery falls back to a tail-loss probe at about 2×SRTT (RFC 8985) or to the retransmission timeout, which is at least 200 ms on Linux (`TCP_RTO_MIN`) and 1 s per RFC 6298. The TCP numbers above are therefore optimistic.

`ws` disables Nagle (`setNoDelay`) by default, so small messages are not held back.

**Takeaways:**

- On a clean connection, both transports are identical.
- With even 1% loss, which is plausible on home Wi-Fi (**unverified**: no authoritative loss statistics found yet), WebSocket produces visible freezes of about 120 ms and input delay spikes. UDP-like transports degrade gracefully.

A4 under the same loss: over TCP, own corrections reach 24–58 px; over UDP they stay at 0–3 px with phantoms ≤ 6.5 px. Delay mode benefits most from UDP, because redundant scheduled inputs arrive before their tick.

**What UDP costs us:**

- **Hosting:** the server must accept UDP. See "Hosting implications" below.
- **Complexity:**
  - A WebRTC stack on the server (for example `node-datachannel`), or an HTTP/3 server for WebTransport, which Node does not ship natively.
  - A snapshot codec that deltas against the last snapshot the client *acknowledged*.
  - Redundant inputs.
  - A WebSocket fallback for networks that block UDP.
- **Bandwidth:** full snapshots in the prototype send about 15.4 kB/s down per client, against 8.5 kB/s for TCP deltas. With ack-based deltas this would be close to the TCP figure.
- **Per-packet header overhead** (estimates assembled from the RFC header formats):
  - WebRTC DataChannel: about 93 B (IP + UDP + DTLS + SCTP + AES-GCM).
  - WebTransport datagram: about 57 B (IP + UDP + QUIC short header + AEAD + DATAGRAM framing).
  - WebSocket over TLS: about 76–80 B.
  - The prototype uses 75 B for UDP.

### Hosting implications

**Cloud Run has no UDP ingress.**

- Its documentation covers HTTP/1.1, HTTP/2, WebSockets and gRPC.
- The container contract serves only TCP/HTTP.
- No documentation mentions UDP, QUIC or WebTransport. That is verified only by absence; there is no explicit "not supported" sentence.

Any UDP transport therefore needs **Compute Engine**: a VM with an external IP and a firewall rule allowing the UDP port. The regional external passthrough Network Load Balancer also supports UDP.

| Item | Price | Status |
|---|---|---|
| e2-micro, `europe-central2` | ≈ $0.0101/h ≈ $7.4/month if left on | **unverified**: secondary aggregator, because Google's tables are JS-rendered |
| External IPv4, in use | $0.005/h ≈ $3.65/month | verified |
| Billing granularity | per second, after a 1-minute minimum; a stopped VM stops compute charges; an ephemeral IP is released on stop | verified |
| Standard persistent disk | ≈ $0.04/GiB-month, still billed while the VM is stopped | the `europe-central2` row is unverified |

The always-free e2-micro is available only in `us-west1`, `us-central1` and `us-east1` (verified). That is too far from Ukraine, by inference.

- **Always on:** about $11/month, which is over the infrastructure target.
- **Started on demand** when a room is created and stopped when idle: at 20 room-hours a month, that is about $0.20 compute + $0.10 IP + $0.40 for a 10 GB disk ≈ **$0.70/month**. The catch is a cold start while the VM boots, whose duration is not measured. The lobby would need a "starting the game server…" state.

**Server libraries:**

| Library | Version, date | License | Notes |
|---|---|---|---|
| `node-datachannel` (WebRTC, libdatachannel bindings) | 0.33.7, 2026-11-29 | MPL-2.0 | Prebuilt binaries for win32-x64 and linux-x64 |
| `werift` (pure TypeScript WebRTC) | 0.29.3, 2026-12-02 | — | No server-side ICE-lite |
| `@fails-components/webtransport` | 1.6.12, 2026-11-14 | BSD-3 | WebTransport |
| `node:quic` | experimental (flag `--experimental-quic`) | — | Not usable yet |
| Bun, Deno | — | — | No WebTransport server |

WebRTC DataChannel works in every target browser. WebTransport reached Safari only in 26.4, so a WebSocket fallback is needed either way.

**Conclusion.** A UDP transport is technically straightforward with `node-datachannel`. The cost is the **runtime**: a VM managed on demand instead of Cloud Run. That trade-off belongs to task-3 and to the owner.

## Part 3 — tick rate, "server state only", server distance, and desktop games

Measured in `bench/results.md` → "Tick rate and server distance". RTT 5 ms stands for a server in the same city, 30 ms for Kyiv → Warsaw, and 50 ms for a worse route. **Own input → picture** runs from a key press until the client has a new picture. A real screen adds its refresh wait on top, the same at every tick rate: about 8 ms on average at 60 Hz.

### "Server state only" (the owner's idea)

The prototype now has this as mode **"server state only"** (`raw`): draw the newest server state as it arrives, with no prediction, no interpolation and no added delay.

**Own lag is the same as A4 auto at every ping and tick rate.** A4 auto picks D ≈ the round trip, which is exactly what "server state only" waits for. Both show one consistent world with exact contacts.

They differ in **smoothness**. "Server state only" can draw a tick only when its snapshot arrives. A4 runs the same simulation on the same inputs, so it never waits for a snapshot to draw the next tick.

Uneven ticks (a steadily walking player drawn moving 0 or 2+ steps) on another player's screen, 60 Hz, RTT 30 ms:

| Jitter | Server state only | A4 input delay auto | A3 hybrid |
|---|---|---|---|
| ±0 ms | 0% | 0% | 0% |
| ±5 ms | 43% | **0%** | 28% |
| ±10 ms | 28% | **0%** | 23% |
| ±20 ms | 30% | **0%** | 13% |

A3's figure comes from the prototype's simple render clock, which jumps whenever a snapshot arrives. A production interpolator smooths it. It does not affect the recommendation.

Two more differences:

- Over WebSocket, a lost packet freezes "server state only" for about 117 ms and then jumps.
- A4 caps the lag at 100 ms on a bad connection; "server state only" cannot.

**Verdict:** A4 is "server state only" done smoothly. It keeps the owner's idea — your lag follows from the real round trip and nothing is ever guessed — and removes the hitches.

### Tick rate

With "server state only" or A4, own lag is the round trip plus about **three ticks of waiting**:

1. the input waits for the next tick;
2. the server applies it on its next tick;
3. the client shows it on its next tick.

At 60 Hz those three ticks cost 50 ms, more than the Warsaw round trip itself. A higher tick rate shrinks exactly that part.

Own input → picture with A4 auto (the same with "server state only"):

| Tick rate | RTT 5 ms (same city) | RTT 30 ms (Warsaw) | RTT 50 ms |
|---|---|---|---|
| 60 Hz | 50 ms | 83 ms | 83 ms |
| 64 Hz | 47 ms | 78 ms | 78 ms |
| **128 Hz** | **23 ms** | **55 ms** | **70 ms** |
| 256 Hz | 12 ms | 47 ms | 62–66 ms |

Cost with 8 players, RTT 30 ms, TCP delta:

| Tick rate / snapshots | Down per client | Room egress | Server CPU per room | Client CPU | Own input → picture |
|---|---|---|---|---|---|
| 60 / 60 Hz | 12.1 kB/s | 349 MB/h | 0.4–0.5% of a core | 0.2% | 83 ms |
| 128 / 128 Hz | 26.3 kB/s | 757 MB/h | 0.9–1.1% | 0.4–0.6% | 55 ms |
| **128 / 64 Hz** | **13.2 kB/s** | **380 MB/h** | 0.5–0.7% | 0.5% | **55 ms** |
| 256 / 256 Hz | 59.3 kB/s | 1708 MB/h | 1.9–2.4% | 1.2–1.6% | 47 ms |
| 256 / 64 Hz | 15.5 kB/s | 446 MB/h | 0.7–0.9% | 1.3–1.6% | 51 ms |

**Findings:**

- **128 Hz ticks with 64 Hz snapshots** give the 128 Hz latency at the 60 Hz price. With A4, clients simulate every tick themselves, so a snapshot every second tick costs no latency.
- The prototype sends one input message per tick, so upload grows with the tick rate (11 kB/s at 128 Hz). A real client batches the inputs of one display frame into one message, which keeps upload near the 60 Hz figure.
- 256 Hz saves only about 4–8 ms more than 128 Hz, for about three times the client CPU. Not worth it.
- **Physics must be defined per second.** The prototype now does this, and a test checks walking speed and jump height at 60–256 Hz (`test/sim.test.mjs`).
  - Discrete integration still shifts the jump apex: 76.5 px at 60 Hz, 79–80 px at 128–256 Hz. At 30 Hz it drops to 72 px, so a two-player stack can no longer reach the ledge.
  - Levels must therefore be tuned at the shipped rate, and the tick rate belongs to `simVersion`.
- **What a higher tick rate cannot remove:**
  - The screen's refresh wait.
  - Input sampling per display frame: browsers run the game loop on `requestAnimationFrame`, so keys are read once per frame unless the client stamps each key event with its exact time. CS2's "sub-tick" input does this.
  - So on a 60 Hz screen the real gain of 128 Hz at Warsaw ping is somewhat below the table's 28 ms: roughly 20–28 ms.

### Server distance: Warsaw or Kyiv

- Google Cloud has no region in Ukraine. VISION and ADR-0016 fix hosting to Google Cloud in `europe-central2` (Warsaw).
- **Assumption at the time, since measured:** a typical Kyiv → Warsaw round trip is about 20–35 ms, and a server in the same city about 5 ms. The owner's PC measured about 39 ms to the Warsaw VM (Part 4). The owner can measure the real figure from their own browser with gcping.com, which pings every Google Cloud region.
- **Effect:** at 128 Hz, own lag is 23 ms from the same city against 55 ms from Warsaw, about 30 ms less. At 60 Hz it is 50 ms against 83 ms.
  - That is noticeable in a competitive shooter.
  - In a co-op platformer it is probably not, as the Remote Play data point below suggests.
- A Kyiv server would need a host outside Google Cloud, which ADR-0016 rules out. Not recommended unless play tests show that Warsaw feels slow.

### Why desktop (Steam) games feel instant

The round trip is the same for desktop and browser games; physics does not care. Desktop online games hide it:

- **Shooters (CS, Valorant):**
  - Your own movement is predicted, so it is instant (like A1/A3).
  - Others are interpolated slightly in the past.
  - The server rewinds time to judge hits (lag compensation).
  - Servers tick at 64–128 Hz and sit in data centres close to the players. CS:GO ran 64 Hz on official servers and 128 Hz on FACEIT and community servers.
- **Fighting games:** rollback plus 1–3 frames of input delay (GGPO). That is option C, whose frame-delay half A4 adopts.
- **Co-op platformers with physical contact are the hard case:** predicting other players is exactly what looked wrong in revision 1.

Why many browser games feel laggy: mostly design choices, not the browser.

- No prediction, or prediction with no smoothing.
- JSON state at 10–20 Hz.
- Servers in the US or Western Europe.
- Timer-driven loops.
- TCP stalls under loss.

The prototype avoids all of these. The browser itself adds roughly a display frame of compositing, similar to a windowed desktop game. That figure is an assumption, not measured here.

**Steam Remote Play is "server state only".** The host's PC runs the game and streams video. Friends send inputs and see the host's picture. Their lag is the round trip plus video encode, decode and display, typically tens of milliseconds on top of ping (not measured here).

The owner's friends found the movement lag unnoticeable in Pico Park, a co-op platformer of the same genre. That is real-world evidence that a consistent world with own lag in the 50–100 ms range is acceptable for this genre.

A4 at 128 Hz from Warsaw gives about 55 ms plus the display, with no video codec in the path. That should be at or below what the friends felt.

## Part 4 — client smoothing, live test, faster languages, player hosts (revision 4)

Owner feedback on revision 3:

- At 30 ms jitter, the picture is "a bit jerky". Add client-only smoothing, even at the cost of a few ticks, so that bodies never skip frames on loss or jitter. Keep the concept of "the client sees what the server sees, with its latency".
- Make every setting a constant or env variable.
- Test on a real server from two computers, over both WebSocket and UDP.
- Later, try player-hosted rooms.
- Would a faster language such as Rust lower latency?

### Where the jerkiness came from

`bench/jitter-diag.mjs` counts hitches separately for your own player and for another player. Headless, A4 was already smooth at 30 ms jitter: 0% hitches, a few corrections of 6–10 px. Three things made the browser look jerky:

1. **Ticks versus screen frames.** The page ran whole ticks inside `requestAnimationFrame`, so a frame showed 0, 1 or 2 ticks. This judders even on a perfect network, and more on 144 Hz screens.
   - Fix: draw positions between the last two ticks (fixed-timestep render interpolation). Costs at most one tick.
2. **Interpolation modes restarted their clock on every snapshot arrival.** They hitched on 23–74% of ticks under jitter.
   - Fix: a smooth render clock plus an **adaptive jitter buffer**. The buffer sits just far enough behind the fastest snapshots to cover 98% of arrivals, and the clock drifts gently toward it.
3. **Late remote inputs past the 100 ms cap** cause small corrections.
   - Fix: an **adaptive smoothing buffer** for A4. The picture is drawn K ticks behind the present only while other players' inputs arrive late **and** the guess (repeat the last input) was wrong. K grows by playing 25% slower and shrinks by playing 5% faster, so it never jumps. A late input equal to the guess costs nothing and is ignored. An earlier version that counted every late input bought nothing for 16–47 ms of lag.

Measured (`bench/results.md` → "Smoothing"; 128 Hz, 64 Hz snapshots, RTT 30 ms):

| Variant | Network | Uneven ticks (other / own) | Buffer | Own input → picture |
|---|---|---|---|---|
| Server state only | jitter 0–30 ms | 100% (moves only on snapshots) | 0 | 94 ms |
| **Server state, smoothed** (the owner's concept) | jitter 0–10 ms | 1% / 1% | 39 ms | 94 ms |
| | jitter 0–30 ms | 1% / 1% | 54 ms | 125 ms |
| | 0–30 ms, 2% loss, UDP | 0.9% / 0.9% | 55 ms | 117 ms |
| | 0–30 ms, 2% loss, TCP | 2% / 2% | 112 ms | 180 ms |
| **A4 + adaptive smoothing buffer** | jitter 0–10 ms | 0% / 0% | 4 ms | 74 ms |
| | jitter 0–30 ms | 0% / 0% | 5 ms | 107 ms |
| | 0–30 ms, 2% loss, UDP | 0% / 0% | 2 ms | 103 ms |
| | 0–30 ms, 2% loss, TCP | 0% / 0% (corrections up to 22 px) | 10 ms | 112 ms |

**Reading:**

- Both concepts are now smooth.
- A4 reaches the same smoothness with 20–70 ms less own lag than "server state, smoothed". It needs no buffer for its own inputs, and it can guess the few late ones.
- TCP loss is a transport problem (head-of-line stalls), not a smoothing one. UDP removes it.
- A D-hysteresis option (`delayDownAfterMs`) exists, but it is off by default: it cost one tick of lag and fixed no measured hitch.

### Every setting is configurable

`prototypes/netcode/src/config.js` holds every tunable with its default:

- tick rate, snapshot rate;
- input delay, cap, hysteresis;
- smoothing buffer and its cap, correction smoothing time, interpolation;
- idle/shed thresholds, freeze time, UDP redundancy;
- port, UDP port range, STUN, bots.

The live server reads `NETCODE_<SNAKE_CASE>` env variables (`test/config.test.mjs`) and sends the effective values to every client on connect, so both sides always agree.

### Live test on a real server (task-14)

A live server (`live/server.mjs`) runs the same `Server`, `Client` and simulation code over a real WebSocket and a real WebRTC DataChannel (unordered, no retransmits, via `node-datachannel`). It is deployed on a temporary e2-small VM in `europe-central2`. End-to-end tests cover both transports against the real server process (`test/live.test.mjs`).

**First numbers** (2026-12-05, from the owner's PC in Ukraine, two headless clients, 128 Hz, 64 Hz snapshots):

| | WebSocket | WebRTC (UDP) |
|---|---|---|
| Round trip to Warsaw, median / p95 | 39.0 / 39.5 ms | 39.6 / 40.1 ms |
| Snapshot loss | 0% | 0% |
| A4 input delay chosen | 6 ticks = 47 ms | 6 ticks = 47 ms |
| Server timer lateness p50 / p99 / max | 0.00 / 0.33 / 6.5 ms | (same server) |

**Findings:**

- The **real round trip is about 39 ms**, above the 20–35 ms assumed in Part 3.
- On a clean line the two transports are identical, as predicted.
- Linux timers are precise (p99 0.33 ms). On Windows the same server ticks in bursts (p99 13 ms), so the local Windows numbers are not representative.
- The owner's play test from two computers is still to come.

### Would Rust (or another fast language) lower latency?

**No, not measurably.**

- A server tick for 8 players takes about 4–8 µs of simulation, about 1% of one core at 128 Hz. Encoding and sending add about 150 µs. Latency is the network round trip (39 ms) plus tick waiting (≈ 3 ticks), not computation. Rust would save microseconds out of tens of milliseconds.
- What *could* matter is **timing stability**: garbage-collection pauses or a busy event loop delaying a tick. The live server measures exactly that. On the Linux VM, timer lateness is p99 0.33 ms and max 6.5 ms.
- Rust becomes worth it for:
  - many rooms per machine;
  - heavy physics;
  - one simulation compiled to WASM for the browser.

  That belongs to the stack decision (task-2). This note is the input.

### Player-hosted rooms

Planned as task-15: the room's `Server` runs in the host's browser, and peers connect over WebRTC.

- **Possible gain:** if players are near each other in Ukraine, the player-to-player round trip may be lower than 39 ms to Warsaw.
- **Costs:**
  - the host has 0 ms lag and everyone else their own;
  - the room dies or must migrate when the host leaves;
  - authority moves to a player;
  - some NATs need a TURN relay;
  - the host uploads every snapshot.
- It needs measurements first, and an explicit exception to server authority if adopted.

### Tuning for the best feel (owner request after the first live play)

The owner played on the live server and found it "works great, even with jitter". They asked to maximise the experience by tuning the existing settings, including a 256 Hz tick and snapshots at 256 Hz if that lowers input lag.

Sweep at the measured 39 ms round trip, mode input delay with the adaptive smoothing buffer (`node bench/tune.mjs 39`; own lag ≈ (D + 1) ticks + buffer):

| Tick | Snapshots | Clean line (±2 ms) | Jitter 0–30 ms | 0–30 ms + 2% loss, UDP |
|---|---|---|---|---|
| 128 Hz | 64 Hz | 70 ms | 108 ms | 105 ms |
| 128 Hz | 128 Hz | 63 ms | 106 ms | 103 ms |
| 256 Hz | 64 Hz | 66 ms | 101 ms | 100 ms |
| 256 Hz | 128 Hz | 59 ms | 105 ms | 102 ms |
| **256 Hz** | **256 Hz** | **55 ms** | **99 ms** | **86 ms** |

All variants: 0–0.5% uneven ticks, corrections under 10 px.

- **256/256 gives the lowest own lag**: about 15 ms less than 128/64 on a clean line. Snapshots every tick deliver other players' inputs sooner, so the smoothing buffer stays near one tick.
- **Cost:** egress doubles against 256/128 and is about 4.5× that of 128/64. Full snapshots for 8 players are about 470 kB/s per room, or about 1.7 GB per room-hour. That is about $4/month at 20 room-hours. For two players it is negligible.
  - The live VM now runs 256/256 (`deploy/netcode.env`) for the owner's test.
  - The final rate stays a cost decision in ADR-0005.
- **Server load at 256/256:** a tick takes about 0.2 ms with sending. Timer lateness p99 is 0.26 ms on the e2-small.

Two client changes made during tuning:

1. **Snapshot age was measured against the oldest tick of a frame's batch.** At 256 Hz a 60 Hz frame runs about 4 ticks, so snapshots looked up to one frame fresher than they were. The auto input delay came out too small (4 ticks instead of 12 at 38 ms round trip).
2. **Inputs left only once per display frame.** They are now also sent on every key change. This saves up to a frame (about 8 ms on average at 60 Hz) on the way to the server and to other players.

The render clock's reset threshold and drift rate are now defined in milliseconds, so they behave the same at every tick rate.

### Second live play: lag got worse — two causes found

After the 256/256 release, the owner reported that lag felt clearly worse, and that motion looked visibly interpolated, especially for a player riding a moving player. Both had real causes. Neither is a limit of the model.

1. **The VM was throttled by its own tick loop.**
   - The live server busy-waited (yield-spun) the last 1.5 ms before every tick for sub-millisecond timing. At 256 Hz that is about 40% of a core.
   - An e2-small is a shared-core VM. It sustains only part of its vCPUs and bursts on credits. When the credits ran out, Google Cloud capped it.
   - Measured with `live/probe.mjs`: server tick lateness p50 10 ms, p99 132 ms; round trip p95 150 ms; auto D 37 ticks = 145 ms; corrections up to 60 px. Right after the deploy (fresh credits) it had been p99 0.26 ms.
   - Fix: no busy-wait by default (`spinMs: 0`, `NETCODE_SPIN_MS`), sleeping with `setTimeout` only.
   - Result: lateness p50 0.5 ms, p99 1.6 ms; round trip p95 38.6 ms.
   - **Lesson for task-3:** never busy-wait on shared-core VMs. Watch CPU credits, or use a VM with a full core for game rooms.
2. **The first fix of the snapshot age (above) made the smoothing buffer grow.**
   - It handed snapshots to the client on the newest tick of a frame's batch. Other players' inputs that arrived during the frame were then counted as "late", although they arrived before the frame was drawn.
   - The adaptive buffer grew for nothing (23–31 ms). Its slow-down and speed-up showed as visible interpolation.
   - Fix: every snapshot is stamped with its arrival time (age and input delay use that), and it is handed over on the first tick of the batch.
   - A/B on the live server with two active headless players (random key every 150–350 ms): before, D 47 ms + buffer 23–31 ms; after, **D 43 ms + buffer 16–20 ms**.
   - With ordinary play (fewer input changes), the buffer stays lower.

**Experiment: an input-delay margin** (`delayMarginMs`, a few ms added to auto D so that other players' inputs arrive in time) did not lower total lag. D + buffer was ≈ 57 ms at 0 ms margin, against 61–64 ms at 4–12 ms. The default stays 0.

After both fixes, the live server at 256/256 gives: round trip 39 ms, D 11 ticks = 43 ms, 0 own corrections, other players' corrections ≤ 2 px.

The live page now measures latency directly, per key press:

- **Press → server confirmation received:** a snapshot shows the server applied the input. It measured ≈ 62 ms, which is D plus the trip back.
- **Press → first own frame that shows it:** ≈ 66 ms in the headless probe, whose frames run at about 31 ms on Windows timers. In a 60 Hz browser, expect about D + half a frame ≈ 50 ms, plus the display's own lag.

Measured by the owner in the browser over UDP: press → server confirmation median 69 / p95 77 ms; press → on screen median 51 / p95 60 ms, plus the display's lag.

The owner's verdict after this play: latency "feels much better", UDP is noticeably better than WebSocket, and stacks feel right.

### Stacks and jump rules (owner requests)

The rules after the second play:

- **A player standing on another is attached.** It moves with its carrier sideways and down, so a tower moves with its bottom player, even when the bottom player falls off a ledge while moving sideways. The rider can still walk on top and jump off. Any gap (an own jump, walking off) detaches it.
- **Nobody lifts anybody.** A player with someone standing on them cannot jump. Nor can a player while someone falls toward their head from up to 48 px (`FALL_BLOCK`).
  - A rising player who meets a body above stops rising, and so does one that someone lands on.
  - (An earlier version had the bottom player lift the stack and allowed a toss. The owner meant the opposite, so both were removed.)
- **Assists** (forgiveness, all in `src/sim.js`):
  - **Corner correction:** a head clipping a ledge corner by up to 6 px slides around it. Feet clipping a ledge top by up to 6 px step up onto it.
  - **Jump buffer:** a jump pressed up to 100 ms before landing happens on landing.
  - **Coyote time:** a jump still works up to 80 ms after walking off an edge.
  - The buffer and coyote timers are part of the state and of the snapshot codec, so every screen agrees.

Tests in `test/sim.test.mjs` (60/128/256 Hz where timing matters) cover:

- a tower walking;
- a fall off a ledge sideways;
- no jump with a rider on top;
- no jump into a falling player;
- detaching;
- each assist.

`bench/results.md` was regenerated. The former "lift" scenario is now "hop": P1 jumps on a walking P2. The lift figures quoted in Parts 1–3 were measured with the old rules. The conclusions do not change.

### Is server-only physics a relief for the physics engine?

Partly.

- **A single source of truth removes the hardest problem:** there are never two versions of the world to reconcile. The server's state is final, the client never decides anything, and small numeric drift is harmless because the next snapshot overwrites it.
- **Clients still run the same physics in A4.** Each client simulates the shared present from the scheduled inputs it already has. That is what removes the round trip from the picture: without it, the player would see "server state only" (about one round trip plus a snapshot interval more lag, and hitches under jitter).
  - So the simulation must exist on both sides. It does not have to be bit-exact, but it has to be close, which is easiest with one implementation.
  - Today that is one JavaScript module. With a Rust server, it would be Rust compiled to WebAssembly for the browser.
- **What it saves:** no client-side authority, no anti-cheat on clients, no rollback of irreversible events. The engine can be simple: a fixed-step, integer, pure function, already about 300 lines here.

### Rust and WebAssembly (owner question)

**Effort for the netcode.**

- The simulation is a small pure function and ports easily.
- The server side needs:
  - WebSocket (`tokio-tungstenite`);
  - WebRTC DataChannels (`webrtc-rs` or `str0m`), less mature than `node-datachannel`'s libdatachannel;
  - binary codec and clock sync, which are straightforward.
- The platform (lobby, sessions, UI) stays TypeScript.
- Rough estimate: the room server and simulation in Rust take 2–3× the work of the TypeScript version. A second language comes into the monorepo, CI and the team.

**WebAssembly.**

- A `.wasm` file is compiled bytecode that the page downloads like a script, typically tens to hundreds of kB for a simulation.
- The browser runs it in the same sandbox as JavaScript. It has no more access to the computer than the page itself.
- **No permission or install is needed.** Every current browser supports it, since 2017.
- JavaScript calls it like a function. The per-call overhead is tiny next to a tick.

**Verdict.**

- No latency gain: the simulation takes microseconds per tick, and latency is network plus tick waiting.
- It becomes worth it only with a measured CPU need (many rooms per VM, heavy physics) or to share one Rust simulation between server and browser.
- That decision belongs to task-2. A spike with explicit triggers is task-16.

## Recommendation

**A4 delay-based on an authoritative server, 128 Hz ticks with 64 Hz snapshots, behind a transport-agnostic protocol.**

A3 hybrid is the fallback if the owner finds 67–83 ms of own input lag too heavy. The two share everything except items 2 and 4 below.

1. **Simulation:** one deterministic `step(state, inputs) → state` at a **128 Hz fixed tick**, with integer or fixed-point math and no implementation-approximated `Math` in the rules.
   - Physics constants are defined per second. The tick rate is part of `simVersion`, and levels are tuned at that rate.
   - It runs unchanged on the server, the client, in tests and in replays.
   - Measured: about 1% of one core per room for 8 players.
2. **Inputs:** each input is **scheduled for tick t + D**. The inputs of the ticks in one display frame go out in one message, sent at once.
   - D is adaptive per client: **auto ≈ RTT + 1 tick**, never below the trip to the server, and **capped at 100 ms**. Players may choose a lower D in settings.
   - The server applies inputs at their scheduled tick. A missing input repeats the last one for at most 100 ms, then idles the player.
   - Clock sync aligns every client to the server's tick timeline.
3. **Snapshots:** **64 Hz** (every second tick), binary, exact state (no quantization). Each carries per-player acks, each player's last input, and **all already-received future (scheduled) inputs**. A full keyframe is sent on (re)connect.
   - Over TCP: delta against the previous snapshot.
   - Over UDP: delta against the last acknowledged snapshot.
4. **Client:**
   - Every tick, re-simulate the whole world from the last snapshot to the present tick, using all known scheduled inputs. An unknown input repeats the player's last one.
   - **Draw that present state**, with correction smoothing. There is no interpolation buffer.
   - **Adaptive smoothing buffer:** draw up to a few ticks behind the present (cap 50 ms) only while other players' inputs arrive late and were guessed wrong. It is usually 0–10 ms.
   - **Interpolate between ticks** when drawing, so screen refresh and tick rate never beat against each other.
   - Every tunable is a config value with an env override, sent by the server to clients.
   - Freeze prediction and show "reconnecting" after 250 ms without snapshots.
   - A client whose simulation version differs from the server's draws interpolation only (mode "none"), which is degraded but never broken.
5. **Transport:** the protocol is transport-agnostic, with ports and adapters per ADR-0014.
   - **WebSocket ships first:** it works everywhere, including Cloud Run.
   - A **UDP adapter**, preferably WebRTC DataChannel via `node-datachannel`, is the planned upgrade for loss resilience, and A4 benefits most from it. It requires a Compute Engine VM, ideally started on demand (see "Hosting implications"). When it comes is an open question for the owner and an input to task-3.

### Bandwidth and cost

Measured with 8 players all moving, 60 s, header overhead included:

| Snapshots | Down per client | Up per client | Room egress |
|---|---|---|---|
| **128 Hz tick, 64 Hz snapshots, TCP delta, A4** (RTT 30 ms) | **13.2 kB/s** | ≈ 5 kB/s batched per frame (11.0 kB/s per tick as prototyped) | **106 kB/s ≈ 380 MB/h** |
| 60 Hz, TCP delta, A4 (scheduled inputs relayed) | 12.0 kB/s | 5.2 kB/s | 96 kB/s ≈ 345 MB/h |
| 60 Hz, TCP delta, A3 | 8.5 kB/s | 5.2 kB/s | 68 kB/s ≈ 245 MB/h |
| 30 Hz, TCP delta | 4.3 kB/s | 5.2 kB/s | 34 kB/s |
| 20 Hz, TCP delta | 2.9 kB/s | 5.2 kB/s | 23 kB/s |
| 60 Hz, UDP full (prototype) | 15.4 kB/s | 5.3 kB/s | 123 kB/s |
| 60 Hz JSON (reference only) | 78 kB/s | – | 625 kB/s |

Egress pricing is Google Cloud Premium tier to Europe: $0.12/GiB after 1 GiB free per month. This is partly verified; the `europe-central2` row was not confirmed. Ingress is free.

| Usage | Binary delta | 60 Hz JSON |
|---|---|---|
| Occasional: 20 room-hours/month | A4 128/64 Hz 7.6 GB → **≈ $0.79** (A4 60 Hz 6.9 GB → ≈ $0.71; A3 4.9 GB → ≈ $0.47) | 45 GB → ≈ $5.3 |
| Busy: 60 room-hours/month | A4 128/64 Hz 22.8 GB → **≈ $2.6** (A4 60 Hz 20.7 GB → ≈ $2.4; A3 14.7 GB → ≈ $1.6) | 135 GB → ≈ $16 |

128 Hz ticks with 64 Hz snapshots fit the budget as comfortably as 60 Hz at the owner's expected usage, **provided snapshots are binary**. 128 Hz snapshots would double egress for no latency gain. JSON state sync is not allowed on the game channel.

### Reconnect and moving a room between server versions

The whole room is one small snapshot: 61 bytes measured for 2 players and a crate, about 180 bytes for 8 players, and a few KB for real levels. It is versioned and evolves by expand/contract (live-compatibility rule 6).

- **Reconnect.** A session token gives the seat back.
  - The server repeats an absent player's last input for 100 ms, then idles the body, which stays in the world so others can still stand on it.
  - On return the player gets a full keyframe and prediction resumes.
  - Measured: a 2 s drop while pushing produced a 19.5 px correction on return, with the client frozen while away.
- **Safe-point migration to N+1** (between levels or rounds).
  - The snapshot is tiny and has no physics in flight, so N+1 can load it even if the rules changed.
  - Clients reconnect behind a "loading next level" screen.
  - A client whose bundle has a different `simVersion` plays in interpolation-only mode until it reloads at the next safe point.
- **Mid-level move** (for example an emergency drain deadline): allowed only when N and N+1 share a `simVersion`.
  - The prototype moved a room mid-push with a 300 ms handover; the tick continued and the largest correction was 16.5 px.

### What the prototype validated and what it did not

**Validated:**

- Feel and contact correctness of five client modes (none, A1, A2, A3, A4 with several delays) at 0, 50, 100 and 150 ms, for stacking, carrying, lifting and co-op pushing.
- A deterministic integer simulation, with tests for determinism, purity, a no-overlap invariant and the push/stack rules.
- Exact binary snapshots, with round-trip tests.
- Bandwidth and CPU for 8 players, at 60, 64, 128 and 256 Hz.
- Own lag versus tick rate and server distance, and smoothness under jitter ("server state only", A3, A4).
- TCP versus UDP behaviour under *modelled* loss.
- Reconnect and snapshot migration.

**Not validated:**

- Real sockets and real UDP in a browser.
- Clock sync.
- Real-world loss patterns.
- Play across separate machines.

### Starting hypothesis versus result

The hypothesis was "prediction only for the local player, interpolation for others".

- **Prediction only for the local player:** refuted. It breaks every contact.
- **Interpolation for others:** works (A3), once contacts are glued and prediction covers the whole world. But A4 shows it is not needed: with input delay ≈ RTT, every client knows everyone's inputs in time and draws the shared present instead.
- **Authoritative server, fixed tick, shared deterministic simulation:** confirmed.

## Open questions for the owner

1. **Play revision 4 on the live server** (task-14, `prototypes/netcode/README.md` → "Live test on a real server") from two computers, over both WebSocket and UDP. Does **input delay auto** (128 Hz, 64 Hz snapshots) feel acceptable for jumping and stacking? Compare it with Remote Play.
   - Compare **"server state, smoothed"**: smooth too, but 20–70 ms more own lag.
   - If the lag still feels heavy, compare **hybrid**. The choice is A4 (consistent world, own lag ≈ round trip) or A3 (instant own input, others in the past, glued).
2. **Server distance:** measured about 39 ms from the owner's PC to the Warsaw VM. If play feels slow, player-hosted rooms (task-15) or a region review in task-3 are the next steps.
3. **Transport:**
   - Ship WebSocket first and add a UDP adapter later?
   - Or do UDP from the start? That forces game rooms onto a Compute Engine VM started on demand: about $0.70/month at 20 room-hours, about $11 if left on, plus a cold start.
   - Should I build a **real** browser↔server WebRTC DataChannel spike now (new task)? It proves `node-datachannel` and the connection setup on Windows and Linux, not latency: on localhost both transports are about 0 ms.
4. Delete or archive the prototype once ADR-0005 is decided?

## Notes for later tasks

- **task-2 (stack):**
  - The server framework must allow whole-world re-simulation from exact state, a custom binary codec, and swappable transports.
  - Colyseus 0.18 (MIT, active) ships a `Predict` API whose documented model is A1. Verify whether it allows A4 (scheduled inputs relayed with snapshots) or A3, or choose a custom server.
  - geckos.io (WebRTC for Node) had its last release on 2026-03-27.
- **task-3 (runtime):**
  - All players of a room must reach one process.
  - Room egress is about 380 MB/h with A4 at 128 Hz ticks and 64 Hz snapshots (345 MB/h at 60 Hz; 245 MB/h with A3).
  - A game room needs about 1% of one core at 128 Hz.
  - A UDP transport needs a Compute Engine VM, not Cloud Run. Compare a VM started on demand for game rooms (Cloud Run for the rest) against Cloud Run with WebSocket only.

## Sources

All accessed 2026-12-05.

- Gabriel Gambetta, *Fast-Paced Multiplayer*, parts I–IV:
  - https://www.gabrielgambetta.com/client-server-game-architecture.html
  - https://www.gabrielgambetta.com/client-side-prediction-server-reconciliation.html
  - https://www.gabrielgambetta.com/entity-interpolation.html
  - https://www.gabrielgambetta.com/lag-compensation.html
- Valve, *Source Multiplayer Networking* (tick 66, `cl_updaterate` 20, `cl_interp` 0.1, delta compression): https://developer.valvesoftware.com/wiki/Source_Multiplayer_Networking (read via Wayback)
- Glenn Fiedler, Gaffer On Games:
  - https://gafferongames.com/post/deterministic_lockstep/
  - https://gafferongames.com/post/snapshot_interpolation/
  - https://gafferongames.com/post/snapshot_compression/
  - https://gafferongames.com/post/state_synchronization/
  - https://gafferongames.com/post/fix_your_timestep/
  - https://gafferongames.com/post/udp_vs_tcp/
- Jared Cone, *It IS Rocket Science!*, GDC 2018: https://www.gdcvault.com/play/1024972/ (slides: https://media.gdcvault.com/gdc2018/presentations/Cone_Jared_It_Is_Rocket.pdf)
- Timothy Ford, *Overwatch Gameplay Architecture and Netcode*, GDC 2017: https://gdcvault.com/play/1024001 (its prediction details are **unverified**)
- GGPO: https://www.ggpo.net/, https://github.com/pond3r/ggpo
- NetplayJS: https://github.com/rameshvarun/netplayjs
- Photon Quantum: https://doc.photonengine.com/quantum/v3/concepts-and-patterns/server-client-role
- ECMA-262: https://tc39.es/ecma262/
- MDN `createDataChannel`: https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/createDataChannel
- TURN share (**unverified**): https://webrtchacks.com/usage-stats/, https://medium.com/@fippo/what-kind-of-turn-server-is-being-used-d67dbfc2ff5d
- Google STUN (undocumented, no SLA): https://groups.google.com/g/discuss-webrtc/c/0E_B-ijPZiU
- WebTransport:
  - https://developer.mozilla.org/en-US/docs/Web/API/WebTransport
  - https://github.com/Fyrd/caniuse/blob/main/features-json/webtransport.json
- HTTP/3 on Google Cloud Load Balancing and CDN: https://cloud.google.com/blog/products/networking/cloud-cdn-and-load-balancing-support-http3
- Cloud Run WebSockets: https://cloud.google.com/run/docs/triggering/websockets
- Cloud Run pricing: https://cloud.google.com/run/pricing
- Network pricing: https://cloud.google.com/vpc/network-pricing
- Colyseus:
  - https://github.com/colyseus/colyseus
  - https://docs.colyseus.io/room
  - https://docs.colyseus.io/state
  - https://docs.colyseus.io/netcode/client-prediction
- geckos.io: https://github.com/geckosio/geckos.io
- Cloud Run what-is and container contract (no UDP or QUIC listed):
  - https://cloud.google.com/run/docs/overview/what-is-cloud-run
  - https://cloud.google.com/run/docs/container-contract
- Compute Engine:
  - always-free tier: https://cloud.google.com/free/docs/free-cloud-features
  - VM pricing: https://cloud.google.com/compute/vm-instance-pricing
  - disk pricing: https://cloud.google.com/compute/disks-image-pricing
  - external IP pricing: https://cloud.google.com/vpc/pricing-announce-external-ips
  - firewalls: https://cloud.google.com/vpc/docs/firewalls
  - network load balancer (TCP/UDP): https://cloud.google.com/load-balancing/docs/network/networklb-backend-service
  - e2-micro price (secondary, **unverified**): https://gcloud-compute.com/e2-micro.html
- WebRTC and WebTransport server libraries:
  - https://www.npmjs.com/package/node-datachannel
  - https://github.com/paullouisageneau/libdatachannel
  - https://github.com/shinyoshiaki/werift-webrtc
  - https://www.npmjs.com/package/@fails-components/webtransport
  - https://raw.githubusercontent.com/nodejs/node/main/doc/api/quic.md
  - https://github.com/oven-sh/bun/issues/13656
- WebTransport spec (`serverCertificateHashes`: ECDSA, ≤ 2 weeks validity): https://www.w3.org/TR/webtransport/
- TCP:
  - RFC 6298 (RTO): https://www.rfc-editor.org/rfc/rfc6298
  - RFC 5681 (fast retransmit): https://www.rfc-editor.org/rfc/rfc5681
  - RFC 8985 (RACK-TLP): https://www.rfc-editor.org/rfc/rfc8985
  - Linux `TCP_RTO_MIN`: https://github.com/torvalds/linux/blob/master/include/net/tcp.h
  - `ws` sets no-delay: https://github.com/websockets/ws/blob/master/lib/websocket.js
- Packet-format RFCs for overhead estimates:
  - QUIC: https://www.rfc-editor.org/rfc/rfc9000
  - DATAGRAM frames: https://www.rfc-editor.org/rfc/rfc9221
  - HTTP Datagrams: https://www.rfc-editor.org/rfc/rfc9297
  - SCTP: https://www.rfc-editor.org/rfc/rfc4960
  - DTLS: https://www.rfc-editor.org/rfc/rfc6347
- Residential packet loss (no hard figure, **unverified**): https://www.fcc.gov/reports-research/reports/measuring-broadband-america/measuring-fixed-broadband-eleventh-report
- WonderNetwork:
  - https://wondernetwork.com/pings/Kyiv
  - https://wondernetwork.com/pings/Kyiv/Warsaw
  - https://wondernetwork.com/pings/Kyiv/Frankfurt
