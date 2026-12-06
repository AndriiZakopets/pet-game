---
id: task-71
title: Write the game's bounded input codec and delta snapshot codec within the wire budget
status: To Do
phase: D
labels: [game, netcode, performance, budget]
dependencies: [task-68]
created: 2026-12-06
---

## Goal

The game's network messages are as small as the state allows. Write the bounded binary input codec and the exact, quantized delta snapshot codec the `sync-realtime` kit requires, and measure egress against the budget: at most 0.5 GB per 8-player room-hour.

## Context

- `docs/standards/engineering.md` → Netcode (wire size is a requirement; compact binary, quantized, delta against the last acknowledged state, nothing the client cannot use; budget 0.5 GB per 8-player room-hour)
- `docs/adr/0005-netcode-model.md` → Snapshots (every tick by default, acks, relayed scheduled inputs, keyframe on reconnect)
- `docs/adr/0017-platform-room-runtime.md` → `sync-realtime` (the game supplies the codecs)
- `docs/standards/live-compatibility.md` rule 2 (N-1)

## Deliverables

- Input codec: one message per display frame, bit-packed actions, bounded size, bounds-checked decode
- Snapshot codec: keyframe and delta forms over the game state (bodies, assist timers, the shared camera; later mechanics extend it), quantized where exactness allows, field-presence bitmaps; camera fields quantized, sent in deltas only when they change, and counted in the egress test
- fast-check fuzzing of both decoders with random and hostile bytes; `decode(encode(x)) = x` properties
- Egress test: an 8-bot, 60-second scripted run in a test level, bytes counted per channel and extrapolated to a room-hour; result printed in CI and asserted ≤ 0.5 GB
- README section: how a mechanic adds fields without breaking N-1

## Acceptance criteria

- [ ] WHEN any byte string is decoded THE SYSTEM SHALL return a valid message or a typed error, never throw or allocate unbounded memory (fuzz test).
- [ ] WHEN 8 bots play the scripted run at 256/256 THE SYSTEM SHALL measure at most 0.5 GB per room-hour (CI output in Notes).
- [ ] Snapshot fixtures of this version are captured for the N-1 suite (task-59).
- [ ] A PR that grows bytes per tick fails the egress test or states the growth (CI prints the delta against `main`).

## Notes

- Mechanic tasks 70 and 72–75 add their state to this codec and rerun the egress test.
- If task-12's `sync-realtime` measured a different baseline, record both numbers.
