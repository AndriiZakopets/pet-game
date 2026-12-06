# Roadmap

## How to work through it

One foundation step = one backlog task = one fresh chat. Start each chat with:

> Work on backlog task-N. Follow AGENTS.md.

The agent researches, writes `docs/research/NNN-*.md` and a Proposed ADR. The owner reviews, decides, and the ADR becomes Accepted (or Rejected with the reason).

Recommended order: A0a first (backup), A0b and A0c any time; A1 → A1a → A1b → A2 → A3 → A3a (A1c and A1d are optional experiments), with A4, A5, A6 in parallel (no stack dependency); then A7 (after A4), A8, A9, A10, and A11 last. Repository readiness (A12–A18) runs alongside: A12, A13 and A14 any time; A15 and A16 (research, owner decides) before Phase B; A17 after A11; A18 after A13 and A14. A17's contributing guide points to A11's PR template; A18 is the first slice of A11's doc-drift checks. A5a (backlog migration to GitHub Issues) runs first now that ADR-0009 is accepted (2026-12-06), when no open PR edits task files.

## Phase A — Foundation decisions

| Step | Topic | Task | Status |
|---|---|---|---|
| A0 | Vision and constraints | — ([VISION.md](VISION.md)) | Done |
| A0a | Private GitHub repository and first push | [task-17](../backlog/completed/task-17-github-remote.md) | Done — private repo `AndriiZakopets/pet-game`, `main` pushed |
| A0b | Repository hygiene for agents: glossary, ADR-0014 status, stale branches | [task-18](../backlog/completed/task-18-repo-hygiene-for-agents.md) | Done — glossary (`docs/GLOSSARY.md`); ADR-0014 Accepted |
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
| A5 | Backlog tooling | [task-5](../backlog/completed/task-5-backlog-tooling.md) | Done — ADR-0009 Accepted (GitHub Issues and one Project) |
| A5a | Migrate the backlog to GitHub Issues and freeze `backlog/` (P0) | [task-107](../backlog/tasks/task-107-migrate-backlog-to-github-issues.md) | In Progress — dry-run plan in review |
| A6 | AI development framework | [task-6](../backlog/completed/task-6-ai-dev-framework.md) | Done — ADR-0010 Accepted; Spec Kit trial on the first Phase C feature ([task-108](../backlog/tasks/task-108-spec-kit-trial.md)) |
| A7 | Git workflow (finalize ADR-0003) | [task-7](../backlog/completed/task-7-git-workflow.md) | Done — ADR-0003 Accepted; squash-only merge setting is an owner action |
| A8 | Environments and testing strategy (incl. agent testing on real envs) | [task-8](../backlog/completed/task-8-environments-testing.md) | Done — ADR-0011 Accepted |
| A9 | MCP servers and automation security model | [task-9](../backlog/completed/task-9-mcp-automation.md) | Done — ADR-0012 Accepted; the owner merges every PR, no merge bot |
| A10 | Observability, security hardening, cost guards | [task-10](../backlog/completed/task-10-observability-security-cost.md) | Done — ADR-0013 Accepted |
| A11 | Final AI rules and standards (stack-specific) | [task-11](../backlog/completed/task-11-ai-rules-standards.md) | Done — standards, skills, subagents, agent hooks and PR template; Phase B checks specified as task-100–106; reviewed by the owner (2026-12-06) |

ADR numbers named in the open tasks (0009–0013, and 0018–0019 for task-64 and task-65) are reserved for those tasks, so parallel chats never collide.

### A12+ Repository readiness

Gaps in the repository itself, found in a review on 2026-12-06 and not covered by A0–A11. Small tasks; all should be Done before Phase B starts. (Subsection and its place in the order decided by agent (2026-12-06), confirmed by the owner 2026-12-06.)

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

Checks and agent tooling specified by task-11, built in Phase B as parts of the task-12 epic:

| Task | Topic |
|---|---|
| [task-100](../backlog/tasks/task-100-lint-config.md) | oxlint and oxfmt: core purity, package boundaries, jsx-a11y, formatjs |
| [task-101](../backlog/tasks/task-101-coverage-mutation-gates.md) | Coverage and mutation gates on the functional core |
| [task-102](../backlog/tasks/task-102-docs-drift-checks.md) | Docs drift, task lint, instruction budgets, skill lint, PR body |
| [task-103](../backlog/tasks/task-103-commit-and-pr-checks.md) | Conventional Commits, PR title, pre-commit format and lint, hook runner |
| [task-104](../backlog/tasks/task-104-size-budgets.md) | Shell KB budget and realtime wire-size budget |
| [task-105](../backlog/tasks/task-105-agent-hooks-phase-b.md) | Phase B agent hooks and the `tdd-core` skill |
| [task-106](../backlog/tasks/task-106-i18n-a11y-checks.md) | i18n catalog checks; accessibility and pseudo-locale e2e checks |

## Phase C — Platform core

Vertical slices on top of the walking skeleton, each one task and one focused chat. Dependencies inside a milestone are in each task's front matter. Tasks 21–39 are reserved for repository-readiness tasks (see Phase A → A12+ Repository readiness).

