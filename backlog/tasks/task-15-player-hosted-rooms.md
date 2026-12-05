---
id: task-15
title: Experiment with player-hosted rooms (host runs the room in the browser)
status: To Do
phase: A
labels: [research, prototype]
dependencies: [task-14]
created: 2026-12-05
---

## Goal

The owner wants to test a concept in which the player who creates a game becomes the host, and the room's simulation and networking run in that player's browser. Other players connect to the host directly over WebRTC. If all players are in Ukraine, traffic would not go through Warsaw, which might lower latency. Measure whether it does, and what it costs in reliability and fairness, against the server-hosted model of ADR-0005.

## Context

- `docs/research/001-netcode-architecture.md` → option D (host / peer-to-peer) and "Server distance"
- `docs/adr/0005-netcode-model.md`
- task-14 (live server results to compare against)
- `docs/standards/security-privacy.md` (server authority), `docs/standards/live-compatibility.md`

## Deliverables

- A prototype in `prototypes/netcode/` where one browser runs `Server` (the same code) and peers connect over WebRTC DataChannels, using the live server only for signaling.
- A section in the research report with measurements: player-to-player round trip in Ukraine versus to Warsaw, how often a direct connection fails (NAT; whether a TURN relay is needed and what it costs), host advantage, and what happens when the host leaves.
- If the result changes the recommendation, an update to ADR-0005 (or a new Proposed ADR).

## Acceptance criteria

- [ ] Two or more players on different home networks play a host-run room; the round trip between them is recorded next to the round trip to Warsaw.
- [ ] Connection success rate without TURN is recorded; if TURN is needed, its monthly cost is estimated.
- [ ] Report states the effect on server authority (cheating among friends), the host's 0 ms advantage, and host-leaves behaviour (migration or game over).
- [ ] Owner's verdict recorded.

## Notes

- Known trade-offs before measuring:
  - the host plays with no lag, everyone else with theirs;
  - the room dies or migrates when the host leaves or their PC sleeps;
  - authority sits with a player;
  - some NATs (mobile, CGNAT) need a TURN relay, which brings a server back;
  - the host's upload carries every snapshot (about 60 kB/s per peer at the accepted 256/256 with full snapshots).
- The platform's "server is authoritative" rule would need an explicit exception for this mode, so this is research only until an ADR says otherwise.
