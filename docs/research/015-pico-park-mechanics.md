# 015: How the reference co-op platformer works

- Issue: #122
- Date: 2026-12-08
- Outcome: context for the first game's design, no decision of its own and so **no ADR**. Its open questions go to the first-game refinement (#108) and the design document (#60).

## Question

How does the reference co-op puzzle platformer (PICO PARK by TECOPARK, `docs/VISION.md` → References) work: its session flow, movement, player interaction, shared camera, recurring mechanics, level design, extra modes, online play and accessibility? And what does each part mean for our game: a deterministic, server-authoritative simulation (ADR-0005), its input and snapshot codecs (#69) and its bots (#81)?

Every later first-game task (#60, #64–#73, #75, #76, #80, #81) starts from this picture instead of guessing.

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| Original content only | AGENTS.md → Conventions, VISION → References | We study rules and flow. This report names no level, theme, mode, character or wording of the reference; mechanics are described in our own words. No screenshots or assets. |
| Server-authoritative, deterministic 256 Hz fixed-point simulation; input delay with whole-world re-simulation | ADR-0005 | Every mechanic must be an exact, integer, order-independent rule. Free-form rigid-body physics (rolling, ropes, rotation) is expensive to make exact. |
| Wire budget ≤ 0.5 GB per 8-player room-hour | `engineering.md` → Netcode, #69 | Every mechanic's state is a snapshot cost. Small discrete state (on/off, carrier seat, counter) is cheap; many moving bodies are not. |
| Shared camera in the authoritative state; players cannot leave its bounds | Owner decision 2026-12-06 in #60, VISION → References | Settled for us; the reference is only checked for what it does at the edges. |
| Rooms of ~8 friends, join by room code, host transfer, seat hold | VISION, ADR-0017 | Online flow is the platform's, not the game's. The reference's online flow is compared, not copied. |
| Browser, keyboard and gamepad, input actions only; touch later | VISION → Platform, `accessibility.md` → Games: accessibility baseline | Controls must fit a few actions and be remappable. |
| Proportionate | VISION → Proportionate security and process, issue #122 | Enough for later tasks to start, not a thesis. |

## How the facts were gathered

- **Primary:** the Steam store pages of the three releases and the Nintendo eShop page [S1–S4]. These state player counts, modes, the goal of a level, controller support and release dates. They say little about in-level rules.
- **Secondary:** the English Wikipedia articles [S5, S6], snippets of the fan wiki [S7] (its pages refused automated fetches with HTTP 402), a player-review summary [S8] and a third-party troubleshooting guide [S9].
- **Not reachable:** the developer's site (host not found), the fan wiki's full pages, Steam community guides. No gameplay was played or watched for this report.
- **The owner's own play:** the owner played the reference with friends over Steam Remote Play and found the lag unnoticeable [S10]. The owner is the best source for the *unverified* items below; the questions at the end ask for exactly those.

Facts with a source are cited `[Sn]`. Everything else is marked ***unverified***: it is how the genre usually works and how the reference is commonly described, but no source read on 2026-12-08 confirmed it.

## 1. Core loop and session flow

- **Releases.** An original PC release (2016) [S2, S5]; a Switch version (2019) [S4, S5]; a new PC version with built-in online play (2021-05-07) [S1, S5]; a "classic" edition of the 2016 game, later made free and delisted in June 2026 [S2, S5]; a sequel (2024) [S3, S6].
- **Player counts.** 2–8 players locally or online for the main game and the sequel [S1, S3, S4]; 2–10 for the classic edition [S2]. Every store page states a minimum of 2. Whether one player can start a level is *unverified*.
- **Scaling with player count.** The sequel states that all its levels can be played with any number of players [S3]. Whether layouts or requirements change with the count (for example a crate needing more pushers in a bigger group) is *unverified*.
- **Goal of a level.** Get the key or keys, unlock the door, and have everyone reach the exit [S1, S4]. "All the keys" [S1] means a level may hold more than one key.
- **Progression.** The main game's level mode has 48 levels in 12 level groups of 4. Each group is built around one theme, and the last group combines earlier ones with harder variants [S5, S7]. Groups unlock in order (*unverified*: exact unlock rule and level-select screen).
- **Failure and retry.** A player-review summary says one player's mistake restarts the level for everyone [S8]. No lives, checkpoints or score loss are mentioned anywhere (*unverified*). Retry is reported as quick, which keeps failure cheap (*unverified*).
- **Leaving and joining mid-level.** *Unverified.* A third-party guide says that when the online host leaves, the others must create a new session and share its ID again [S9].

## 2. Movement and physics feel

- **Controls.** Move left and right, jump; some themes add one action (*unverified*: exact set). Keys can be reassigned in a key-config screen in the sequel [S3].
- **Bodies collide.** Players block each other's movement and can hinder each other [S5].
- **Feel.** Movement is described as simple and floaty-free platforming (*unverified*). Coyote time and jump buffering could not be observed from sources (*unverified*). We already have our own approved assists (research 001 → "Stacks and jump rules": 6 px corner correction, 100 ms buffer, 80 ms coyote time), so the reference's exact values do not matter.

## 3. Player interaction

- **Stacking.** Players stand on each other's heads to reach high ledges (*unverified*: no source read confirms it; owner to confirm). Whether a carrier can jump with a rider on top, and whether riders move with the carrier, is *unverified*. Our rules are already set by the owner (research 001: riders attached, nobody lifts anybody).
- **Pushing together.** Heavy crates need several players pushing on the same side (*unverified* for the main game; a spin-off's reviews mention numbered blocks and platforms [S11]).
- **Carrying.** Players carry the key (see the catalogue). Whether players carry each other is *unverified*.
- **Shared camera.** All players share one screen (shared-screen co-op is a listed feature [S1, S2]). How the camera follows the group, whether a player at the screen edge blocks the group or is dragged along, and whether some levels scroll by themselves (an endless mode's name suggests auto-scrolling [S5]) are *unverified*. For us these points are the open half of the owner's camera decision (#60 → Notes).
- **Dying and respawning.** Falling into a pit or touching a hazard fails the level for everyone [S8, weak]. Per-player respawn is *unverified* and probably absent.
- **Communication.** The main game has a limited built-in quick-message system; the encyclopedia article points players to external voice chat [S5].

## 4. Mechanic catalogue

"Players" means how many must take part at once. "Coordination problem" is what the mechanic makes the group solve.

| Mechanic | How it works | Players | Coordination problem | Source |
|---|---|---|---|---|
| Key | Lies in the level; a player picks it up by touching it and carries it to the door. | 1 carrier, whole group to reach it | Escort: the group gets one player to the key and then to the door. Whether the key can be passed or taken is *unverified*. | [S1, S4] |
| Several keys | A level may need all of several keys before the door opens. | 1 per key | Split up and regroup. | [S1] |
| Door (exit) | Unlocked by the key; the level ends when every player has entered. | All | Nobody may be left behind. | [S1, S4, S5] |
| Stacking | Players stand on each other to form a tower. | 2+ | Who goes at the bottom; moving a tower without dropping riders. | *unverified* (owner to confirm) |
| Heavy crate | A crate that moves only when enough players push it the same way; may show the number needed. | N (shown) | Gather enough pushers; synchronised pushing. | *unverified*; [S11] for a spin-off |
| Button or plate | A plate held down by a player (or object), or a button pressed by one, that opens a gate or moves something. | 1+ | One player stays behind to hold it, then others free them. | *unverified*; [S11] for a spin-off |
| Moving platform | A platform that moves on its own, or only with enough players on it. | 1 to N | Board together; weigh it down. | *unverified* |
| Tether | In one level group, all players are tied together, so one player's movement pulls the others. | All | Move as one; one player's fall drags others. | [S5, S7] |
| Time limit | A level group must be finished within a time limit. | All | Speed with no stragglers. | [S5, S7] |
| Ball | A level group built around a ball the group moves through the level. | All | Steering a shared physics object. Exact rules *unverified*. | [S5, S7] |
| Pull gun | In one level group, each character can suck in or absorb another character. | 2+ | Pulling teammates across gaps. Exact rules *unverified*. | [S7, snippet] |
| Per-player roles | In one level group, each character has a special function, different per level; one level borrows a flap-to-fly style. | All | Each player is needed for their role. | [S7, snippet] |
| Retro block puzzle | A level group styled after a falling-block puzzle. | All | *unverified* | [S5] |

## 5. Level design patterns

- **One theme per level group, then combine.** Each group of four introduces and varies one theme; the last group combines them with harder variants [S5, S7]. The store page says new mechanics "designed for multiplayer" appear as the levels progress [S1].
- **Teach without text.** Levels open with the new element in a safe place, so the group finds out what it does by trying (*unverified*: no text tutorial is mentioned in any source).
- **Every level needs everyone.** The exit rule (all players at the door) and the key escort make every level a group problem, even when only one player carries the key [S1, S4].
- **Scale by count.** The sequel claims every level works for 2–8 [S3]; how (numbers on crates, more plates) is *unverified*.
- **Friction is part of the fun.** Reviews and players describe the game as a friendship tester: players can block, drop or rush each other [S5, S8]. Mistakes are cheap because retry is fast.

## 6. Modes beyond the main levels

- **Battle mode:** short competitive mini-games, unlocked after the co-op levels; for example, stopping a timer closest to a target time [S1, S5].
- **Endless mode:** cooperative high-score runs (jumping, puzzle, auto-scroll, flying) [S1, S5].
- **Sequel:** adds a harder difficulty mode [S3].
- **Relevance to us:** out of launch scope. Short competitive mini-games fit our platform better as **separate games in the catalog** (each with its own game definition, ADR-0017) than as modes of this game. An endless mode could be a later addition once levels and scoring exist. Both are recorded as open questions, not new tasks.

## 7. Online and local play

- **Local:** several controllers or a shared keyboard on one machine; up to 7 online players can join from a single PC in the sequel [S3]. Phones on the same network can act as gamepads through a companion app [S1, S5]. Not relevant: we are one player per browser (VISION), touch is a non-goal.
- **Online:** built in since 2021 on PC [S1, S5]; the session is joined by an ID the host shares [S9, third-party]. All players need the same game version [S9]. No cross-play in the main game; the sequel has it [S3, S5].
- **Reconnect:** *unverified*. If the host leaves, the session is lost [S9].
- **Remote play:** the owner played over Steam Remote Play, a video stream from the host [S10]. The classic edition lists Remote Play Together [S2]; the main game's page does not [S1].
- **What we do differently** (already decided): a room code or invite link (ADR-0017); the server, not a player's machine, runs the room, so the host leaving costs nothing (host transfer after 30 s); a seat hold of 60 s for reconnects; the server accepts N and N-1 clients, so a version mismatch never blocks play (`live-compatibility.md`).

## 8. Accessibility and UX

- **Controls:** few actions; remapping in the sequel [S3]; Xbox controllers supported, more than five need an extra driver feature [S1].
- **Colour:** each player has a colour (*unverified*: whether shapes or patterns also tell them apart). Our baseline needs more than colour (`accessibility.md` → Games: accessibility baseline; #71 already asks for a non-colour key-carrier marker).
- **Onboarding:** minimal text; mechanics are learned by doing (*unverified*).
- **Readability:** simple flat shapes on plain backgrounds, so players, keys and doors stand out (*unverified*: no source describes it). Numbers shown on objects, as on crates that need several pushers, must stay readable at any screen size and in both languages; whether we show them is [open question 5](#open-questions-for-the-owner).
- **Languages:** the main game's interface is English only [S1]; the sequel has nine interface languages [S3]. Ours ships Ukrainian and English (`i18n.md`).
- **Communication:** a few preset quick messages [S5]. For mixed groups that are not on voice chat, a small set of localized preset messages would be cheap for us (open question).

## 9. Implications for us

For each mechanic: what it costs in our simulation (ADR-0005), in the codecs and egress budget (#69), and for bots (#81). **Keep** = in the launch candidate list for #60; **change** = keep the idea with a simpler rule; **drop** = not for launch. All verdicts are proposals for the owner (#108, #60).

| Mechanic | Simulation (ADR-0005) | Codec and egress (#69) | Bots (#81) | Verdict |
|---|---|---|---|---|
| Walk, jump, collide | Done in the prototype; exact with fixed-point. | Bodies already in the budget. | Replays. | **Keep** (#66). |
| Stacking | Support graph with deterministic order; already the hardest part (#67). | No extra state beyond bodies. | Replays need exact timing; solved by the input-delay model. | **Keep** with the owner's rules (research 001). |
| Shared camera | One small state object stepped each tick. | A few quantized fields, sent when they change. | Bots must stay in view, like players. | **Keep** (owner decision). Open: follow model and edge behaviour. |
| Key and door | Discrete state: on the ground or carried by seat N; pickup tie broken by seat. | A few bytes on change. | A solution replay escorts the carrier. | **Keep** (#71). Open: passing, several keys. |
| Exit with everyone | A per-tick check over seated players. | One bit per seat. | Completion is the bot's success signal. | **Keep** (#73). |
| Heavy crate (N pushers) | Count pushers in a deterministic order; fixed-point movement. | One body per crate. | Several bots must push together; good stress test. | **Keep** (#68), N from a rule over player count. |
| Button, plate, gate | Pure signal step; cycle-free by validation. | A bit per plate or button, a position per gate. | Bots hold plates for each other. | **Keep** (#70). |
| Moving platform | Carry plus crush cases; the hardest determinism case (#72). | One position per platform. | Timing-sensitive replays. | **Keep** (#72). Open: a platform that moves only with N players on it. |
| Tether | A distance constraint between every pair of neighbours; solving it exactly and order-independently at 256 Hz is a new physics problem. | Small (positions already sent). | Replays fragile under constraint changes. | **Change or drop:** if wanted, a simple "maximum distance from the group" rule is far cheaper than a rope. Not for launch. |
| Time limit | A tick counter. | A few bytes. | Replays must finish in time. | **Keep as an option** per level; cheap. |
| Ball | Rolling or bouncing needs rotation and restitution; hard to make exact. | One body. | Fragile replays. | **Drop** for launch. |
| Pull gun | New targeting and pull physics. | Small. | Needs aiming input. | **Drop** for launch. |
| Per-player roles | Role assignment per seat; changes as seats come and go. | Small. | Bots need roles. | **Drop** for launch; revisit after launch. |
| Retro block puzzle | Effectively another game. | — | — | **Drop.** |
| Team restart on failure | One reset of level state; simpler than per-player respawn. | A keyframe-sized change once. | Replays restart cleanly. | **Open question** (see below): #60's draft recommends per-player respawn instead. |
| Battle and endless modes | Separate rule sets. | — | — | **Drop** from this game; competitive mini-games may become separate catalog games. |

Two cross-cutting points:

- **Determinism risk ranks the mechanics.** Discrete-state mechanics (key, door, exit, buttons, plates, gates, time limit) are cheap and safe. Body mechanics (stacking, crates, platforms) are already planned and tested by property tests. Continuous-physics mechanics (tether, ball, pull) are the expensive ones; dropping them for launch keeps the engine a small fixed-point step.
- **Levels must declare their player range.** The sequel's "any number of players" [S3] matches #60's draft (`minPlayers`/`maxPlayers`, requirements as a rule over player count). With up to 8 players, a rule such as "a crate needs `ceil(n/2)` pushers" is what keeps a level solvable for every count; #80's solution replays per minimum and maximum count prove it.

## Recommendation

- Take from the reference: the **escort loop** (key, door, everyone at the exit), **one mechanic per level group, then combinations**, the **shared camera**, **stacking**, **group-sized pushing**, **plates and gates**, **moving platforms**, **fast retries** and **text-free teaching**.
- Do differently (proposals; the owner decides in #108 and #60): **per-player respawn instead of a team restart** stays the recommendation in #60 (to be confirmed by the owner, below); **no** tether, ball, pull or role mechanics at launch; **no** battle or endless modes in this game; online flow is the platform's (room codes, host transfer, seat hold, N-1 compatibility); every player is told apart by more than colour; Ukrainian and English from the start.
- No ADR: nothing here is costly to reverse. The choices land in the design document (#60) with the owner's decisions.

## Open questions for the owner

For the first-game refinement (#108) and the design document (#60). The owner has played the reference; answers to the first three replace *unverified* items above.

1. **Camera at the edges:** in your play, when players spread apart, did the screen edge stop them, drag them along, or did the view zoom out? Which do you want for up to 8 players?
2. **Failure:** when one player fell, did everyone restart? Do we keep #60's draft (only that player respawns, no lives) or copy the team restart, which is simpler and adds tension?
3. **Key:** could the key be passed or taken by touching the carrier? #71 assumes passing by touch; do we keep it?
4. **Several keys per level:** allowed (more escort variety) or one key per level (#71's assumption)?
5. **Heavy crates:** show the number of pushers needed on the crate (clear, but a number is text-like and must be readable) or let players find out?
6. **Platforms that move only with N players on board:** add as a moving-platform mode in #72, or leave that to plates?
7. **Player count:** minimum 2 like the reference, or allow 1 player for testing and practice?
8. **Time limits:** an option for some levels, or none at launch?
9. **Quick messages:** a small set of localized preset messages in the room for groups without voice chat, as a platform feature?
10. **Mini-games:** do short competitive mini-games, like the reference's battle mode, belong on the roadmap as separate catalog games later?

## Sources

All accessed 2026-12-08.

- [S1] PICO PARK, Steam store page: https://store.steampowered.com/app/1509960/PICO_PARK/
- [S2] PICO PARK: Classic Edition, Steam store page: https://store.steampowered.com/app/461040/
- [S3] PICO PARK 2, Steam store page: https://store.steampowered.com/app/2644470/PICO_PARK_2/
- [S4] PICO PARK, Nintendo eShop page: https://www.nintendo.com/us/store/products/pico-park-switch/
- [S5] "Pico Park", English Wikipedia: https://en.wikipedia.org/wiki/Pico_Park
- [S6] "Pico Park 2", English Wikipedia: https://en.wikipedia.org/wiki/Pico_Park_2
- [S7] PICO PARK fan wiki, level-mode and theme pages (search snippets only; the pages returned HTTP 402): https://pico-park.fandom.com/wiki/World_Mode
- [S8] Player-review summary (search snippet only, secondary): https://vaporlens.app/app/1509960/pico_park
- [S9] Third-party multiplayer troubleshooting guide (search snippet only, secondary): https://macmyths.com/how-to-fix-pico-park-multiplayer-connection-and-lobby-problems/
- [S10] The owner's play over Steam Remote Play: [research 001](001-netcode-architecture.md), [ADR-0005](../adr/0005-netcode-model.md) → Context.
- [S11] Reviews of a spin-off in the same series, mentioning buttons and numbered blocks (search snippet only, a different game): https://www.metacritic.com/game/sonic-pico-park/
