# Roadmap

## How to work through it

Tasks live in GitHub Issues (ADR-0009, `backlog/README.md`): every phase below has an **epic** issue, every step is a **milestone**, and the issues carry status, priority and blockers; the Project [pet-game](https://github.com/users/AndriiZakopets/projects/1) is the board. This file keeps the phases, their order and the dependencies between milestones; per-task status lives in the issues, and closed steps carry a one-line outcome. One task = one issue = one fresh chat. Start each chat with:

> Work on #N (or: take the next task). Follow AGENTS.md.

Old `task-N` names map to issues in [backlog/MIGRATED.md](../backlog/MIGRATED.md). For a foundation step, the agent researches, writes `docs/research/NNN-*.md` and a Proposed ADR. The owner reviews, decides, and the ADR becomes Accepted (or Rejected with the reason).

Recommended order: A0a first (backup), A0b and A0c any time; A1 → A1a → A1b → A2 → A3 → A3a (A1c and A1d are not planned), with A4, A5, A6 in parallel (no stack dependency); then A7 (after A4), A8, A9, A10, and A11 last. Repository readiness (A12–A19) runs alongside: A12, A13 and A14 any time; A15 and A16 (research, owner decides) before Phase B; A17 after A11; A18 after A13 and A14. A17's contributing guide points to A11's PR template; A18 is the first slice of A11's doc-drift checks. A5a (backlog migration to GitHub Issues) ran first after ADR-0009 was accepted (2026-12-06). Phase A and A12+ are done (epic [#21](https://github.com/AndriiZakopets/pet-game/issues/21) closed 2026-12-07); the reference research issues ([#122](https://github.com/AndriiZakopets/pet-game/issues/122), [#123](https://github.com/AndriiZakopets/pet-game/issues/123), [#124](https://github.com/AndriiZakopets/pet-game/issues/124)) are done (2026-12-08); next is the MVP demo (below, owner 2026-12-12), then the rest of Phase B ([#28](https://github.com/AndriiZakopets/pet-game/issues/28)). The refinement sessions (global [#106](https://github.com/AndriiZakopets/pet-game/issues/106), per area [#107](https://github.com/AndriiZakopets/pet-game/issues/107)–[#109](https://github.com/AndriiZakopets/pet-game/issues/109)) keep the research's open questions and run when their area is next, not all games at once (owner, 2026-12-08).

## MVP demo (current track)

Owner, 2026-12-12: the shortest path to a demo of the first game with **one level** that friends play together in production comes before the rest of Phases C and D. Decisions: up to 8 players; the level's co-op mechanics are stacking plus a button and a gate; simple coloured shapes, no sound; the global refinement [#106](https://github.com/AndriiZakopets/pet-game/issues/106) waits until after the MVP, and [#107](https://github.com/AndriiZakopets/pet-game/issues/107) and [#108](https://github.com/AndriiZakopets/pet-game/issues/108) had an MVP pass and stay open for the full refinement.

The MVP issues are priority p1 and blocked only by each other:

- **Platform:** [#43](https://github.com/AndriiZakopets/pet-game/issues/43) game contract in code, [#50](https://github.com/AndriiZakopets/pet-game/issues/50) VM pre-start, [#258](https://github.com/AndriiZakopets/pet-game/issues/258) nickname (slice of [#40](https://github.com/AndriiZakopets/pet-game/issues/40)), [#259](https://github.com/AndriiZakopets/pet-game/issues/259) home-page entry and Create room page (slice of [#41](https://github.com/AndriiZakopets/pet-game/issues/41)).
- **First game:** [#260](https://github.com/AndriiZakopets/pet-game/issues/260) demo design document (slice of [#60](https://github.com/AndriiZakopets/pet-game/issues/60)), [#61](https://github.com/AndriiZakopets/pet-game/issues/61) name, [#63](https://github.com/AndriiZakopets/pet-game/issues/63) level authoring, [#64](https://github.com/AndriiZakopets/pet-game/issues/64) determinism harness, [#65](https://github.com/AndriiZakopets/pet-game/issues/65) level format and tiles, [#66](https://github.com/AndriiZakopets/pet-game/issues/66) movement, [#67](https://github.com/AndriiZakopets/pet-game/issues/67) stacking, [#69](https://github.com/AndriiZakopets/pet-game/issues/69) codecs, [#70](https://github.com/AndriiZakopets/pet-game/issues/70) buttons and gates, [#73](https://github.com/AndriiZakopets/pet-game/issues/73) exit, respawn and restart, [#74](https://github.com/AndriiZakopets/pet-game/issues/74) on the realtime pool, [#75](https://github.com/AndriiZakopets/pet-game/issues/75) renderer with placeholder shapes, [#261](https://github.com/AndriiZakopets/pet-game/issues/261) keyboard (slice of [#76](https://github.com/AndriiZakopets/pet-game/issues/76)), [#262](https://github.com/AndriiZakopets/pet-game/issues/262) menu and player list (slice of [#77](https://github.com/AndriiZakopets/pet-game/issues/77)), [#263](https://github.com/AndriiZakopets/pet-game/issues/263) the demo level (slice of [#80](https://github.com/AndriiZakopets/pet-game/issues/80)).

**After the MVP:** each sliced issue stays open for its full version; the issues the MVP stopped waiting for ([#42](https://github.com/AndriiZakopets/pet-game/issues/42), [#47](https://github.com/AndriiZakopets/pet-game/issues/47), [#53](https://github.com/AndriiZakopets/pet-game/issues/53), [#68](https://github.com/AndriiZakopets/pet-game/issues/68)) say on the issue what to reconnect; everything else in C1–C6 and D1–D5 continues in the order below, after [#106](https://github.com/AndriiZakopets/pet-game/issues/106)–[#108](https://github.com/AndriiZakopets/pet-game/issues/108).

## Phase A — Foundation decisions

Epic [#21](https://github.com/AndriiZakopets/pet-game/issues/21) (Foundation and repository readiness), milestone [A](https://github.com/AndriiZakopets/pet-game/milestone/1). Rows of open steps link their issue, which holds the status.

| Step | Topic | Task | Status |
|---|---|---|---|
| A0 | Vision and constraints | — ([VISION.md](VISION.md)) | Done |
| A0a | Private GitHub repository and first push | [task-17](../backlog/completed/task-17-github-remote.md) | Done — private repo `AndriiZakopets/pet-game`, `main` pushed; public since 2026-12-11 ([#216](https://github.com/AndriiZakopets/pet-game/issues/216)) |
| A0b | Repository hygiene for agents: glossary, ADR-0014 status, stale branches | [task-18](../backlog/completed/task-18-repo-hygiene-for-agents.md) | Done — glossary (`docs/GLOSSARY.md`); ADR-0014 Accepted |
| A0c | Sync living docs with accepted ADRs; make the docs-current rule concrete | [task-19](../backlog/completed/task-19-docs-sync.md) | Done |
| A1 | Multiplayer architecture and netcode (+ throwaway prototype) | [task-1](../backlog/completed/task-1-netcode-architecture.md) | Done — ADR-0005 Accepted |
| A1a | Live netcode test on a real server, WebSocket vs UDP (temporary VM) | [task-14](../backlog/completed/task-14-live-netcode-spike.md) | Done — verdict given, temporary cloud resources removed (re-creatable with `prototypes/netcode/deploy/gcp.sh setup` from git history; the prototype was deleted by [#28](https://github.com/AndriiZakopets/pet-game/issues/28)) |
| A1c | Experiment: player-hosted rooms (host runs the room, peers over WebRTC) | [#29](https://github.com/AndriiZakopets/pet-game/issues/29) | Not planned (owner, 2026-12-07); reopen if needed |
| A1d | Spike: Rust simulation and room server, WebAssembly on the client (only if a trigger fires) | [#30](https://github.com/AndriiZakopets/pet-game/issues/30) | Not planned (owner, 2026-12-07); reopen if needed |
| A1b | Platform room runtime vs per-game sync models (realtime vs event-driven games) | [task-13](../backlog/completed/task-13-platform-room-runtime.md) | Done — ADR-0017 Accepted |
| A2 | Stack (languages, frameworks, rendering, i18n library, test tooling) | [task-2](../backlog/completed/task-2-stack.md) | Done — ADR-0006 Accepted |
| A3 | Google Cloud runtime and session-safe deploy strategy | [task-3](../backlog/completed/task-3-gcp-runtime-and-deploys.md) | Done — ADR-0007 Accepted |
| A3a | Live deploy spike: redeploy while a bot plays, on Cloud Run and the realtime VM (temporary cloud resources) | [task-20](../backlog/completed/task-20-deploy-spike.md) | Done — results in research 003 |
| A4 | Code hosting and CI/CD | [task-4](../backlog/completed/task-4-code-hosting-ci.md) | Done — ADR-0008 Accepted; GitHub Actions, local hooks guard `main` |
| A5 | Backlog tooling | [task-5](../backlog/completed/task-5-backlog-tooling.md) | Done — ADR-0009 Accepted (GitHub Issues and one Project) |
| A5a | Migrate the backlog to GitHub Issues and freeze `backlog/` (P0) | [#27](https://github.com/AndriiZakopets/pet-game/issues/27) | Done with its PR — 79 tasks migrated; map in [backlog/MIGRATED.md](../backlog/MIGRATED.md) |
| A6 | AI development framework | [task-6](../backlog/completed/task-6-ai-dev-framework.md) | Done — ADR-0010 Accepted; the Spec Kit trial was dropped (owner, 2026-12-12, [#105](https://github.com/AndriiZakopets/pet-game/issues/105)): specs stay in the in-house lane F |
| A7 | Git workflow (finalize ADR-0003) | [task-7](../backlog/completed/task-7-git-workflow.md) | Done — ADR-0003 Accepted; squash-only merge setting applied by the owner 2026-12-07 ([github-settings.md](runbooks/github-settings.md)) |
| A8 | Environments and testing strategy (incl. agent testing on real envs) | [task-8](../backlog/completed/task-8-environments-testing.md) | Done — ADR-0011 Accepted |
| A9 | MCP servers and automation security model | [task-9](../backlog/completed/task-9-mcp-automation.md) | Done — ADR-0012 Accepted; no merge bot. Merging moved to agents after an independent review (ADR-0021, [#117](https://github.com/AndriiZakopets/pet-game/issues/117)); agents use the owner's `gh` login, no GitHub MCP server (ADR-0022, [#33](https://github.com/AndriiZakopets/pet-game/issues/33)) |
| A10 | Observability, security hardening, cost guards | [task-10](../backlog/completed/task-10-observability-security-cost.md) | Done — ADR-0013 Accepted |
| A11 | Final AI rules and standards (stack-specific) | [task-11](../backlog/completed/task-11-ai-rules-standards.md) | Done — standards, skills, subagents, agent hooks and PR template; Phase B checks specified as [#98](https://github.com/AndriiZakopets/pet-game/issues/98), [#99](https://github.com/AndriiZakopets/pet-game/issues/99), [#100](https://github.com/AndriiZakopets/pet-game/issues/100), [#101](https://github.com/AndriiZakopets/pet-game/issues/101), [#102](https://github.com/AndriiZakopets/pet-game/issues/102), [#103](https://github.com/AndriiZakopets/pet-game/issues/103), [#104](https://github.com/AndriiZakopets/pet-game/issues/104); reviewed by the owner (2026-12-06) |

ADR-0018 is reserved for [#62](https://github.com/AndriiZakopets/pet-game/issues/62) (art and audio direction) so parallel chats never collide. Level authoring ([#63](https://github.com/AndriiZakopets/pet-game/issues/63)): done, ADR-0019 Accepted (2026-12-13): levels are drawn in Tiled and converted by a pure converter with committed output, built by [#292](https://github.com/AndriiZakopets/pet-game/issues/292) in `games/hurtom/levels` before the demo level [#263](https://github.com/AndriiZakopets/pet-game/issues/263).

### A12+ Repository readiness

Epic [#21](https://github.com/AndriiZakopets/pet-game/issues/21), milestone [A12+](https://github.com/AndriiZakopets/pet-game/milestone/2), priority p1.

Gaps in the repository itself, found in a review on 2026-12-06 and not covered by A0–A11. Small tasks; all Done by 2026-12-07, when epic #21 closed. (Subsection and its place in the order decided by agent (2026-12-06), confirmed by the owner 2026-12-06.)

| Step | Topic | Issue |
|---|---|---|
| A12 | Line-ending, binary-file and file-mode policy for a Windows dev machine; Git LFS decision — Done, `scripts/check-file-policy.sh`; Git LFS not now, reopened by a binary file over 5 MiB or 200 MiB of binaries in the tree | [#31](https://github.com/AndriiZakopets/pet-game/issues/31) |
| A13 | Secret scanning in the local hooks (no paid GitHub features); CI scan spec — Done, gitleaks in the `pre-commit` and `pre-push` hooks (`.gitleaks.toml`, `.githooks/hooks.test.sh`) | [#32](https://github.com/AndriiZakopets/pet-game/issues/32) |
| A14 | GitHub repository and account settings baseline (owner applies) — Done, [runbook](runbooks/github-settings.md); agents keep the owner's `gh` login (ADR-0022) | [#33](https://github.com/AndriiZakopets/pet-game/issues/33) |
| A15 | Dependency update and vulnerability scanning automation — Done, ADR-0020 Accepted (Dependabot monthly, `pnpm audit`) | [#34](https://github.com/AndriiZakopets/pet-game/issues/34) |
| A16 | Project license and third-party license policy — Done, ADR-0023 Accepted (all rights reserved, permissive dependencies only) | [#35](https://github.com/AndriiZakopets/pet-game/issues/35) |
| A17 | Contributing guide (security policy dropped by the owner, 2026-12-07) — Done, [CONTRIBUTING.md](../CONTRIBUTING.md) | [#36](https://github.com/AndriiZakopets/pet-game/issues/36) |
| A18 | Minimal docs and secrets CI on every pull request — Done, `.github/workflows/docs.yml` (links, ADR index, file policy, gitleaks; folded into `.github/workflows/ci.yml` → `checks` by [#28](https://github.com/AndriiZakopets/pet-game/issues/28)) | [#37](https://github.com/AndriiZakopets/pet-game/issues/37) |
| A19 | Agents merge their own PRs after an independent review loop — Done, ADR-0021 Accepted (`review-change` skill) | [#117](https://github.com/AndriiZakopets/pet-game/issues/117) |

Also in the milestone: [#118](https://github.com/AndriiZakopets/pet-game/issues/118), proportionate security and process in the vision and a trimmed backlog — Done.

## Phase B — Bootstrap

Epic [#22](https://github.com/AndriiZakopets/pet-game/issues/22), milestone [B](https://github.com/AndriiZakopets/pet-game/milestone/3). The walking skeleton ([#28](https://github.com/AndriiZakopets/pet-game/issues/28)): monorepo skeleton, tooling, CI, infrastructure as code, environments, and a **walking skeleton**: a room where two squares jump on each other, shipped PR → preview → staging → production, with an automated "deploy mid-game, game continues" test passing.

#28 is too big for one pull request, so it ships in eight slices, each a sub-issue of #28 (owner, 2026-12-08):

1. **Monorepo skeleton and CI checks** ([#136](https://github.com/AndriiZakopets/pet-game/issues/136)) — the first #28 PR: pnpm 12 workspace with catalogs, TypeScript 7 project references, Turborepo, oxfmt and a baseline oxlint config, Vitest and fast-check, `packages/room-core` (room codes), `pnpm run setup` and `pnpm verify`, `ci.yml` (`affected`, `checks`; replaces `docs.yml`), the license check, `pnpm audit`, `audit.yml`, Dependabot for npm; `prototypes/netcode/` deleted.
2. **Platform web shell** ([#137](https://github.com/AndriiZakopets/pet-game/issues/137)): `apps/web` (Vite, React, React Aria, react-intl, React Router: ADR-0024 Accepted), uk/en switch, Playwright and axe e2e in `ci.yml`, the third-party licenses file; deletes `prototypes/stack-spike/`.
3. **Rooms on the standard pool, locally** ([#138](https://github.com/AndriiZakopets/pet-game/issues/138)): `room-core`, `room-protocol`, `game-contract`, `transport-ws`, `packages/room-server`, `apps/room-server-standard`, file `RoomStore`; create a room and join by code from the web shell; `pnpm dev` also starts the room server.
4. **Two squares on the realtime pool, locally** ([#139](https://github.com/AndriiZakopets/pet-game/issues/139)): `sync-realtime`, `transport-webrtc`, `apps/room-server-realtime`, `games/probe`, the start hand-off, the bot CLI, replay hashes in three browsers; in three stacked PRs: the pure cores with the golden replays ([#148](https://github.com/AndriiZakopets/pet-game/pull/148), merged), then the room servers with the start hand-off and the bots ([#149](https://github.com/AndriiZakopets/pet-game/pull/149), merged), then play in the browser with the two-player e2e.
5. **Infrastructure as code** ([#140](https://github.com/AndriiZakopets/pet-game/issues/140)): `infra/bootstrap` and `infra/envs/{nonprod,prod}` in OpenTofu (budgets, workload identity, DNS, hosting headers, `agent-reader`), applied by the owner.
6. **Preview and release pipelines** ([#141](https://github.com/AndriiZakopets/pet-game/issues/141)): the `preview` job, `release.yml`, release-please, manifests, the VM supervisor, promotion and rollback; deletes `prototypes/deploy-spike/`. Outcome: every PR gets a preview (switched off in [#202](https://github.com/AndriiZakopets/pet-game/issues/202) to save Actions minutes, on again since the repository went public, [#216](https://github.com/AndriiZakopets/pet-game/issues/216)), every merge releases staging (dark deploy, smoke, canary, promote), a Release PR promotes the same digests to production; the realtime VM runs builds side by side under a supervisor; departures from the ADRs are in ADR-0027 (Accepted 2026-12-10).
7. **Release harness** ([#142](https://github.com/AndriiZakopets/pet-game/issues/142)): `tests/release` (Forms A and B), the `compat` job, the deploy-during-game test and the weekly rollback drill.
8. **Cost guards and observability** ([#143](https://github.com/AndriiZakopets/pet-game/issues/143)): the guard function, log exclusions, metrics, dashboard, alerts, and the measured monthly cost.

Slices 2–4 build on each other; slice 5 needs only slice 1; slice 6 needs 4 and 5; slices 7 and 8 need 6.

The checks and agent tooling specified by task-11 are sibling issues under the same epic, each blocked by the slice it needs (owner, 2026-12-08): [#136](https://github.com/AndriiZakopets/pet-game/issues/136) (pnpm toolchain and `ci.yml`) for #98, #99, #100, #101 and #103; [#137](https://github.com/AndriiZakopets/pet-game/issues/137) (the web shell) for #102 and #104: oxlint and oxfmt ([#98](https://github.com/AndriiZakopets/pet-game/issues/98)); coverage and mutation gates ([#99](https://github.com/AndriiZakopets/pet-game/issues/99)); docs drift, issue-structure check, instruction budgets, skill lint and PR body ([#100](https://github.com/AndriiZakopets/pet-game/issues/100)); Conventional Commits, PR title and staged format and lint checks, no hook runner ([#101](https://github.com/AndriiZakopets/pet-game/issues/101)); size budgets ([#102](https://github.com/AndriiZakopets/pet-game/issues/102)); Phase B agent hooks and `tdd-core` ([#103](https://github.com/AndriiZakopets/pet-game/issues/103)); i18n and accessibility checks ([#104](https://github.com/AndriiZakopets/pet-game/issues/104)).

Process first (owner, 2026-12-09): one agent runs a task end to end with the `run-task` skill and owner checkpoints ([#152](https://github.com/AndriiZakopets/pet-game/issues/152), ADR-0025 Accepted 2026-12-10).

## Phase C — Platform core

Vertical slices on top of the walking skeleton, each one issue and one focused chat. Epics [#23](https://github.com/AndriiZakopets/pet-game/issues/23) (Platform and site, C1) and [#24](https://github.com/AndriiZakopets/pet-game/issues/24) (Room platform, C2–C6). Dependencies inside a milestone are blocked-by links on the issues. Platform work starts with research into the reference site's platform flow ([#123](https://github.com/AndriiZakopets/pet-game/issues/123)), which feeds the platform and site refinement ([#107](https://github.com/AndriiZakopets/pet-game/issues/107)), held when this area is next (an MVP pass ran on 2026-12-12, see MVP demo), and the global one ([#106](https://github.com/AndriiZakopets/pet-game/issues/106), which uses all three reference research issues and no longer gates the area refinements, owner 2026-12-08).

| Milestone | Delivers | Depends on |
|---|---|---|
| [C1](https://github.com/AndriiZakopets/pet-game/milestone/4) | Platform shell, identity and game contract: UI kit, locale routing, browser identity and nickname, catalog, player settings, contract v1 and conformance kit | [#28](https://github.com/AndriiZakopets/pet-game/issues/28); the reference research ([#123](https://github.com/AndriiZakopets/pet-game/issues/123)), then the platform refinement ([#107](https://github.com/AndriiZakopets/pet-game/issues/107)) |
| [C2](https://github.com/AndriiZakopets/pet-game/milestone/5) | Rooms: create, join by code or link, lobby, ready-check and host controls, closing, abuse protection | [#28](https://github.com/AndriiZakopets/pet-game/issues/28), C1 |
| [C3](https://github.com/AndriiZakopets/pet-game/milestone/6) | Starting and capacity: VM pre-start on realtime lobby create, Starting with the 90 s timeout, "all game servers are busy" | C2 |
| [C4](https://github.com/AndriiZakopets/pet-game/milestone/7) | Reconnect and seat hold: resume in every state, second-tab takeover, spectators after the seat hold, crash recovery | C2 (lobby) |
| [C5](https://github.com/AndriiZakopets/pet-game/milestone/8) | Releases never drop a game: version negotiation, lobbies and joiners during a drain, N-1 suite and rollback drill | C4 |
| [C6](https://github.com/AndriiZakopets/pet-game/milestone/9) | Round flow and the second sync kit: results, rematch, back to lobby; `sync-event` with a hidden fixture game | C2 |

The first Phase C feature ([#43](https://github.com/AndriiZakopets/pet-game/issues/43), game contract v1, first in C1) ran on the in-house lane F; the GitHub Spec Kit trial planned for it ([#105](https://github.com/AndriiZakopets/pet-game/issues/105), ADR-0010) was dropped (owner, 2026-12-12), so ADR-0010 stays as written.

Accounts, friends and spectating as a feature stay in Phase E.

## Phase D — First game

Epic [#25](https://github.com/AndriiZakopets/pet-game/issues/25). Design starts with research into the reference game's mechanics ([#122](https://github.com/AndriiZakopets/pet-game/issues/122), report [015](research/015-pico-park-mechanics.md)), which feeds the first-game refinement ([#108](https://github.com/AndriiZakopets/pet-game/issues/108)) and the global one ([#106](https://github.com/AndriiZakopets/pet-game/issues/106)).

The original co-op puzzle platformer (**Гуртом** / **Hurtom**, id `hurtom`, named in [#61](https://github.com/AndriiZakopets/pet-game/issues/61)), on the `sync-realtime` kit and the realtime pool. D1 needs no code and can run while [#28](https://github.com/AndriiZakopets/pet-game/issues/28) is built; D2 can run in parallel with Phase C.

| Milestone | Delivers | Depends on |
|---|---|---|
| [D1](https://github.com/AndriiZakopets/pet-game/milestone/10) | Design decisions with the owner: design document, name, art and audio direction, level authoring | the reference research ([#122](https://github.com/AndriiZakopets/pet-game/issues/122)), then the first-game refinement ([#108](https://github.com/AndriiZakopets/pet-game/issues/108)); can run during [#28](https://github.com/AndriiZakopets/pet-game/issues/28) |
| [D2](https://github.com/AndriiZakopets/pet-game/milestone/11) | Engine: determinism harness, level format and tiles, movement and assists, stacking, codecs within the wire budget, crates | [#28](https://github.com/AndriiZakopets/pet-game/issues/28); [#60](https://github.com/AndriiZakopets/pet-game/issues/60) for movement rules |
| [D3](https://github.com/AndriiZakopets/pet-game/milestone/12) | Mechanics: buttons, plates and gates; key and door; moving platforms; all-at-exit, respawn and level sequence | D2 |
| [D4](https://github.com/AndriiZakopets/pet-game/milestone/13) | Client and platform integration: game on the realtime pool, renderer and camera, input actions, HUD and menu, audio and visual cues | D3, [#42](https://github.com/AndriiZakopets/pet-game/issues/42), [#43](https://github.com/AndriiZakopets/pet-game/issues/43), [#53](https://github.com/AndriiZakopets/pet-game/issues/53), [#58](https://github.com/AndriiZakopets/pet-game/issues/58), [#61](https://github.com/AndriiZakopets/pet-game/issues/61) |
| [D5](https://github.com/AndriiZakopets/pet-game/milestone/14) | Content and launch: art and sound, launch levels, bots in release tests, accessibility audit, play test, launch | D1, D3, D4 |

Suggested order after [#28](https://github.com/AndriiZakopets/pet-game/issues/28), two tracks at once: platform C1 ([#43](https://github.com/AndriiZakopets/pet-game/issues/43) first) → C2 → C4 → C3 → C5 → C6, and game D1 (with the owner) → D2 → D3; they meet in D4 (needs [#42](https://github.com/AndriiZakopets/pet-game/issues/42), [#43](https://github.com/AndriiZakopets/pet-game/issues/43), [#53](https://github.com/AndriiZakopets/pet-game/issues/53), [#58](https://github.com/AndriiZakopets/pet-game/issues/58), [#61](https://github.com/AndriiZakopets/pet-game/issues/61)), then D5.

## Phase F — Second game

Epic [#26](https://github.com/AndriiZakopets/pet-game/issues/26). Design starts with research into the reference site's games and mechanics ([#124](https://github.com/AndriiZakopets/pet-game/issues/124)), which feeds the second-game refinement ([#109](https://github.com/AndriiZakopets/pet-game/issues/109)) and the global one ([#106](https://github.com/AndriiZakopets/pet-game/issues/106)).

An original team word-explaining party game (working id `team-words` until [#84](https://github.com/AndriiZakopets/pet-game/issues/84) names it): one player explains a hidden word without saying it, teammates guess aloud before the turn timer ends. Event-driven, so it runs on the standard pool with the `sync-event` kit and needs no realtime VM. Phase F keeps the letter after Phase D so Phase E stays "Later" and every existing "Phase E" reference stays true (decided by agent (2026-12-06), confirmed by the owner 2026-12-06).

F1 and [#86](https://github.com/AndriiZakopets/pet-game/issues/86) need no code and can start any time; [#85](https://github.com/AndriiZakopets/pet-game/issues/85), [#87](https://github.com/AndriiZakopets/pet-game/issues/87) and [#88](https://github.com/AndriiZakopets/pet-game/issues/88) need the repository and CI from [#28](https://github.com/AndriiZakopets/pet-game/issues/28); F3 needs the `sync-event` kit ([#59](https://github.com/AndriiZakopets/pet-game/issues/59)); F4 and F5 start only after the platform milestones C1, C2, C4, C5 and C6 are done.

| Milestone | Delivers | Depends on |
|---|---|---|
| [F1](https://github.com/AndriiZakopets/pet-game/milestone/15) | Design decisions with the owner: rules and trust model, name | the reference research ([#124](https://github.com/AndriiZakopets/pet-game/issues/124)), then the second-game refinement ([#109](https://github.com/AndriiZakopets/pet-game/issues/109)) |
| [F2](https://github.com/AndriiZakopets/pet-game/milestone/16) | Word content: pack format, validator and live-room safety (Proposed ADR), licensing and curation policy, Ukrainian and English launch packs | [#83](https://github.com/AndriiZakopets/pet-game/issues/83); [#28](https://github.com/AndriiZakopets/pet-game/issues/28) ([#85](https://github.com/AndriiZakopets/pet-game/issues/85), [#87](https://github.com/AndriiZakopets/pet-game/issues/87), [#88](https://github.com/AndriiZakopets/pet-game/issues/88)) |
| [F3](https://github.com/AndriiZakopets/pet-game/milestone/17) | Rules as a pure core: setup, teams and rotation; turn, marking, final word, review and scoring | F1, [#85](https://github.com/AndriiZakopets/pet-game/issues/85), [#59](https://github.com/AndriiZakopets/pet-game/issues/59) |
| [F4](https://github.com/AndriiZakopets/pet-game/milestone/18) | Platform integration and client: definition on the standard pool with per-seat views and absences, team setup, turn views and scoreboard, adjustable timing, localization | F3, C1, C2, C4, C6 ([#38](https://github.com/AndriiZakopets/pet-game/issues/38), [#39](https://github.com/AndriiZakopets/pet-game/issues/39), [#42](https://github.com/AndriiZakopets/pet-game/issues/42), [#43](https://github.com/AndriiZakopets/pet-game/issues/43), [#46](https://github.com/AndriiZakopets/pet-game/issues/46), [#47](https://github.com/AndriiZakopets/pet-game/issues/47), [#53](https://github.com/AndriiZakopets/pet-game/issues/53), [#58](https://github.com/AndriiZakopets/pet-game/issues/58), [#59](https://github.com/AndriiZakopets/pet-game/issues/59)) |
| [F5](https://github.com/AndriiZakopets/pet-game/milestone/19) | Bots in CI and release tests, accessibility audit, play test, launch | F2, F4, C5 ([#56](https://github.com/AndriiZakopets/pet-game/issues/56), [#57](https://github.com/AndriiZakopets/pet-game/issues/57)) |

Suggested order: F1 and [#86](https://github.com/AndriiZakopets/pet-game/issues/86) any time, the rest of F2 once [#28](https://github.com/AndriiZakopets/pet-game/issues/28) is done, alongside Phase C or D; F3 as soon as [#59](https://github.com/AndriiZakopets/pet-game/issues/59) lands; F4 and F5 after the platform track reaches C6. Phase D and Phase F share no tasks and can run in either order once the platform is ready.

## Phase E — Later (ideas)

- Optional accounts, friends list, stats.
- More games after the second game (Phase F). Ideas from the reference research, **not committed**, ranked by fun against build cost ([research 017 → section 5](research/017-pidval-games-mechanics.md#5-candidate-ideas-for-future-games-and-mechanics)): a spy-at-a-location bluffing game, a team clue grid, a team code-words game, a hot-potato category game, a who-am-I game, an impostor drawing game (does not fit `sync-event` as designed, owner 2026-12-08). The owner picks, if any, in [#106](https://github.com/AndriiZakopets/pet-game/issues/106).
- Mobile/touch adaptation per game.
- Spectating as a feature (joining only to watch), voice chat.
- More locales.
