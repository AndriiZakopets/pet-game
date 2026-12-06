---
id: task-54
title: Polish reconnect and resume, and let a second tab take the seat over
status: To Do
phase: C
labels: [platform, rooms, live-compat, a11y]
dependencies: [task-48]
created: 2026-12-06
---

## Goal

A network blip, a laptop lid or Cloud Run's 60-minute connection cut costs a player a short "reconnecting…" and nothing else. Make the resume path of ADR-0017 robust in every room state (Lobby, Starting, InGame, Intermission, Ended), and handle a second tab with the same browser identity by moving the seat to it and telling the old tab.

## Context

- `docs/adr/0017-platform-room-runtime.md` → Reconnect (backoff 250 ms–5 s, `resume { code, playerId, identityToken, lastSeq }`), identity (second tab takes the seat over)
- `docs/adr/0005-netcode-model.md` → Client (freeze and show "reconnecting" after 250 ms without snapshots; keyframe on reconnect)
- `docs/standards/live-compatibility.md` rule 5

## Deliverables

- Client reconnect state machine as a pure module (backoff with jitter, give up after the seat hold, then offer recovery)
- Reconnecting overlay (HTML) with live-region announcement; game input disabled while reconnecting
- Server: `resume` handled in every state; `lastSeq` replay for `control` messages or a fresh room view
- Takeover: the newest connection with the same `playerId` wins; the old tab shows "the game is open in another tab" with "play here instead"
- Tests: property tests of the backoff module; integration test that cuts the socket in each room state; e2e with two tabs

## Acceptance criteria

- [ ] WHEN the connection drops in any room state THE SYSTEM SHALL show "reconnecting…" within 250 ms of detecting it (socket close, or no message for 250 ms: in game no snapshot, in Lobby and other states no reply to the `control` heartbeat sent every 100 ms (decided by agent (2026-12-06), owner to confirm)) and resume the same seat after the network returns, with no member noticing more than an "away" mark.
- [ ] WHEN a second tab with the same browser identity joins the room THE SYSTEM SHALL move the seat to it and show the old tab a localized notice with a "play here instead" button.
- [ ] WHEN Cloud Run cuts the connection at 60 minutes THE SYSTEM SHALL resume in under 1 s (staging run recorded in Notes).
- [ ] Reconnect counts are logged and exposed as the "reconnects" metric (engineering → Observability).

## Notes

- If resume keeps failing, the client asks the server to recover the room (task-56).
