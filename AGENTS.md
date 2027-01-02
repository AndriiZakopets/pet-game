# AGENTS.md

Browser platform of casual online games for friends: game catalog, anonymous sessions, join by code. Games plug into a shared platform core. First game: an original co-op puzzle platformer.

**Stage: Phase B in progress** (`docs/ROADMAP.md`). Monorepo skeleton, CI, the platform web shell, rooms on both pools, the probe squares and the first game on the realtime pool (its demo level, listed on the home page) exist; staging deploys through the pipelines ([#141](https://github.com/AndriiZakopets/pet-game/issues/141)), production through a Release PR. The MVP demo, the first game with one level, has been in production since 2027-01-02 (v0.2.0, `docs/ROADMAP.md` → MVP demo). Next: the owner reviews it by playing ([#300](https://github.com/AndriiZakopets/pet-game/issues/300)), then the rest of Phase B ([#28](https://github.com/AndriiZakopets/pet-game/issues/28), ADR-0006); each refinement session ([#106](https://github.com/AndriiZakopets/pet-game/issues/106)–[#109](https://github.com/AndriiZakopets/pet-game/issues/109)) runs when its area is next. Work moves through task issues on GitHub; research tasks end in a report and a Proposed ADR that the owner accepts or rejects.

## Map

- `docs/VISION.md` — scope, non-goals, budget, region, reference products (References). Read when scoping work, weighing a trade-off or proposing a security or process control.
- `docs/ROADMAP.md` — phases and foundation steps with their tasks.
- `docs/GLOSSARY.md` — domain terms with the preferred word and words to avoid. Read before naming anything in code or docs.
- `backlog/README.md` — issue conventions and `gh` commands, including the next-task command (ADR-0009). Read before creating or editing an issue. `backlog/MIGRATED.md` maps old `task-N` names to issues.
- `docs/adr/` — decisions. Read the relevant ADR before touching anything it covers; draft a new one for any choice that is costly to reverse.
- `docs/games/` — one folder per game with its design document (`hurtom/design.md`: the MVP demo's rules and level; the full document is [#60](https://github.com/AndriiZakopets/pet-game/issues/60)). Read before touching a game's rules, mechanics or levels. A game's packages implement the game contract: `packages/game-contract/README.md` (with "how to add a game"). Levels are drawn in Tiled: `games/hurtom/levels/README.md` says how, and the converted data is never edited by hand.
- `docs/research/` — research reports. Read `docs/research/README.md` before writing one.
- `docs/standards/` — the standards below, in full, with how each rule is enforced. Read the matching file when work touches its area; `ai-agents.md` covers how agents work here.
- `docs/git-workflow.md` — branch, merge, release and hotfix commands (ADR-0003). Read before creating a branch or a PR.
- `README.md` → Setup — clone setup, prerequisites (gitleaks, lychee, Node, pnpm), file policy, MCP servers. Read when a tool is missing or a check fails.
- `.claude/skills/` — procedures for recurring steps: `run-task` (one task, end to end), `orchestrate` (a goal over several tasks, plus open Dependabot PRs), `work-task`, `write-spec`, `research-report`, `docs-sweep`, `review-change`, `open-pr`, `accept-adr`. Whatever tool you use, read the matching `SKILL.md` before that step.
- `docs/runbooks/` — release, rollback, `github-settings.md` (expected repository and account settings, read-only audit), `infra-bootstrap.md` (the owner's one-time OpenTofu bootstrap). Read before touching deploy pipelines, infrastructure or GitHub settings.
- `prototypes/` — throwaway spikes, each with a README. Never imported by product code; deleted or archived by the task its README names.
- `CONTRIBUTING.md` — the human entry point; it only points here.

## Working a task

One task, from the issue to the merge: follow the `run-task` skill. A goal over several tasks ("work on epic #N"): follow `orchestrate`. The rules they restate (plan, owner checkpoints, review rounds, merge) are in `docs/standards/ai-agents.md` → Task lifecycle and Review and merge. Stay inside the issue's scope; new ideas become new issues (`backlog/README.md`).

## Non-negotiables

Each has a full standard in `docs/standards/`.

- **Live sessions survive releases.** A deploy never drops a game in progress. → `live-compatibility.md`
- **Server is authoritative.** Clients send inputs; the server owns game state and validates everything. → `security-privacy.md`
- **Every user-facing string is localized.** Ukrainian is the primary locale, English ships alongside, the player can switch at any time. → `i18n.md`
- **UI is accessible.** Platform UI meets WCAG 2.2 AA; games follow the game accessibility baseline. → `accessibility.md`
- **Platform core stays game-agnostic.** Games are packages implementing the platform's game contract. → `engineering.md`
- **Functional core, imperative shell.** Business and game logic are pure functions over data; I/O lives in a thin shell. Everything is tested — core exhaustively. → `engineering.md`
- **Documentation is always current.** A change updates every doc that describes it in the same PR. → `engineering.md`
- **Budget: the AI subscription plus ≤ $10/month for everything else (up to $15 only with the owner's approval in a PR).** Every paid resource is justified with its monthly cost in the PR. → `docs/VISION.md`
- **Production changes ship only through the CI/CD pipeline.** Agents work against local and staging (preview while switched on).
- **Secrets live in a secret manager or CI secrets**, referenced by name.

## Conventions

- Repository language is English: code, docs, commits, issues. Ukrainian lives in locale files. Talk to the owner in Ukrainian. (ADR-0002)
- One monorepo for platform, games, shared packages, infrastructure and docs (ADR-0015), public at `github.com/AndriiZakopets/pet-game` (`origin`).
- Work reaches `main` only through a pull request from a short-lived topic branch (ADR-0003); never merge into `main` locally. Commits and PR titles are Conventional Commits; the PR body has every section of `.github/pull_request_template.md` (`ai-agents.md` → Branches and pull requests).
- GitHub work goes through `gh` on the owner's login (ADR-0022); branch writes go through `git` so the hooks run, never through the GitHub API, except `gh issue develop`, which links a new topic branch to its issue (ADR-0026).
- Every behaviour change ships with tests at the lowest level that can catch its failure.
- Original content only: the first game shares a genre and mechanics with existing co-op platformers but has its own name, art, audio and levels.

## Commands

Prerequisites and details: `README.md` → Setup.

- **Once per clone:** `git config core.hooksPath .githooks` and `git config user.email <id>+<login>@users.noreply.github.com`. The hooks guard `main`, refuse a commit whose author email is not a GitHub noreply address, scan for secrets with gitleaks (ADR-0008), check the commit message and format and lint staged files (`README.md` → Setup); never bypass them with `--no-verify`.
- **Code:** `pnpm run setup` once (also installs Chromium; `--all` adds Firefox and WebKit); `pnpm verify` before a PR (format, lint, typecheck, tests, licenses, workflows, package boundaries); `pnpm e2e` for the browser tests; `pnpm dev` for the web shell and both room servers; `pnpm bots` for bots playing a realtime room on that stack; `pnpm test:release` for the deploy-during-game test and live N-1; `pnpm format` to fix.
- **Docs checks:** `sh scripts/checks/all.sh` (links, ADR index, file policy, previews switch; needs lychee). A new `*.sh` needs `git add --chmod=+x <file>`.
- **Infrastructure:** `sh infra/check.sh` (OpenTofu format, validate and tests against mocked providers; needs `tofu`). Never `tofu apply` or a `gcloud` write: the owner applies `infra/bootstrap`, CI the environments (`infra/README.md`).
