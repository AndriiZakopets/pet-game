# AI agents

How agents (and humans) work in this repository: which instructions load when, the skills and subagents, the hooks, and the rules for branches and pull requests.

> **Rests on [ADR-0010](../adr/0010-ai-dev-framework.md)** (AI development framework, task-6) and the agent rules of **[ADR-0003](../adr/0003-git-workflow.md)** (git workflow, task-7; commands in [docs/git-workflow.md](../git-workflow.md)), both Accepted on 2026-12-06, and on **[ADR-0021](../adr/0021-agent-merges-after-review-loop.md)** (agents merge after an independent review loop, Accepted 2026-12-07). ADR-0010's Spec Kit trial ([#105](https://github.com/AndriiZakopets/pet-game/issues/105)) may change lane F after the first Phase C feature.

## Instruction layers

| Layer | Loaded | Holds | Budget |
|---|---|---|---|
| `AGENTS.md` (canonical, tool-neutral) | every turn | map, non-negotiables, conventions, commands | ≤ 120 lines and ≤ 8 KB |
| `CLAUDE.md` | every turn (Claude Code) | only `@AGENTS.md` | 1 line |
| Nested `AGENTS.md` in a package (Phase B) | when working in that directory | package-specific commands and rules | ≤ 40 lines |
| Skills: `.claude/skills/<name>/SKILL.md` | description always; body on use | procedures | description ≤ 1,024 characters, body ≤ 500 lines |
| Subagents: `.claude/agents/<name>.md` (Claude Code only) | when invoked | a role in a fresh context | — |
| `docs/standards/`, VISION, ADRs, research | on demand, through the AGENTS.md map | rules and reasoning | — |
| Claude Code hooks, git hooks, CI | never in context; output only on failure | deterministic rules | — |

1. **A rule with no exceptions is enforced by a hook or a check, not repeated in prose.** Prose in AGENTS.md is for what an agent cannot learn by reading the repository.
2. **AGENTS.md stays lean.** Anything only some tasks need lives behind a map pointer (a standard, a skill, a runbook).
3. **Skills use only the Agent Skills spec fields** (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`), so any tool can read them; `name` equals the folder name (lowercase letters, digits and hyphens, at most 64 characters). Model and effort guidance goes in the body.
4. **No path-scoped `.claude/rules/`.** Nested `AGENTS.md` files serve that role for every tool.
5. **A skill restates a procedure; it never introduces a rule.** The rule lives in a standard, an ADR or `backlog/README.md`, and the skill names its source. When they disagree, the source wins and the skill is fixed in the same PR.

## Skills and subagents

| Skill | Use | Lanes |
|---|---|---|
| `work-task` | start a task: read, branch, status, lane, definition of done | all |
| `write-spec` | EARS acceptance criteria, clarify, analyze against standards, test level per criterion | F |
| `research-report` | research report and Proposed ADR | R |
| `docs-sweep` | the propagation sweep (`engineering.md` → Documentation stays current) | all |
| `review-change` | fresh-context review rounds, fixes, then the merge | all |
| `open-pr` | rebase, PR body with every template section, `gh pr create` | all |
| `accept-adr` | record the owner's verdict and close the task | R, F with an ADR |
| `tdd-core` | red, green, refactor on the functional core | S, F — Phase B ([#103](https://github.com/AndriiZakopets/pet-game/issues/103)) |

| Subagent | Tools | Model | Role |
|---|---|---|---|
| `reviewer` | Read, Grep, Glob, read-only Bash | `opus` | review a diff against the task criteria and standards; findings only |
| `source-fetcher` | WebFetch, WebSearch | `sonnet` | fetch primary sources; facts with URL, access date and `unverified` marks |

Lanes (ADR-0010 section 3): **S** small change, **F** feature, **R** research or decision; `work-task` picks one. Tools without subagents run the same procedure inline (the skill says how).

## Model and session

1. Pick the model at chat start and keep it; switching models or editing AGENTS.md mid-chat throws away the prompt cache.
2. Opus for research, specs, architecture, ADRs and review; Sonnet (or `opusplan`) for implementation from a clear spec; Haiku or Sonnet subagents for exploration, fetching and sweeps. Effort `medium` by default, `high` for specs and architecture.
3. One task per chat. After two failed corrections, restart with a summary prompt.
4. Parallel multi-agent runs are opt-in by the owner.

## Branches and pull requests

1. **Topic branch per task**: `<type>/<N>-<slug>` from `origin/main`, `N` the issue number (ADR-0003, ADR-0009), (`feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `revert`).
2. **Never commit, merge or push on `main`; never `--no-verify`; never repoint `core.hooksPath`.**
3. **Rebase onto `origin/main` before merging**; never merge `main` into a topic.
4. **The PR title is a Conventional Commit**: with squash merges it becomes the commit on `main` (ADR-0003).
5. **The PR body has every section of `.github/pull_request_template.md`**, with "none" and a reason rather than a dropped heading. Exception: Dependabot's PRs keep their own branch names and bodies (ADR-0020). `gh pr create --body` skips the template, so agents write the headings themselves (`open-pr`).
6. **Never merge a `try/*` branch or a PR labelled `do-not-merge`**; topic PRs are merged by the agent only as Review and merge below says.
7. **One release per migration step**: an expand, migrate or contract step (`live-compatibility.md` rules 2 and 6) is released before the next step's PR merges.