| Milestone | Delivers | Tasks | Depends on | Status |
|---|---|---|---|---|
| C1 | Platform shell, identity and game contract: UI kit, locale routing, browser identity and nickname, catalog, player settings, contract v1 and conformance kit | [task-40](../backlog/tasks/task-40-platform-ui-kit-and-layout.md), [task-41](../backlog/tasks/task-41-locale-routing-and-i18n-checks.md), [task-42](../backlog/tasks/task-42-anonymous-identity-and-nickname.md), [task-43](../backlog/tasks/task-43-game-catalog.md), [task-44](../backlog/tasks/task-44-player-settings.md), [task-45](../backlog/tasks/task-45-game-contract-v1.md) | task-12 | To Do |
| C2 | Rooms: create, join by code or link, lobby, ready-check and host controls, closing, abuse protection | [task-46](../backlog/tasks/task-46-create-room.md), [task-47](../backlog/tasks/task-47-join-by-code-and-link.md), [task-48](../backlog/tasks/task-48-lobby-view.md), [task-49](../backlog/tasks/task-49-ready-check-and-host-controls.md), [task-50](../backlog/tasks/task-50-room-closing-and-record-ttl.md), [task-51](../backlog/tasks/task-51-abuse-protection.md) | task-12, C1 | To Do |
| C3 | Starting and capacity: VM pre-start on realtime lobby create, Starting with the 90 s timeout, "all game servers are busy" | [task-52](../backlog/tasks/task-52-realtime-lobby-and-starting.md), [task-53](../backlog/tasks/task-53-capacity-busy-state.md) | C2 | To Do |
| C4 | Reconnect and seat hold: resume in every state, second-tab takeover, spectators after the seat hold, crash recovery | [task-54](../backlog/tasks/task-54-reconnect-and-tab-takeover.md), [task-55](../backlog/tasks/task-55-seat-hold-and-spectators.md), [task-56](../backlog/tasks/task-56-crash-recovery.md) | C2 (lobby) | To Do |
| C5 | Releases never drop a game: version negotiation, lobbies and joiners during a drain, N-1 suite and rollback drill | [task-57](../backlog/tasks/task-57-version-negotiation-ux.md), [task-58](../backlog/tasks/task-58-lobbies-survive-drain.md), [task-59](../backlog/tasks/task-59-compat-suite-and-rollback-drill.md) | C4 | To Do |
| C6 | Round flow and the second sync kit: results, rematch, back to lobby; `sync-event` with a hidden fixture game | [task-60](../backlog/tasks/task-60-round-end-results-rematch.md), [task-61](../backlog/tasks/task-61-sync-event-kit.md) | C2 | To Do |

The first Phase C feature (task-45, first in C1) is also the GitHub Spec Kit trial ([task-108](../backlog/tasks/task-108-spec-kit-trial.md), ADR-0010); the owner decides afterwards whether Spec Kit stays.

Accounts, friends and spectating as a feature stay in Phase E.

## Phase D — First game

The original co-op puzzle platformer (working id `skyline` until task-63 names it), on the `sync-realtime` kit and the realtime pool. D1 needs no code and can run while task-12 is built; D2 can run in parallel with Phase C.

| Milestone | Delivers | Tasks | Depends on | Status |
|---|---|---|---|---|
| D1 | Design decisions with the owner: design document, name, art and audio direction, level authoring | [task-62](../backlog/tasks/task-62-game-design-doc.md), [task-63](../backlog/tasks/task-63-game-name.md), [task-64](../backlog/tasks/task-64-art-audio-direction.md), [task-65](../backlog/tasks/task-65-level-authoring-decision.md) | none (can run during task-12) | To Do |
| D2 | Engine: determinism harness, level format and tiles, movement and assists, stacking, codecs within the wire budget, crates | [task-66](../backlog/tasks/task-66-determinism-harness.md), [task-67](../backlog/tasks/task-67-level-format-and-tiles.md), [task-68](../backlog/tasks/task-68-movement-and-assists.md), [task-69](../backlog/tasks/task-69-player-stacking.md), [task-71](../backlog/tasks/task-71-game-codecs-and-egress.md), [task-70](../backlog/tasks/task-70-crates-and-pushing.md) | task-12; task-62 for movement rules | To Do |
| D3 | Mechanics: buttons, plates and gates; key and door; moving platforms; all-at-exit, respawn and level sequence | [task-72](../backlog/tasks/task-72-buttons-plates-gates.md), [task-73](../backlog/tasks/task-73-key-and-door.md), [task-74](../backlog/tasks/task-74-moving-platforms.md), [task-75](../backlog/tasks/task-75-exit-and-level-flow.md) | D2 | To Do |
| D4 | Client and platform integration: game on the realtime pool, renderer and camera, input actions, HUD and menu, audio and visual cues | [task-76](../backlog/tasks/task-76-game-definition-realtime-pool.md), [task-77](../backlog/tasks/task-77-renderer-and-camera.md), [task-78](../backlog/tasks/task-78-input-actions.md), [task-79](../backlog/tasks/task-79-hud-and-game-menu.md), [task-80](../backlog/tasks/task-80-audio-and-visual-cues.md) | D3, task-44, task-45, task-55, task-60, task-63 | To Do |
| D5 | Content and launch: art and sound, launch levels, bots in release tests, accessibility audit, play test, launch | [task-81](../backlog/tasks/task-81-content-pass-art-audio.md), [task-82](../backlog/tasks/task-82-launch-levels.md), [task-83](../backlog/tasks/task-83-game-bots-and-release-smoke.md), [task-84](../backlog/tasks/task-84-game-launch.md) | D1, D3, D4 | To Do |

Suggested order after task-12, two tracks at once: platform C1 (task-45 first) → C2 → C4 → C3 → C5 → C6, and game D1 (with the owner) → D2 → D3; they meet in D4 (needs task-44, task-45, task-55, task-60, task-63), then D5.

## Phase F — Second game

An original team word-explaining party game (working id `team-words` until task-86 names it): one player explains a hidden word without saying it, teammates guess aloud before the turn timer ends. Event-driven, so it runs on the standard pool with the `sync-event` kit and needs no realtime VM. Phase F keeps the letter after Phase D so Phase E stays "Later" and every existing "Phase E" reference stays true (decided by agent (2026-12-06), confirmed by the owner 2026-12-06).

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
