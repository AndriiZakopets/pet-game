---
id: task-80
title: Add the game audio engine with a visual cue for every important sound
status: To Do
phase: D
labels: [game, client, audio, a11y]
dependencies: [task-77, task-44]
created: 2026-12-06
---

## Goal

Game events (jump, land, push, plate pressed, gate opens, key picked up, door unlocked, respawn, level complete) produce sounds through a small audio port, mixed by the platform's volume and mute settings, and every important sound has a visual cue too.

## Context

- `docs/standards/accessibility.md` → Games baseline 5
- task-44 (master volume and mute), task-64 (audio direction)
- `docs/adr/0005-netcode-model.md` (client re-simulation: cues must not fire twice on corrections)

## Deliverables

- Pure cue derivation `(previousState, state) → cue events`, deduplicated across re-simulation by tick and entity
- Audio port with a Web Audio adapter (unlocked on first input) and a silent adapter for tests
- A visual cue for each important sound (within the 3-per-second flash limit)
- Placeholder sounds until task-81

## Acceptance criteria

- [ ] WHEN the client re-simulates after a correction THE SYSTEM SHALL not play the same cue twice for the same tick and entity (test).
- [ ] WHEN the player mutes THE SYSTEM SHALL play no sound, and every important event SHALL still show its visual cue (test: every important sound has a visual entry in the cue table).
- [ ] Volume follows the platform setting immediately.

## Notes

- Final sounds land in task-81; placeholders must already respect the cue table so task-81 only swaps files.
