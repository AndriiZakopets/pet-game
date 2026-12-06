---
id: task-62
title: Write the first game's design document with the owner
status: To Do
phase: D
labels: [game, design, owner-decision]
dependencies: []
created: 2026-12-06
---

## Goal

Before engine and mechanics code, fix what the co-op puzzle platformer is: core loop, player count and how levels scale with it, camera, fail and respawn rules, the mechanics list for v1, level count and progression, and what "done for launch" means. The agent drafts options with a recommendation; the owner decides. Content must be original (AGENTS.md → Conventions): it may share genre and mechanics with existing co-op platformers but not their names, characters, art, audio or levels.

## Context

- `docs/VISION.md` (first game, ~8 players, non-goals; References: the mechanics reference)
- `docs/adr/0005-netcode-model.md` (256 Hz, levels tuned at that rate)
- `docs/research/001-netcode-architecture.md` → "Stacks and jump rules" (attached riders, no lifting, assists)
- `docs/research/013-platform-room-runtime.md` → section 6 (working name `skyline`)
- `docs/standards/accessibility.md` → Games baseline

## Deliverables

- `docs/games/skyline/design.md` (living document; renamed with the game in task-63): pillars, core loop, mechanics v1 with one-line rules each, camera, respawn, player-count scaling, level progression, launch scope, out of scope
- Owner's answers recorded in the document's "Owner decisions" section with dates
- A `docs/games/` entry in the AGENTS.md map
- New backlog tasks for any mechanic or system the owner adds beyond this backlog

## Acceptance criteria

- [ ] The document answers, each with the owner's decision: camera model for 2–8 players; how levels adapt to player count; what happens when a player falls out of the level; who can restart a level; how many levels ship at launch; whether players can pass the key.
- [ ] Every mechanic in tasks 68–75 has a rule in the document, and every rule maps to a task.
- [ ] The document states the originality rule and lists no names, characters or level layouts from existing games.

## Notes

- No code dependency: this task can run while task-12 is in progress.

Recommendations to put to the owner (decided by agent (2026-12-06), owner to confirm):

- Camera: superseded by the owner's decision below. Still open for the document: how the shared camera moves (follow the group, scroll, or zoom out within a maximum) and what happens when players pull in opposite directions.
- Scaling: each level declares `minPlayers`/`maxPlayers` and may scale requirements by player count (for example a crate needing `ceil(n/2)` pushers); launch levels target 2–4 players and stay solvable up to 8.
- Falling out: only that player respawns at the level's last respawn point (or spawn) after a short delay; no lives, no score loss.
- Restart: the host can restart the level; any player can respawn themselves.
- Launch scope: about 12 levels in three groups that introduce mechanics one at a time.
- The key is carried by one player at a time and passed on by touch, dropped where its carrier falls out.

**Owner decision (2026-12-06), camera:**

- One **shared camera**: every player sees the same view, the same as the server.
- The camera is part of the engine and of the **authoritative state**: the simulation steps it each tick, and it is in the snapshot, not derived on each client from player positions.
- Players **cannot leave the camera's bounds**.
- Mechanics are modelled on the reference product in `docs/VISION.md` → References; `design.md` points to that section and names no existing game (criterion 3). Our name, art, audio and levels stay original.
- Engine work: task-68 (camera in the core, players held at its bounds), task-71 (camera in the snapshot codec), task-77 (the client only draws it).
