# Migrated tasks

On 2026-12-06 task-107 ([#27](https://github.com/AndriiZakopets/pet-game/issues/27)) moved every open task in `backlog/tasks/` to a GitHub issue (ADR-0009) from snapshot `5215e8b46d526b463a4b8a40d760484554d93d52`, then deleted the files. This map is history: it is never edited. Old documents, ADRs and research reports still say `task-N`; look the issue up here. Issue numbers share a sequence with pull requests, so `task-N` and `#N` never match.

79 tasks, 6 epics and 4 refinement issues: #21–#109. Script and plan: `scripts/backlog-migration/`.

## Tasks

| Task | Issue | Title | Epic | Milestone |
|---|---|---|---|---|
| task-12 | [#28](https://github.com/AndriiZakopets/pet-game/issues/28) | Bootstrap the repository and ship a walking skeleton | Bootstrap (Phase B) | B |
| task-15 | [#29](https://github.com/AndriiZakopets/pet-game/issues/29) | Experiment with player-hosted rooms (host runs the room in the browser) | Foundation and repository readiness | A |
| task-16 | [#30](https://github.com/AndriiZakopets/pet-game/issues/30) | Spike a Rust simulation and room server, with the simulation in the browser as WebAssembly | Foundation and repository readiness | A |
| task-21 | [#31](https://github.com/AndriiZakopets/pet-game/issues/31) | Complete the line-ending, binary-file and file-mode policy for a Windows dev machine | Foundation and repository readiness | A12+ |
| task-22 | [#32](https://github.com/AndriiZakopets/pet-game/issues/32) | Scan for secrets before every commit and push, without paid GitHub features | Foundation and repository readiness | A12+ |
| task-23 | [#33](https://github.com/AndriiZakopets/pet-game/issues/33) | Record and harden the GitHub repository and account settings baseline | Foundation and repository readiness | A12+ |
| task-24 | [#34](https://github.com/AndriiZakopets/pet-game/issues/34) | Choose dependency update and vulnerability scanning automation | Foundation and repository readiness | A12+ |
| task-25 | [#35](https://github.com/AndriiZakopets/pet-game/issues/35) | Decide the project license and the third-party license policy | Foundation and repository readiness | A12+ |
| task-26 | [#36](https://github.com/AndriiZakopets/pet-game/issues/36) | Add the contributing guide and security policy | Foundation and repository readiness | A12+ |
| task-27 | [#37](https://github.com/AndriiZakopets/pet-game/issues/37) | Run a minimal docs and secrets CI on every pull request before Phase B | Foundation and repository readiness | A12+ |
| task-40 | [#38](https://github.com/AndriiZakopets/pet-game/issues/38) | Build the accessible platform UI kit, page layout and privacy page | Platform and site (C1) | C1 |
| task-41 | [#39](https://github.com/AndriiZakopets/pet-game/issues/39) | Finish locale routing, persistence and the i18n checks | Platform and site (C1) | C1 |
| task-42 | [#40](https://github.com/AndriiZakopets/pet-game/issues/40) | Complete the anonymous browser identity and the nickname flow | Platform and site (C1) | C1 |
| task-43 | [#41](https://github.com/AndriiZakopets/pet-game/issues/41) | Show the game catalog and a page per game | Platform and site (C1) | C1 |
| task-44 | [#42](https://github.com/AndriiZakopets/pet-game/issues/42) | Add the player settings panel (motion, theme, language, sound) | Platform and site (C1) | C1 |
| task-45 | [#43](https://github.com/AndriiZakopets/pet-game/issues/43) | Turn the game contract into code with a conformance test kit | Platform and site (C1) | C1 |
| task-46 | [#44](https://github.com/AndriiZakopets/pet-game/issues/44) | Create a room from a game page with a settings form from the game's schema | Room platform (C2–C6) | C2 |
| task-47 | [#45](https://github.com/AndriiZakopets/pet-game/issues/45) | Join a room by code or invite link with clear errors | Room platform (C2–C6) | C2 |
| task-48 | [#46](https://github.com/AndriiZakopets/pet-game/issues/46) | Show the lobby with seats, members and live announcements | Room platform (C2–C6) | C2 |
| task-49 | [#47](https://github.com/AndriiZakopets/pet-game/issues/47) | Add the ready-check and host controls | Room platform (C2–C6) | C2 |
| task-50 | [#48](https://github.com/AndriiZakopets/pet-game/issues/48) | Close empty and idle rooms and expire their records | Room platform (C2–C6) | C2 |
| task-51 | [#49](https://github.com/AndriiZakopets/pet-game/issues/49) | Rate-limit and fuzz the room server's public surface | Room platform (C2–C6) | C2 |
| task-52 | [#50](https://github.com/AndriiZakopets/pet-game/issues/50) | Pre-start the realtime VM and show the Starting state with its timeout | Room platform (C2–C6) | C3 |
| task-53 | [#51](https://github.com/AndriiZakopets/pet-game/issues/51) | Enforce pool capacity limits with an "all game servers are busy" state | Room platform (C2–C6) | C3 |
| task-54 | [#52](https://github.com/AndriiZakopets/pet-game/issues/52) | Polish reconnect and resume, and let a second tab take the seat over | Room platform (C2–C6) | C4 |
| task-55 | [#53](https://github.com/AndriiZakopets/pet-game/issues/53) | Turn absent players into spectators after the seat hold and give seats back | Room platform (C2–C6) | C4 |
| task-56 | [#54](https://github.com/AndriiZakopets/pet-game/issues/54) | Recover a room from its last safe-point snapshot after a crash | Room platform (C2–C6) | C4 |
| task-57 | [#55](https://github.com/AndriiZakopets/pet-game/issues/55) | Handle version negotiation in the client: upgrade now, at the next safe point, or reject | Room platform (C2–C6) | C5 |
| task-58 | [#56](https://github.com/AndriiZakopets/pet-game/issues/56) | Keep lobbies and joiners working while a build drains | Room platform (C2–C6) | C5 |
| task-59 | [#57](https://github.com/AndriiZakopets/pet-game/issues/57) | Add the N-1 compatibility suite and the staging rollback drill | Room platform (C2–C6) | C5 |
| task-60 | [#58](https://github.com/AndriiZakopets/pet-game/issues/58) | Show round results and support rematch and back-to-lobby | Room platform (C2–C6) | C6 |
| task-61 | [#59](https://github.com/AndriiZakopets/pet-game/issues/59) | Build the sync-event kit and prove it with a hidden fixture game | Room platform (C2–C6) | C6 |
| task-62 | [#60](https://github.com/AndriiZakopets/pet-game/issues/60) | Write the first game's design document with the owner | First game (Phase D) | D1 |
| task-63 | [#61](https://github.com/AndriiZakopets/pet-game/issues/61) | Choose the first game's name in Ukrainian and English | First game (Phase D) | D1 |
| task-64 | [#62](https://github.com/AndriiZakopets/pet-game/issues/62) | Decide the art and audio direction and the asset pipeline | First game (Phase D) | D1 |
| task-65 | [#63](https://github.com/AndriiZakopets/pet-game/issues/63) | Decide how levels are authored (hand-written data, an existing map editor, or our own) | First game (Phase D) | D1 |
| task-66 | [#64](https://github.com/AndriiZakopets/pet-game/issues/64) | Set up the game core package with a determinism and replay harness | First game (Phase D) | D2 |
| task-67 | [#65](https://github.com/AndriiZakopets/pet-game/issues/65) | Define the runtime level format and solid-tile collision | First game (Phase D) | D2 |
| task-68 | [#66](https://github.com/AndriiZakopets/pet-game/issues/66) | Implement player movement, jumping and the jump assists | First game (Phase D) | D2 |
| task-69 | [#67](https://github.com/AndriiZakopets/pet-game/issues/67) | Implement player stacking: riders, towers and the no-lifting rule | First game (Phase D) | D2 |
| task-70 | [#68](https://github.com/AndriiZakopets/pet-game/issues/68) | Add crates that players push together and stand on | First game (Phase D) | D2 |
| task-71 | [#69](https://github.com/AndriiZakopets/pet-game/issues/69) | Write the game's bounded input codec and delta snapshot codec within the wire budget | First game (Phase D) | D2 |
| task-72 | [#70](https://github.com/AndriiZakopets/pet-game/issues/70) | Add buttons, pressure plates and gates | First game (Phase D) | D3 |
| task-73 | [#71](https://github.com/AndriiZakopets/pet-game/issues/71) | Add the shared key and the locked door | First game (Phase D) | D3 |
| task-74 | [#72](https://github.com/AndriiZakopets/pet-game/issues/72) | Add moving platforms that carry players and crates | First game (Phase D) | D3 |
| task-75 | [#73](https://github.com/AndriiZakopets/pet-game/issues/73) | Complete levels when everyone is at the exit, with respawn and the level sequence | First game (Phase D) | D3 |
| task-76 | [#74](https://github.com/AndriiZakopets/pet-game/issues/74) | Register the first game on the realtime pool through the game contract | First game (Phase D) | D4 |
| task-77 | [#75](https://github.com/AndriiZakopets/pet-game/issues/75) | Draw the game with PixiJS, a shared camera and placeholder art | First game (Phase D) | D4 |
| task-78 | [#76](https://github.com/AndriiZakopets/pet-game/issues/76) | Map keyboard and gamepad to input actions, with remapping | First game (Phase D) | D4 |
| task-79 | [#77](https://github.com/AndriiZakopets/pet-game/issues/77) | Build the game HUD and in-game menu in HTML, including step-away | First game (Phase D) | D4 |
| task-80 | [#78](https://github.com/AndriiZakopets/pet-game/issues/78) | Add the game audio engine with a visual cue for every important sound | First game (Phase D) | D4 |
| task-81 | [#79](https://github.com/AndriiZakopets/pet-game/issues/79) | Produce the launch art and sound with the owner | First game (Phase D) | D5 |
| task-82 | [#80](https://github.com/AndriiZakopets/pet-game/issues/80) | Build the launch levels with a solution replay for each | First game (Phase D) | D5 |
| task-83 | [#81](https://github.com/AndriiZakopets/pet-game/issues/81) | Let bots play real levels in release smoke and the deploy-mid-game test | First game (Phase D) | D5 |
| task-84 | [#82](https://github.com/AndriiZakopets/pet-game/issues/82) | Audit the game accessibility baseline, play-test with friends and launch | First game (Phase D) | D5 |
| task-85 | [#83](https://github.com/AndriiZakopets/pet-game/issues/83) | Write the second game's design document and rules with the owner | Second game (Phase F) | F1 |
| task-86 | [#84](https://github.com/AndriiZakopets/pet-game/issues/84) | Choose the second game's name in Ukrainian and English | Second game (Phase F) | F1 |
| task-87 | [#85](https://github.com/AndriiZakopets/pet-game/issues/85) | Define the word-pack format, its validator and how packs ship without breaking live rooms | Second game (Phase F) | F2 |
| task-88 | [#86](https://github.com/AndriiZakopets/pet-game/issues/86) | Set the word-list licensing, provenance and curation policy | Second game (Phase F) | F2 |
| task-89 | [#87](https://github.com/AndriiZakopets/pet-game/issues/87) | Write and review the Ukrainian launch word pack | Second game (Phase F) | F2 |
| task-90 | [#88](https://github.com/AndriiZakopets/pet-game/issues/88) | Write and review the English launch word pack | Second game (Phase F) | F2 |
| task-91 | [#89](https://github.com/AndriiZakopets/pet-game/issues/89) | Build the word game's pure core for setup, teams and turn rotation | Second game (Phase F) | F3 |
| task-92 | [#90](https://github.com/AndriiZakopets/pet-game/issues/90) | Add the turn, marking, final word, review and scoring rules to the word game core | Second game (Phase F) | F3 |
| task-93 | [#91](https://github.com/AndriiZakopets/pet-game/issues/91) | Register the word game on the standard pool with per-seat views, absences and snapshots | Second game (Phase F) | F4 |
| task-94 | [#92](https://github.com/AndriiZakopets/pet-game/issues/92) | Build the word game's team setup screen and settings presentation | Second game (Phase F) | F4 |
| task-95 | [#93](https://github.com/AndriiZakopets/pet-game/issues/93) | Build the explainer, guesser and watcher turn views, the review and the scoreboard | Second game (Phase F) | F4 |
| task-96 | [#94](https://github.com/AndriiZakopets/pet-game/issues/94) | Make the word game's timing adjustable, pausable and accessible | Second game (Phase F) | F4 |
| task-97 | [#95](https://github.com/AndriiZakopets/pet-game/issues/95) | Localize the word game, write its original rules text and separate pack language from UI language | Second game (Phase F) | F4 |
| task-98 | [#96](https://github.com/AndriiZakopets/pet-game/issues/96) | Add word-game bots to CI and to the standard-pool release tests | Second game (Phase F) | F5 |
| task-99 | [#97](https://github.com/AndriiZakopets/pet-game/issues/97) | Audit accessibility, play-test the word game with friends and launch it | Second game (Phase F) | F5 |
| task-100 | [#98](https://github.com/AndriiZakopets/pet-game/issues/98) | Configure oxlint and oxfmt with core purity and package-boundary rules | Bootstrap (Phase B) | B |
| task-101 | [#99](https://github.com/AndriiZakopets/pet-game/issues/99) | Gate coverage and mutation score on the functional core | Bootstrap (Phase B) | B |
| task-102 | [#100](https://github.com/AndriiZakopets/pet-game/issues/100) | Check documentation drift, task files, instruction budgets and PR bodies in CI | Bootstrap (Phase B) | B |
| task-103 | [#101](https://github.com/AndriiZakopets/pet-game/issues/101) | Enforce Conventional Commits, PR titles and pre-commit format and lint | Bootstrap (Phase B) | B |
| task-104 | [#102](https://github.com/AndriiZakopets/pet-game/issues/102) | Check the shell KB budget and the realtime wire-size budget in CI | Bootstrap (Phase B) | B |
| task-105 | [#103](https://github.com/AndriiZakopets/pet-game/issues/103) | Add the Phase B agent hooks and the tdd-core skill | Bootstrap (Phase B) | B |
| task-106 | [#104](https://github.com/AndriiZakopets/pet-game/issues/104) | Build the i18n catalog checks and the accessibility and pseudo-locale e2e checks | Bootstrap (Phase B) | B |
| task-107 | [#27](https://github.com/AndriiZakopets/pet-game/issues/27) | Migrate the backlog to GitHub Issues and freeze backlog/ | Foundation and repository readiness | A |
| task-108 | [#105](https://github.com/AndriiZakopets/pet-game/issues/105) | Trial GitHub Spec Kit on the first Phase C feature, then decide keep or drop | Platform and site (C1) | C1 |

## Epics

| Issue | Epic |
|---|---|
| [#21](https://github.com/AndriiZakopets/pet-game/issues/21) | Foundation and repository readiness |
| [#22](https://github.com/AndriiZakopets/pet-game/issues/22) | Bootstrap (Phase B) |
| [#23](https://github.com/AndriiZakopets/pet-game/issues/23) | Platform and site (C1) |
| [#24](https://github.com/AndriiZakopets/pet-game/issues/24) | Room platform (C2–C6) |
| [#25](https://github.com/AndriiZakopets/pet-game/issues/25) | First game (Phase D) |
| [#26](https://github.com/AndriiZakopets/pet-game/issues/26) | Second game (Phase F) |

## Refinement issues (new, no task file)

| Issue | Title |
|---|---|
| [#106](https://github.com/AndriiZakopets/pet-game/issues/106) | Global refinement: platform, site and both games |
| [#107](https://github.com/AndriiZakopets/pet-game/issues/107) | Detailed refinement: platform and site |
| [#108](https://github.com/AndriiZakopets/pet-game/issues/108) | Detailed refinement: first game |
| [#109](https://github.com/AndriiZakopets/pet-game/issues/109) | Detailed refinement: second game |

## Completed tasks (not migrated)

Left as files in `backlog/completed/`; dependencies on them were dropped: [task-1](completed/task-1-netcode-architecture.md), [task-2](completed/task-2-stack.md), [task-3](completed/task-3-gcp-runtime-and-deploys.md), [task-4](completed/task-4-code-hosting-ci.md), [task-5](completed/task-5-backlog-tooling.md), [task-6](completed/task-6-ai-dev-framework.md), [task-7](completed/task-7-git-workflow.md), [task-8](completed/task-8-environments-testing.md), [task-9](completed/task-9-mcp-automation.md), [task-10](completed/task-10-observability-security-cost.md), [task-11](completed/task-11-ai-rules-standards.md), [task-13](completed/task-13-platform-room-runtime.md), [task-14](completed/task-14-live-netcode-spike.md), [task-17](completed/task-17-github-remote.md), [task-18](completed/task-18-repo-hygiene-for-agents.md), [task-19](completed/task-19-docs-sync.md), [task-20](completed/task-20-deploy-spike.md).
