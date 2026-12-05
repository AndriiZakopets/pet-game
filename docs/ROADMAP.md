# Roadmap

## How to work through it

One foundation step = one backlog task = one fresh chat. Start each chat with:

> Work on backlog task-N. Follow AGENTS.md.

The agent researches, writes `docs/research/NNN-*.md` and a Proposed ADR. The owner reviews, decides, and the ADR becomes Accepted (or Rejected with the reason).

Recommended order: A1 → A2 → A3, with A4, A5, A6 in parallel (no stack dependency); then A7 (after A4), A8, A9, A10, and A11 last.

## Phase A — Foundation decisions

| Step | Topic | Task | Status |
|---|---|---|---|
| A0 | Vision and constraints | — ([VISION.md](VISION.md)) | Done |
| A1 | Multiplayer architecture and netcode (+ throwaway prototype) | [task-1](../backlog/tasks/task-1-netcode-architecture.md) | To Do |
| A2 | Stack (languages, frameworks, rendering, i18n library, test tooling) | [task-2](../backlog/tasks/task-2-stack.md) | To Do |
| A3 | Google Cloud runtime and session-safe deploy strategy | [task-3](../backlog/tasks/task-3-gcp-runtime-and-deploys.md) | To Do |
| A4 | Code hosting and CI/CD | [task-4](../backlog/tasks/task-4-code-hosting-ci.md) | To Do |
| A5 | Backlog tooling | [task-5](../backlog/tasks/task-5-backlog-tooling.md) | To Do |
| A6 | AI development framework | [task-6](../backlog/tasks/task-6-ai-dev-framework.md) | To Do |
| A7 | Git workflow (finalize ADR-0003) | [task-7](../backlog/tasks/task-7-git-workflow.md) | To Do |
| A8 | Environments and testing strategy (incl. agent testing on real envs) | [task-8](../backlog/tasks/task-8-environments-testing.md) | To Do |
| A9 | MCP servers and automation security model | [task-9](../backlog/tasks/task-9-mcp-automation.md) | To Do |
| A10 | Observability, security hardening, cost guards | [task-10](../backlog/tasks/task-10-observability-security-cost.md) | To Do |
| A11 | Final AI rules and standards (stack-specific) | [task-11](../backlog/tasks/task-11-ai-rules-standards.md) | To Do |

ADR numbers named in the tasks (0005–0013) are reserved for those tasks, so parallel chats never collide.

## Phase B — Bootstrap

[Task-12](../backlog/tasks/task-12-walking-skeleton.md). Monorepo skeleton, tooling, CI, infrastructure as code, environments, and a **walking skeleton**: a room where two squares jump on each other, shipped PR → preview → staging → production, with an automated "deploy mid-game, game continues" test passing.

## Phase C — Platform core (ideas)

- Game catalog page.
- Anonymous identity: nickname + session token; account abstraction for later.
- Create room, join by code or link, lobby, ready-check, host controls.
- Reconnect after network loss or release.
- Game contract: how a game package registers, receives players, starts/ends rounds.
- Language switcher, accessibility settings (reduced motion, remappable keys).

## Phase D — First game (ideas)

- Platformer engine: deterministic fixed-step physics, player stacking, pushing.
- Mechanics: shared key, doors, buttons, moving platforms, "everyone must be at the exit".
- Level format and maybe a simple level editor.
- Keyboard and gamepad input via input actions.
- Original art, audio, name.

## Phase E — Later (ideas)

- Optional accounts, friends list, stats.
- More games.
- Mobile/touch adaptation per game.
- Spectators, voice chat.
- More locales.
