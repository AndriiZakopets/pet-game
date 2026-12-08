# AGENTS.md

Browser platform of casual online games for friends: game catalog, anonymous sessions, join by code. Games plug into a shared platform core. First game: an original co-op puzzle platformer.

**Stage: Phase B in progress.** Monorepo skeleton and CI exist; no product code yet. Foundation decisions are made (Phase A and A12+ closed 2026-12-07) and the reference research is done ([#122](https://github.com/AndriiZakopets/pet-game/issues/122)–[#124](https://github.com/AndriiZakopets/pet-game/issues/124)). Next: the rest of Phase B ([#28](https://github.com/AndriiZakopets/pet-game/issues/28), ADR-0006). The refinement sessions ([#106](https://github.com/AndriiZakopets/pet-game/issues/106)–[#109](https://github.com/AndriiZakopets/pet-game/issues/109)) stay open with their research questions and run when their area is next, not all at once (owner, 2026-12-08). Work moves through task issues on GitHub; research tasks end in a report and a Proposed ADR that the owner accepts or rejects.

## Map

- `docs/VISION.md` — scope, non-goals, budget, region, and the reference products for the games and the platform UX (References). Read when scoping work, weighing a trade-off or proposing a security or process control.
- `docs/ROADMAP.md` — phases and foundation steps with their tasks.
- `docs/GLOSSARY.md` — domain terms, one line each, with the preferred word and words to avoid. Read before naming anything in code or docs.
- `backlog/README.md` — tasks live in GitHub Issues (ADR-0009): conventions and `gh` commands, including the next-task command. Read it before creating or editing an issue. `backlog/MIGRATED.md` maps old `task-N` names to issues; `backlog/completed/` is history.
- `docs/adr/` — decisions. Read the relevant ADR before touching anything it covers; draft a new one for any choice that is costly to reverse.
- `docs/research/` — research reports. Read `docs/research/README.md` before writing one.
- `docs/standards/` — the standards below, in full, each with how its rules are enforced. Read the matching file when work touches its area; `ai-agents.md` covers how agents work here.
- `docs/git-workflow.md` — branch, merge, release and hotfix commands (ADR-0003). Read before creating a branch or a PR.
- `.claude/skills/` — procedures for recurring steps: `work-task`, `write-spec`, `research-report`, `docs-sweep`, `review-change`, `open-pr`, `accept-adr`. Whatever tool you use, read the matching `SKILL.md` before that step.
- `CONTRIBUTING.md` — the human entry point; it only points to this file and its map.
- `docs/runbooks/` — operational procedures: release and rollback; `github-settings.md` (expected repository and account settings, a read-only `gh api` audit). Read before touching deploy pipelines, infrastructure or GitHub settings.
- `prototypes/` — throwaway spikes from foundation tasks, each with a README. Never imported by product code; deleted or archived by the task its ADR names (its README says which).

## Working a task

1. Read the issue (`gh issue view N`) and every document it links.
2. Assign yourself (`gh issue edit N --add-assignee @me`): that is In Progress.
3. Do the work inside the issue's scope; new ideas become new issues (`backlog/README.md`).
4. Research tasks: follow `docs/research/README.md`, then draft the ADR with status `Proposed`. The owner makes the final call.
5. Update every document the change affects: AGENTS.md, VISION, ROADMAP, standards, runbooks, ADRs, READMEs, open issues. When a value, term, status or decision changes, `git grep` the old one (and search open issues) and fix every hit in a living document; when an ADR is accepted, copy its follow-ups into the issues they name (`docs/standards/engineering.md` → Documentation stays current).
6. Open the PR, get an independent review in a fresh context, fix, repeat (at most 3 rounds), then merge it yourself with `gh pr merge <n> --squash` unless it waits for the owner (ADR-0021; rules in `docs/standards/ai-agents.md` → Review and merge).
7. Done when every acceptance criterion is checked off in the issue with evidence (file path, test name, command output) in the PR body, the docs sweep is recorded in the PR body, and the merged PR says `Closes #N`.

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
- **Production changes ship only through the CI/CD pipeline.** Agents work against local, preview and staging.
- **Secrets live in a secret manager or CI secrets**, referenced by name.

## Conventions

- Repository language is English: code, docs, commits, issues. Ukrainian lives in locale files. Talk to the owner in Ukrainian. (ADR-0002)
- One monorepo for platform, games, shared packages, infrastructure and docs (ADR-0015), hosted privately at `github.com/AndriiZakopets/pet-game` (`origin`).
- Commits follow Conventional Commits. Branching follows ADR-0003 (Accepted): short-lived topic branches from `main`, no long-lived `next`; commands in `docs/git-workflow.md`. Work reaches `main` only through a GitHub pull request (`gh pr create`) whose title is a Conventional Commit and whose body has every section of `.github/pull_request_template.md`; never merge into `main` locally. Dependabot's PRs are the exception: own branch names and bodies, Conventional Commit titles (ADR-0020).
- Every behaviour change ships with tests at the lowest level that can catch its failure.
- Original content only: the first game shares a genre and mechanics with existing co-op platformers but has its own name, art, audio and levels.

## Commands

- **One-time setup per clone:** `git config core.hooksPath .githooks`. The hooks in `.githooks/` block commits, local merge commits and pushes (including force-push and deletion) on `main`; `git pull --ff-only` still works (ADR-0008). Never bypass them with `--no-verify`. Phase B ([#28](https://github.com/AndriiZakopets/pet-game/issues/28)) may move them into the chosen hook runner.
- **Prerequisite: [gitleaks](https://github.com/gitleaks/gitleaks) 8.19+ on `PATH`** (Windows: `winget install --id Gitleaks.Gitleaks -e`). `pre-commit` and `pre-push` scan for secrets with it (`.gitleaks.toml`) and block the commit or push if it is missing; hook tests: `sh .githooks/hooks.test.sh` (#32).
- **Project MCP servers** are listed in `.mcp.json` (ADR-0012); it holds no secrets. GitHub work goes through `gh` on the owner's login (ADR-0022). Branch writes go through `git` so the hooks run, never through the GitHub API.
- **File policy** (LF line endings, binary types, executable scripts, Git LFS trigger; README → Setup → Line endings and file modes): `sh scripts/check-file-policy.sh`, tests `sh scripts/check-file-policy.test.sh`. A new `*.sh` needs `git add --chmod=+x <file>`.
- **Docs checks** (relative links and anchors, ADR index, file policy, and their tests): `sh scripts/checks/all.sh`; needs [lychee](https://github.com/lycheeverse/lychee) 0.24+ (Windows: `winget install --id lycheeverse.lychee -e`).
- **Code:** Node 26 (`.node-version`) and pnpm 12 (`packageManager`). `pnpm run setup` once, `pnpm verify` before a PR (format, lint, typecheck, tests, licenses), `pnpm format` to fix. A new workspace package joins the root `tsconfig.json` references. CI: `.github/workflows/ci.yml`.
