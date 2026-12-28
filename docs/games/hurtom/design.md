# First game: design document (MVP demo)

The game is **Гуртом** (uk) / **Hurtom** (en), id `hurtom` ([Name](#name)). This is the **short document for the demo**: one level that friends play together in production ([#260](https://github.com/AndriiZakopets/pet-game/issues/260)). The full document stays open in [#60](https://github.com/AndriiZakopets/pet-game/issues/60); "After the MVP" lists what the demo leaves to it. Terms are in the [glossary](../../GLOSSARY.md#first-game).

Serves: the engine tasks [#64](https://github.com/AndriiZakopets/pet-game/issues/64)–[#70](https://github.com/AndriiZakopets/pet-game/issues/70) and [#73](https://github.com/AndriiZakopets/pet-game/issues/73), and the demo level [#263](https://github.com/AndriiZakopets/pet-game/issues/263).

## Originality

The genre and the mechanics come from the references in [VISION → References](../../VISION.md#references); the rules below are our own wording. The game's name, art, audio and levels are original: no names, characters, layouts or assets of an existing game, here or in the repository ([AGENTS.md → Conventions](../../../AGENTS.md#conventions)).

## Name

The owner chose **Гуртом** (uk) / **Hurtom** (en) on 2026-12-12 from the shortlist in [#61](https://github.com/AndriiZakopets/pet-game/issues/61). It means "together, all at once" and says the pillar below. The stable id is `hurtom` (lowercase ASCII: packages `@pet-game/hurtom-*`, folders `games/hurtom` and `docs/games/hurtom`, later the manifest id and URLs). The title lives only in message keys, one per locale ([i18n.md](../../standards/i18n.md)), so the English form can change without touching the id.

Conflict check (2026-12-12, details in the issue): no game or app with the name on Steam, itch.io or the App Store, and no mark in the games classes (9, 41) in the WIPO Global Brand Database, which holds the EU, US and Ukrainian records. The Ukrainian register holds four figurative marks "gurtom" of private holders in classes 35, 36, 38 and 42, among them № 397281 (SaaS, computer platforms, internet chat; registered 2026-11-25). The owner accepted that risk: this is a game for friends, it takes no trademark of its own, and a demand to rename would cost a message-key change and a new display name, not a new id.

## Pillars

- **Together or not at all.** Every obstacle needs more than one body, and the level ends only when everyone has arrived.
- **Cheap mistakes, readable at a glance.** A fall costs a second; the world is simple flat shapes, so eight players stay readable.

## Core loop

2–8 players spawn together, read the level, work out who stands, who holds and who climbs, get everyone past the gate and into the exit. Finishing ends the game with the time and the respawn count; a rematch plays the level again. The demo has no key, so the escort loop of the full game (key, locked door, exit) is not in it.

## Rules

Numbers marked *tuned* are set in the task that builds the rule; constants live per second in one table ([#66](https://github.com/AndriiZakopets/pet-game/issues/66)).

### Players and input

- 2–8 seats (`players: { min: 2, max: 8 }`); the demo level needs two.
- Input actions: `left`, `right`, `jump`. (`interact` exists in the engine's input set but the demo does not use it.)
- Every body has the same size and a colour from a fixed eight-colour palette by seat; colour is the only cue (see [After the MVP](#after-the-mvp)). Your own body is marked on your screen so you can find it among eight.
- Simple coloured shapes, no sound.

### Movement and jump

- Fixed 256 Hz tick ([ADR-0005](../../adr/0005-netcode-model.md)); run with acceleration and friction, variable jump height (releasing early cuts the jump), gravity with a terminal speed (*tuned*).
- Starting values ([#66](https://github.com/AndriiZakopets/pet-game/issues/66), `games/hurtom/core/src/tuning.ts`; owner to confirm in play): run 180 px/s, reached in about 0.08 s on the ground; gravity 1,800 px/s²; terminal fall 720 px/s; jump 540 px/s, an 81 px apex; a tap jumps about 11 px. With the 6 px step-up, one jump lands on a ledge up to 87 px above the feet, and up to 111 px from a carrier's head (see the ledge in the demo level).
- Assists, with the values the owner approved in play ([research 001 → Stacks and jump rules](../../research/001-netcode-architecture.md#stacks-and-jump-rules-owner-requests)): corner correction and step-up up to 6 px, jump buffer 100 ms, coyote time 80 ms.
- No two bodies overlap; players are solid to each other.

### Stacking

- A player standing on another is a **rider**; it moves with its **carrier** sideways and down, so a tower moves with its bottom player. Any gap (a jump, walking off) detaches it.
- Nobody lifts anybody: a carrier with a rider on top cannot jump, and nobody can jump into a player falling toward their head from up to 48 px (`FALL_BLOCK`). A rising player stops under a body above.
- A rider can walk on the carrier's head and jump off it; that is how a short player reaches a high ledge.
- Built in [#67](https://github.com/AndriiZakopets/pet-game/issues/67) (`games/hurtom/core/src/movement.ts`); step-up and corner correction never move a body into another body. The details the agent decided are under [Decided by the agent](#decided-by-the-agent-owner-to-confirm).

### Button and gate

- A **button** is held down while a player stands on it and released when nobody does. (It is the glossary's *plate*; the demo has no toggle.)
- A **gate** is a solid body linked to one or more buttons. It is open while **any** linked button is held and closes when none is. It opens and closes over a short time (*tuned*) and never crushes: a closing gate that meets a body stops and waits.
- A held button therefore pins its holder, and the level makes use of that: buttons stand on both sides of the gate, so each holder can follow once another player holds the other button (see the level).
- Built in [#70](https://github.com/AndriiZakopets/pet-game/issues/70) (`games/hurtom/core/src/objects.ts`): in the level format the demo's button is a `plate` that links its gate; the core also has the toggle `button` (pressed with `interact`) for later levels. A gate opens and closes in 500 ms, its bottom edge moving while its top stays put. The details the agent decided are under [Decided by the agent](#decided-by-the-agent-owner-to-confirm).

### Win

- The level is complete when **every seated player** stands in the exit zone on the same tick.
- A vacated seat (after the 60 s seat hold, or a leave) stops counting and its body is removed; a disconnected player inside the hold still counts, and their body idles where it stands so others can still stand on it.

### Falling out, respawn and restart

- A player who falls below the level's bottom **respawns**: after about 1 s, at the level's respawn point that is inside the camera's view and nearest the camera's centre (ties go to the lower x). A level must have a respawn point in view at every camera position; the level compiler checks it ([#65](https://github.com/AndriiZakopets/pet-game/issues/65)). If the point is taken, the player waits until it is free. The start area's spawn points double as respawn points.
- Only that player respawns. No lives, no score loss; the results show the respawn count.
- Only the **host** can restart the level; it resets everyone. A player cannot respawn themselves.
- Built in [#73](https://github.com/AndriiZakopets/pet-game/issues/73) (`games/hurtom/core/src/sim.ts`, README → Level flow): the wait is 1 s, and a fallen player leaves play at once, so nobody stands on them. The details the agent decided are under [Decided by the agent](#decided-by-the-agent-owner-to-confirm).

### Camera

- One **shared camera**, the same on the server and every screen. It is part of the authoritative state and the snapshot (owner decision, [#60](https://github.com/AndriiZakopets/pet-game/issues/60); built in [#66](https://github.com/AndriiZakopets/pet-game/issues/66)).
- It moves horizontally only; levels are as high as the view. It follows the mean x of the players' bodies, at a capped speed (360 px/s, twice the run speed), clamped to the level's ends.
- Players cannot leave its view: a player at an edge is held at the bound.
- **The camera never pushes a player.** It goes only as far as keeps every body in view, so a player at one edge holds it, and the others are held at the opposite edge until that player moves. Hence, while players are held at both edges, the camera holds still, and it never pushes anyone into a solid tile.

## Demo level

About two screens wide and one high; the same layout for 2 to 8 players, no count-based scaling. The gate needs one holder at a time, and a lone player cannot finish.

1. **Start:** a flat floor on the left with eight spawn points.
2. **Pit:** a gap one jump wide. Falling in respawns the player.
3. **Gate:** past the pit, on the floor, a door as high as the view, so nothing can jump over it. It closes the way to the exit side.
4. **Ledge:** a shelf on the near side of the gate, holding **button 1**. Its top is out of reach of one jump from the floor but within one jump from a carrier's head: 88 to 111 px above the floor with the starting values (one jump reaches 87 px with the step-up, 111 px from a carrier's head; [#66](https://github.com/AndriiZakopets/pet-game/issues/66)). On the 16 px grid that is a top 96 px (6 tiles) above the floor. A player on it can step off toward the floor on the near side.
5. **Button 2:** on the floor just beyond the gate.
6. **Exit:** at the far right, one exit zone big enough for eight bodies.

With two players, A and B:

1. Both jump the pit.
2. A stands on the floor beside the ledge. B jumps onto A's head, then jumps from there onto the ledge. A does not jump, and B is no longer a rider once it has left A's head.
3. B stands on button 1, so the gate opens.
4. A walks away from the ledge, through the gate, and stands on button 2. The gate stays open while either button is held.
5. B steps off the ledge, lands on the floor and walks through the gate; both walk to the exit.

A lone player cannot reach button 1, which needs a carrier, and button 2 is beyond a closed gate. With eight players it is the same in parallel: one holds button 1 while the others pass, one holds button 2 while the holder of button 1 comes down and follows. Solution replays for 2 and 8 players are [#263](https://github.com/AndriiZakopets/pet-game/issues/263).

Built in [#263](https://github.com/AndriiZakopets/pet-game/issues/263) as the level `demo` (`games/hurtom/levels/maps/demo.tmj`): 66 × 18 tiles, two views plus the side walls. From the left, in pixels: spawn points from 24 to 248; the pit from 336 to 400; a respawn point at 416; the shelf, 5 tiles wide and one thick, from 528 to 608 with its top 96 px above the floor, which leaves 80 px of floor under it to walk through; button 1 on the shelf from 540 to 572; a respawn point at 560, on the floor under the shelf; the gate from 704 to 720; button 2 from 744 to 768; the exit from 832 to the wall at 1040, 64 px high, room for eight side by side. The sketch, one character per tile (`B` a button, `|` the gate, `S` a spawn point, `r` a respawn point, `E` the exit):

```text
#...........................................|....................#
#...........................................|....................#
#................................BBB........|....................#
#................................#####......|....................#
#...........................................|....................#
#...........................................|.......EEEEEEEEEEEEE#
#...........................................|.......EEEEEEEEEEEEE#
#...........................................|.......EEEEEEEEEEEEE#
#.S.S.S.S.S.S.S.S.........r........r........|.BB....EEEEEEEEEEEEE#
#####################....#########################################
```

(Rows 0 to 7, empty but for the gate, are left out; a button or a spawn point is drawn in the tiles it touches.) The solution replays (`games/hurtom/core/replays/demo-*.json`) and the level's tests (`games/hurtom/core/src/levels/demo.test.ts`) check that the level is finished by 2 and by 8 players (the two-player run still finishes in at least 95 of 100 tries with each press up to 39 ms early or late), that one player alone cannot finish it, and that a group that gets stuck can still finish it without a restart: a player left behind the closed gate, everyone through but one, a fall into the pit after the others passed (the player respawns before the gate and is let in through button 2), seven players queued at the gate over the respawn point (the fallen player respawns once the queue moves up), the holder of button 1 and a player at the far edge of the view, a tower walked under the shelf. The holder of button 1 cannot run through the closing gate: from the shelf to the gate takes longer than the gate takes to close to a body's height, so button 2 is needed. Every respawn point is left of the gate, so a fall never takes a player past it: a player who falls while the other waits at the gate, or the holder of button 1 who jumps into the pit, comes back on the near side and the gate stays shut.

What the layout cannot make finishable: one player left alone in the level (the others left and their seats were vacated) cannot open the gate, and neither can the host's restart; while fewer players hold a seat than the game's minimum (two), the game frame says more players are needed and points to the invite link ([#301](https://github.com/AndriiZakopets/pet-game/issues/301)). A body that stands still on the respawn point the camera picks (a disconnected player inside the seat hold, say) keeps a fallen player waiting until it moves or its seat is vacated (the rule of [#73](https://github.com/AndriiZakopets/pet-game/issues/73)); the start area's spawn points are respawn points, and players wait there at the start.

## Owner decisions

Recorded on [#260](https://github.com/AndriiZakopets/pet-game/issues/260) (2026-12-12).

| Date | Decision |
|---|---|
| 2026-12-12 | The MVP is a demo of one level, up to 8 players, simple coloured shapes, no sound. |
| 2026-12-12 | Mechanics: movement, jump, stacking (riders, no lifting), a button and a gate. All players at the exit wins; a fallen player respawns. |
| 2026-12-12 | Gate: two buttons, one gate, open while either is held. |
| 2026-12-12 | Camera: follows the players horizontally; players cannot leave its view. |
| 2026-12-12 | Restart: the host only. Minimum players: 2. |
| 2026-12-12 | Players differ by colour only in the MVP (a departure from the accessibility baseline, below). |
| 2026-12-12 | The demo level outline above. |
| 2026-12-12 | The name is Гуртом / Hurtom, id `hurtom`, with the Ukrpatent "gurtom" marks known and the risk accepted ([Name](#name)). |
| 2026-12-12 | World: tiles 16 px, bodies 24 × 24 px, view 32 × 18 tiles (512 × 288 px); launch tile kinds empty and solid ([#65](https://github.com/AndriiZakopets/pet-game/issues/65)). |
| 2026-12-13 | Netcode: the 256 Hz tick with snapshots at 128 Hz (every second tick, as ADR-0005 allows), so the egress stays within 0.5 GB per 8-player room-hour counted on the wire, transport headers included ([#69](https://github.com/AndriiZakopets/pet-game/issues/69)). |

### Decided by the agent, owner to confirm

- Respawn after about 1 s at the in-view respawn point nearest the camera's centre; no lives; results count respawns.
- Camera holds while players are at both edges; it never pushes a player into a solid tile. Built as: the camera never pushes a player at all ([#66](https://github.com/AndriiZakopets/pet-game/issues/66)).
- The movement values and the camera speed above ([#66](https://github.com/AndriiZakopets/pet-game/issues/66)), to re-tune by play.
- Finishing the level ends the game (Ended, with the results); a rematch replays it. For the MVP the room stays In game while the results show, and the host's "Play again" restarts the level ([#301](https://github.com/AndriiZakopets/pet-game/issues/301), listed in [#300](https://github.com/AndriiZakopets/pet-game/issues/300)); Ended and back to lobby are [#58](https://github.com/AndriiZakopets/pet-game/issues/58)'s.
- Results details ([#301](https://github.com/AndriiZakopets/pet-game/issues/301), listed in [#300](https://github.com/AndriiZakopets/pet-game/issues/300)): the results show the time (minutes, seconds and tenths) and each player's respawns with their nickname, as of the completing tick (a player who leaves afterwards stays in them); a player who takes a seat after the finish has no character until the host plays again and is told so; the host's restart works at any time in the game, not only on the results, and keeps the seats, a player away inside the seat hold included.
- A disconnected player inside the seat hold still counts at the exit; a vacated seat does not (the rule of [#73](https://github.com/AndriiZakopets/pet-game/issues/73), to revisit after play).
- The level layout: the gate sits on the floor and the ledge beside it, so a rider on the ledge and a carrier on the floor can each hold a button for the other (changed in review of the first outline, which a two-player group could not solve under the stacking rules).
- The in-game menu ([#262](https://github.com/AndriiZakopets/pet-game/issues/262), with the keyboard of [#261](https://github.com/AndriiZakopets/pet-game/issues/261), listed in [#300](https://github.com/AndriiZakopets/pet-game/issues/300)): the platform's HTML dialog, opened by the Menu button or Esc, with Resume, Restart the level (the host only; the others see no such item, the server answers `not-host`), Leave the room (back to the game's page), the players with each seat's colour and number and the game's controls. The game does not pause while it is open; the others play on, and a key the player held when it opened is let go, so the character stops. The always-visible HUD, step-away and the settings stay [#77](https://github.com/AndriiZakopets/pet-game/issues/77); gamepad and remapping [#76](https://github.com/AndriiZakopets/pet-game/issues/76).
- Your own body is marked on your screen (a non-colour cue, not for telling others apart).
- Stacking details ([#67](https://github.com/AndriiZakopets/pet-game/issues/67)): bodies move lowest first, so the result never depends on seat order; a rider across two carriers follows the left one sideways and the slower one down; a tower cannot step up; a jump pressed while loaded is ignored, not buffered, so a carrier does not jump the moment its rider leaves; a rider that jumps off a walking tower keeps only its own sideways speed, not the carrier's.
- Respawn and exit details ([#73](https://github.com/AndriiZakopets/pet-game/issues/73), listed in [#300](https://github.com/AndriiZakopets/pet-game/issues/300)): a player falls out once their body's top passes the level's bottom, and leaves play at once: they no longer block anyone, press a button or hold the camera; they respawn after 1 s at rest, and when several wait, the longest-waiting one goes first; the camera follows only players in play; a player counts at the exit only when their whole body is inside the zone; after the level is complete the game holds still until the platform moves on; players seated before the level's first tick start on their own spawn points, and a player who takes a seat later appears at the respawn point; an exit zone must have room for all eight bodies, side by side or stacked; the host's restart and a new level reset the respawn counts and keep the seats.
- Button and gate details ([#70](https://github.com/AndriiZakopets/pet-game/issues/70)): a button (plate) is held while a body overlaps its rectangle; a gate takes 500 ms from closed to open or back; it opens by raising its bottom edge, so a body standing on it stays put while it opens and falls once it is fully open, and a closing gate stops flush above a body and closes on once the body has left; a body can stand on a gate; links run from the button to the gates it opens; buttons and gates take their tick after the players move, so a gate starts opening on the tick a player steps on its button.
- Demo level details ([#263](https://github.com/AndriiZakopets/pet-game/issues/263), listed in [#300](https://github.com/AndriiZakopets/pet-game/issues/300)): the shelf floats, one tile thick, so the floor runs under it to the gate and a player on it steps off either end; its far end is 96 px from the gate, so its holder cannot reach the gate before it closes; button 1 is 32 px wide, wider than a body, so a player landing on the shelf from a carrier's head finds it easily; button 2 lies 24 px beyond the gate, so its holder never stands in the gate's way and the others hop over the holder; the level is 66 tiles wide (two views plus its walls) so that the exit holds eight side by side; respawn points at 416 px (past the pit) and 560 px (under the shelf, where nobody needs to wait), both left of the gate, so a fall never takes a player past it (a point beyond the gate let a player skip the carrier, found in review of the first version); seat order plays no part in who carries or climbs.
- How the demo is drawn ([#310](https://github.com/AndriiZakopets/pet-game/issues/310), listed in [#300](https://github.com/AndriiZakopets/pet-game/issues/300)): simple shapes on a 2D canvas, drawn at the screen's resolution (bounded at 2560 × 1440 pixels) with the same 512 × 288 view for everyone; the field is as wide as the column and the window's height allow, with the controls line under it in view; a button is a bright cap on a dark base that sinks while held, a dotted line leads from each button to its gate and turns solid while the button is held, a gate is slatted with a dashed frame where it has opened, and the exit has a checkered top; the picture keeps its light colours on a dark page; nothing animates on its own.

## After the MVP

What the demo leaves to [#60](https://github.com/AndriiZakopets/pet-game/issues/60), the refinement sessions and later tasks:

- **Accessibility deviation:** players are told apart by colour alone, against [`accessibility.md` → Games](../../standards/accessibility.md#games-accessibility-baseline) rule 3. Fixed by [#271](https://github.com/AndriiZakopets/pet-game/issues/271) (skins and a non-colour cue). Rule 5 is met by having no sound; the other rules apply to the demo as written.
- **Camera:** the edge behaviour in play, zoom, a vertical follow, auto-scroll levels.
- **Scaling:** how levels adapt to the player count, `minPlayers`/`maxPlayers` per level, solvability proofs per count ([#80](https://github.com/AndriiZakopets/pet-game/issues/80)).
- **Key and door:** one key or several, passing by touch, dropping on a fall ([#71](https://github.com/AndriiZakopets/pet-game/issues/71)).
- **Crates** and the number of pushers, whether to show it ([#68](https://github.com/AndriiZakopets/pet-game/issues/68)); **moving platforms**, including ones that need N players ([#72](https://github.com/AndriiZakopets/pet-game/issues/72)); toggle buttons in levels (the core has them since [#70](https://github.com/AndriiZakopets/pet-game/issues/70)) and one-way platforms ([#278](https://github.com/AndriiZakopets/pet-game/issues/278)).
- **Respawn and restart:** checkpoints, self-respawn, restart rights beyond the host, a team restart as a mode.
- **Progression:** level count at launch, level groups, level select, a time limit per level.
- **Players:** a one-player minimum for practice, bots ([#81](https://github.com/AndriiZakopets/pet-game/issues/81)), quick messages ([#106](https://github.com/AndriiZakopets/pet-game/issues/106)).
- **Presentation:** the game's name ([#61](https://github.com/AndriiZakopets/pet-game/issues/61)), art and audio direction, level authoring ([#63](https://github.com/AndriiZakopets/pet-game/issues/63): drawn in Tiled and converted, ADR-0019 Accepted).
- **Out of scope for this game, proposed:** tether, ball, pull and per-player roles; battle and endless modes, which may become separate catalog games (the reference research, [#122](https://github.com/AndriiZakopets/pet-game/issues/122)).
