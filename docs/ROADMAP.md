# Roadmap

## How to work through it

One foundation step = one backlog task = one fresh chat. Start each chat with:

> Work on backlog task-N. Follow AGENTS.md.

The agent researches, writes `docs/research/NNN-*.md` and a Proposed ADR. The owner reviews, decides, and the ADR becomes Accepted (or Rejected with the reason).

Recommended order: A0a first (backup), A0b and A0c any time; A1 → A1a → A1b → A2 → A3 → A3a (A1c and A1d are optional experiments), with A4, A5, A6 in parallel (no stack dependency); then A7 (after A4), A8, A9, A10, and A11 last. Repository readiness (A12–A18) runs alongside: A12, A13 and A14 any time; A15 and A16 (research, owner decides) before Phase B; A17 after A11; A18 after A13 and A14. A17's contributing guide points to A11's PR template; A18 is the first slice of A11's doc-drift checks.

## Phase A — Foundation decisions

| Step | Topic | Task | Status |
|---|---|---|---|
| A0 | Vision and constraints | — ([VISION.md](VISION.md)) | Done |
| A0a | Private GitHub repository and first push | [task-17](../backlog/completed/task-17-github-remote.md) | Done — private repo `AndriiZakopets/pet-game`, `main` pushed |
| A0b | Repository hygiene for agents: glossary, ADR-0014 status, stale branches | [task-18](../backlog/tasks/task-18-repo-hygiene-for-agents.md) | In Progress — glossary done (`docs/GLOSSARY.md`); ADR-0014 status awaits the owner |
| A0c | Sync living docs with accepted ADRs; make the docs-current rule concrete | [task-19](../backlog/completed/task-19-docs-sync.md) | Done |
| A1 | Multiplayer architecture and netcode (+ throwaway prototype) | [task-1](../backlog/completed/task-1-netcode-architecture.md) | Done — ADR-0005 Accepted |
| A1a | Live netcode test on a real server, WebSocket vs UDP (temporary VM) | [task-14](../backlog/completed/task-14-live-netcode-spike.md) | Done — verdict given, temporary cloud resources removed (re-creatable with `prototypes/netcode/deploy/gcp.sh setup`) |
| A1c | Experiment: player-hosted rooms (host runs the room, peers over WebRTC) | [task-15](../backlog/tasks/task-15-player-hosted-rooms.md) | To Do |
| A1d | Spike: Rust simulation and room server, WebAssembly on the client (only if a trigger fires) | [task-16](../backlog/tasks/task-16-rust-wasm-spike.md) | To Do |
| A1b | Platform room runtime vs per-game sync models (realtime vs event-driven games) | [task-13](../backlog/completed/task-13-platform-room-runtime.md) | Done — ADR-0017 Accepted |
| A2 | Stack (languages, frameworks, rendering, i18n library, test tooling) | [task-2](../backlog/completed/task-2-stack.md) | Done — ADR-0006 Accepted |
| A3 | Google Cloud runtime and session-safe deploy strategy | [task-3](../backlog/completed/task-3-gcp-runtime-and-deploys.md) | Done — ADR-0007 Accepted |
| A3a | Live deploy spike: redeploy while a bot plays, on Cloud Run and the realtime VM (temporary cloud resources) | [task-20](../backlog/completed/task-20-deploy-spike.md) | Done — results in research 003 |
| A4 | Code hosting and CI/CD | [task-4](../backlog/completed/task-4-code-hosting-ci.md) | Done — ADR-0008 Accepted; GitHub Actions, local hooks guard `main` |
| A5 | Backlog tooling | [task-5](../backlog/tasks/task-5-backlog-tooling.md) | In review — ADR-0009 Proposed |
| A6 | AI development framework | [task-6](../backlog/tasks/task-6-ai-dev-framework.md) | In review — ADR-0010 Proposed |
| A7 | Git workflow (finalize ADR-0003) | [task-7](../backlog/tasks/task-7-git-workflow.md) | In review — ADR-0003 final draft (Proposed) |
| A8 | Environments and testing strategy (incl. agent testing on real envs) | [task-8](../backlog/tasks/task-8-environments-testing.md) | To Do |
| A9 | MCP servers and automation security model | [task-9](../backlog/tasks/task-9-mcp-automation.md) | In review — ADR-0012 Proposed |
| A10 | Observability, security hardening, cost guards | [task-10](../backlog/tasks/task-10-observability-security-cost.md) | To Do |
| A11 | Final AI rules and standards (stack-specific) | [task-11](../backlog/tasks/task-11-ai-rules-standards.md) | To Do |

ADR numbers named in the open tasks (0009–0013) are reserved for those tasks, so parallel chats never collide.

### A12+ Repository readiness

Gaps in the repository itself, found in a review on 2026-12-06 and not covered by A0–A11. Small tasks; all should be Done before Phase B starts. (Subsection and its place in the order decided by agent (2026-12-06), owner to confirm.)