## Review and merge

Owner's decision (2026-12-07, ADR-0021): nobody reviews PRs by hand; agents review in a fresh context and merge.

1. **Independent review.** After opening the PR, the task agent gets a review from a separate context that has none of the task's history: a fresh thread, or the `reviewer` subagent given only the PR number, the issue number and the base (`review-change`). Never pass it your own conclusions.
2. **Fix loop.** The task agent fixes every blocker and should-fix, or answers it on the PR with evidence, pushes, and asks for a new fresh review. At most **3 rounds**; if a blocker or should-fix is still open after the third, stop and ask the owner.
3. **Merge.** When the last review leaves no blocker or should-fix and the PR's checks are green (if it has any), the agent rebases if needed and merges: `gh pr merge <n> --squash`. The PR title becomes the commit on `main`.
4. **Wait for the owner instead** when the PR has an open owner question, an `owner-decision` or `owner-action` item, a Proposed ADR awaiting a verdict, a new paid resource or a cost increase, or the `do-not-merge` label. Say so in the PR and leave it open.
5. **Release PRs** (release-please, production promotion) are merged by the owner (ADR-0003).
6. **Dependabot PRs** (ADR-0020) go through the same loop; with no issue, the reviewer checks them against ADR-0020 and green CI.

## Verifying a change

Owner's decision (2026-12-06).

1. **Run it, not only test it.** When automated tests do not cover a behaviour, the agent verifies the change by running it in a real environment: the local stack (`pnpm dev`, Phase B) or the PR's preview environment (ADR-0011). Where UI is involved, it drives a real browser through the Playwright or Chrome DevTools MCP servers (ADR-0012) and checks the flow, the console and the network.
2. **Record what was checked** in the PR body under "How it was tested": the environment (local or preview URL), the steps, and what was observed. A behaviour checked only by hand also gets an automated test where one is feasible, or a task to add one (`engineering.md` → Testing 1).

## Decision policy

1. Light and reversible choices (naming, layout, wording, one of two near-equal tools): the agent decides and records "decided by agent (YYYY-MM-DD), owner to confirm" in the task Notes and the PR body.
2. Costly to reverse, or touching budget, security, production or the owner's accounts: an owner question with options and a recommendation. The agent does not decide. A new security or process control is proposed only if it passes `docs/VISION.md` → Proportionate security and process ("would a solo hobby developer do this?"); one that fails the test and protects none of the listed harms is dropped, not asked.
3. Agents never create or change cloud resources, spend money, create secrets or tokens, or change GitHub repository or account settings.

## Enforcement

Every rule above is enforced by a named check, or marked review-only. "Now" exists in this repository today; a task number means the check is specified there and built in Phase B.

| Rule | Check | Runs in | Status |
|---|---|---|---|
| Branches 2: no commits, merges or pushes on `main` | `.githooks/pre-commit`, `pre-merge-commit`, `pre-push`; tests: `sh .githooks/hooks.test.sh` | git | Now (ADR-0008) |
| Branches 2: no `--no-verify`, `commit -n`, `core.hooksPath` change, `GITLEAKS_BIN` or `SECRET_SCAN_ALLOW_MISSING` on a command line, push to `main` | `.claude/hooks/guard-bash.sh` (PreToolUse on Bash and PowerShell, exit 2); tests: `sh .claude/hooks/guard-bash.test.sh` | Claude Code | Now |
| Git hooks enabled in the clone, gitleaks installed | `.claude/hooks/session-start.sh` warns | Claude Code | Now |
| Instruction layers: AGENTS.md ≤ 120 lines and ≤ 8 KB; nested ≤ 40 lines | `instruction-budget` check | CI | [#100](https://github.com/AndriiZakopets/pet-game/issues/100) |
| Layers 3: skill frontmatter, `name` = folder, description ≤ 1,024, body ≤ 500 lines | `skill-lint` check | CI | [#100](https://github.com/AndriiZakopets/pet-game/issues/100) |
| Branches 4: PR title is a Conventional Commit | `pr-title` job | CI | [#101](https://github.com/AndriiZakopets/pet-game/issues/101) |
| Conventional Commits inside a topic | `commit-msg` hook (commitlint) | git | [#101](https://github.com/AndriiZakopets/pet-game/issues/101) |
| Branches 5: PR body has every template heading | `pr-body` job | CI | [#100](https://github.com/AndriiZakopets/pet-game/issues/100) |
| Branches 6: `do-not-merge` label blocks merging | `do-not-merge` job | CI | [#101](https://github.com/AndriiZakopets/pet-game/issues/101) |
| Format and lint the edited file | `PostToolUse` hook on Edit and Write | Claude Code | [#103](https://github.com/AndriiZakopets/pet-game/issues/103) |
| Affected lint, typecheck and tests pass before a turn ends | `Stop` hook | Claude Code | [#103](https://github.com/AndriiZakopets/pet-game/issues/103), after measuring its cost |
| Verifying 1–2: run the change in a real environment, record it in "How it was tested" | PR template section (presence only, `pr-body` job in [#100](https://github.com/AndriiZakopets/pet-game/issues/100)) | — | review-only (whether the check was real and enough) |
| Layers 1–2 and 5, model and session, Branches 1, 3 and 7, decision policy | — | — | review-only (`reviewer` subagent checks the PR) |
| Review and merge 1–6: fresh review, 3-round cap, squash merge, owner-wait cases | — | — | review-only (the agent follows `review-change`; the review record is in the PR) |

Claude Code hooks are fast feedback, never the only enforcement: each rule they cover also lives in git hooks or CI, which bind every tool.

## Sources

Accessed 2026-12-06.

- Claude Code hooks reference (events, `matcher`, `tool_input.command` on stdin, exit code 2 blocks and returns stderr to the model, `$CLAUDE_PROJECT_DIR`, SessionStart stdout added to context): https://code.claude.com/docs/en/hooks
- Claude Code subagents (`.claude/agents/<name>.md`; `name`, `description`, `tools`, `model`: `opus`, `sonnet`, `haiku`, `inherit`): https://code.claude.com/docs/en/sub-agents
- Claude Code skills (`.claude/skills/<name>/SKILL.md`; keep `SKILL.md` under 500 lines): https://code.claude.com/docs/en/skills
- Agent Skills specification (`name` 1–64 characters, lowercase and hyphens, equals the folder; `description` 1–1,024 characters): https://agentskills.io/specification
- Claude Code best practices (keep `CLAUDE.md` to what the agent cannot learn from the code; rules that must always hold belong in hooks or deny rules; a `Stop` hook is overridden after eight consecutive blocks): https://code.claude.com/docs/en/best-practices
- Conventional Commits 1.0.0: https://www.conventionalcommits.org/en/v1.0.0/
- GitHub, pull request templates (`.github/pull_request_template.md`): https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/creating-a-pull-request-template-for-your-repository
- `gh pr create` (`--template`; `--body` skips the template): https://cli.github.com/manual/gh_pr_create
- Research behind ADR-0010, with further sources: [docs/research/006-ai-dev-framework.md](../research/006-ai-dev-framework.md).