| Step | Topic | Task | Status |
|---|---|---|---|
| A12 | Line-ending, binary-file and file-mode policy for a Windows dev machine; Git LFS decision | [task-21](../backlog/tasks/task-21-line-endings-and-file-modes.md) | To Do |
| A13 | Secret scanning in the local hooks (no paid GitHub features); CI scan spec | [task-22](../backlog/tasks/task-22-secret-scanning.md) | To Do |
| A14 | GitHub repository and account settings baseline (owner applies) | [task-23](../backlog/tasks/task-23-github-settings-baseline.md) | To Do |
| A15 | Dependency update and vulnerability scanning automation | [task-24](../backlog/tasks/task-24-dependency-updates.md) | To Do |
| A16 | Project license and third-party license policy (owner decides) | [task-25](../backlog/tasks/task-25-license-policy.md) | To Do |
| A17 | Contributing guide and security policy | [task-26](../backlog/tasks/task-26-contribution-files.md) | To Do |
| A18 | Minimal docs and secrets CI on every pull request | [task-27](../backlog/tasks/task-27-docs-ci.md) | To Do |

## Phase B — Bootstrap

[Task-12](../backlog/tasks/task-12-walking-skeleton.md). Monorepo skeleton, tooling, CI, infrastructure as code, environments, and a **walking skeleton**: a room where two squares jump on each other, shipped PR → preview → staging → production, with an automated "deploy mid-game, game continues" test passing.

## Phase C — Platform core (ideas)

- Game catalog page.
- Anonymous browser identity: `playerId` + `identityToken` and a nickname (ADR-0017); account abstraction for later.
- Create room, join by code or link, lobby, ready-check, host controls.
- Reconnect after network loss or release; seat hold, then absent players become spectators (ADR-0017).
- Game contract: how a game package registers, receives players, starts/ends rounds, and picks its sync model (designed in task-13, ADR-0017).
- Language switcher, accessibility settings (reduced motion, remappable keys).

## Phase D — First game (ideas)

- Platformer engine: deterministic fixed-step physics, player stacking, pushing.
- Mechanics: shared key, doors, buttons, moving platforms, "everyone must be at the exit".
- Level format and maybe a simple level editor.
- Keyboard and gamepad input via input actions.
- Original art, audio, name.

## Phase F — Second game

An original team word-explaining party game (working id `team-words` until task-86 names it): one player explains a hidden word without saying it, teammates guess aloud before the turn timer ends. Event-driven, so it runs on the standard pool with the `sync-event` kit and needs no realtime VM. Phase F keeps the letter after Phase D so Phase E stays "Later" and every existing "Phase E" reference stays true (decided by agent (2026-12-06), owner to confirm).

F1 and task-88 need no code and can start any time; task-87, task-89 and task-90 need the repository and CI from task-12; F3 needs the `sync-event` kit (task-61); F4 and F5 start only after the platform milestones C1, C2, C4, C5 and C6 are done.

| Milestone | Delivers | Tasks | Depends on | Status |
|---|---|---|---|---|
| F1 | Design decisions with the owner: rules and trust model, name | [task-85](../backlog/tasks/task-85-word-game-design-doc.md), [task-86](../backlog/tasks/task-86-word-game-name.md) | none | To Do |
| F2 | Word content: pack format, validator and live-room safety (Proposed ADR), licensing and curation policy, Ukrainian and English launch packs | [task-87](../backlog/tasks/task-87-word-pack-format-and-versioning.md), [task-88](../backlog/tasks/task-88-word-list-licensing-and-curation.md), [task-89](../backlog/tasks/task-89-ukrainian-launch-word-pack.md), [task-90](../backlog/tasks/task-90-english-launch-word-pack.md) | task-85; task-12 (task-87, task-89, task-90) | To Do |
| F3 | Rules as a pure core: setup, teams and rotation; turn, marking, final word, review and scoring | [task-91](../backlog/tasks/task-91-word-game-core-setup-teams-rotation.md), [task-92](../backlog/tasks/task-92-word-game-core-turn-scoring.md) | F1, task-87, task-61 | To Do |
| F4 | Platform integration and client: definition on the standard pool with per-seat views and absences, team setup, turn views and scoreboard, adjustable timing, localization | [task-93](../backlog/tasks/task-93-word-game-definition-views-absences.md), [task-94](../backlog/tasks/task-94-word-game-team-setup-ui.md), [task-95](../backlog/tasks/task-95-word-game-turn-views-and-scoreboard.md), [task-96](../backlog/tasks/task-96-word-game-adjustable-timing.md), [task-97](../backlog/tasks/task-97-word-game-localization-and-rules-text.md) | F3, C1, C2, C4, C6 (task-40, task-41, task-44, task-45, task-48, task-49, task-55, task-60, task-61) | To Do |
| F5 | Bots in CI and release tests, accessibility audit, play test, launch | [task-98](../backlog/tasks/task-98-word-game-bots-and-release-tests.md), [task-99](../backlog/tasks/task-99-word-game-audit-playtest-launch.md) | F2, F4, C5 (task-58, task-59) | To Do |

Suggested order: F1 and task-88 any time, the rest of F2 once task-12 is done, alongside Phase C or D; F3 as soon as task-61 lands; F4 and F5 after the platform track reaches C6. Phase D and Phase F share no tasks and can run in either order once the platform is ready.

## Phase E — Later (ideas)

- Optional accounts, friends list, stats.
- More games after the second game (Phase F).
- Mobile/touch adaptation per game.
- Spectating as a feature (joining only to watch), voice chat.
- More locales.
