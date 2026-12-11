# AI agents

How agents (and humans) work in this repository: which instructions load when, the skills and subagents, the hooks, and the rules for branches and pull requests.

> **Rests on [ADR-0010](../adr/0010-ai-dev-framework.md)** (AI development framework, task-6) and the agent rules of **[ADR-0003](../adr/0003-git-workflow.md)** (git workflow, task-7; commands in [docs/git-workflow.md](../git-workflow.md)), both Accepted on 2026-12-06, and on **[ADR-0021](../adr/0021-agent-merges-after-review-loop.md)** (agents merge after an independent review loop, Accepted 2026-12-07). Task lifecycle and the review-round inputs and merge checklist below rest on **[ADR-0025](../adr/0025-one-agent-runs-a-task-end-to-end.md)** (one agent runs a task end to end, Accepted 2026-12-10). ADR-0010's Spec Kit trial ([#105](https://github.com/AndriiZakopets/pet-game/issues/105)) may change lane F after the first Phase C feature.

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
| `orchestrate` | the owner's goal over several tasks, plus the open Dependabot PRs on every run: picks them, starts task agents, runs reviews and merges, batches owner questions | all |
| `run-task` | one task from the issue to the merge, owner checkpoints, resume; started by the owner or by `orchestrate` | all |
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
| `reviewer` | Read, Grep, Glob, read-only Bash | default (`opus`, `medium`); light per call for low-risk PRs (Model and session 2) | review a diff against the task criteria and standards; findings only |
| `source-fetcher` | WebFetch, WebSearch | light (`sonnet`, `medium`) | fetch primary sources; facts with URL, access date and `unverified` marks |

Lanes (ADR-0010 section 3): **S** small change, **F** feature, **R** research or decision; `work-task` picks one. Tools without subagents run the same procedure inline (the skill says how).

## Model and session

1. Pick the model at chat start and keep it; switching models or editing AGENTS.md mid-chat throws away the prompt cache.
2. **Model and effort by role** (owner, 2026-12-09 and 2026-12-10, to save tokens). Three roles; a model rename changes the role table and the `model:` lines in `.claude/agents/`, nothing else.

   | Role | Claude Code model | Effort | Other tools |
   |---|---|---|---|
   | **default** | `opus` | `medium` | the tool's strongest model, medium reasoning |
   | **light** | `sonnet` | `medium` | a cheaper, faster model |
   | **heavy** | `opus` | `high` | the strongest model, high reasoning |

   | Work | Role |
   |---|---|
   | Code, netcode, security, design, specs, research, ADRs; the orchestrator itself | default |
   | Reviews of PRs that change code, security, infrastructure or design | default |
   | Docs-only changes, chores, mechanical edits (renames, sweeps, formatting) | light |
   | Reviews of low-risk PRs: docs-only (defined below), or config that takes effect only when the owner applies it | light |
   | Fetching sources (`source-fetcher`), exploration searches | light |
   | One short, self-contained question behind a choice the decision policy marks costly to reverse (a design or security choice, an ADR's key trade-off, a hard netcode or consistency bug) | heavy |

   **Low-risk** means docs-only, or config that takes effect only through the owner's apply (`infra/bootstrap`). **Docs-only** means every changed file is Markdown and none is an agent instruction or rule: nothing in `AGENTS.md`, `docs/standards/`, `docs/adr/`, `.claude/` (skills, agents, hooks, settings), `.githooks/` or `.github/`. A change or PR that touches those is reviewed on the default role (orchestrator's decision, 2026-12-10, delegated by the owner). Check a PR with `gh pr diff <n> --name-only`.

   Heavy is rare and runs on small context only: a separate subagent call or thread that receives the question and the few files it needs, started by the task agent or the orchestrator. It is never a chat's or the orchestrator's model and never gets a whole task's or epic's context; the orchestrator lists each use in its batch summary. In Claude Code: an `Agent` call with `model: opus` and `effort: high` (the per-call `effort` needs Claude Code v2.1.292 or later); `CLAUDE_CODE_EFFORT_LEVEL` and `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`, when set, override the roles.

   The role applies where a model is picked: a chat's model at its start (the owner, or the orchestrator starting a task agent), a subagent's `model:` and `effort:` lines, and the per-call model option when the caller starts a subagent or thread. The owner overrides it per task with a `Model: default` or `Model: light` line in the issue's Notes, or in chat.
3. One task per chat. After two failed corrections, restart with a summary prompt.
4. Parallel multi-agent runs are opt-in by the owner; starting `orchestrate` is that opt-in.

## Branches and pull requests

1. **Topic branch per task**: `<type>/<N>-<slug>` from `origin/main`, `N` the issue number (ADR-0003, ADR-0009), (`feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `revert`), made with `gh issue develop` so it is linked to the issue; its commits name the issue (`Refs: #N`, added by the `commit-msg` hook). A `Refs #N` PR drops the branch link before it is opened (`open-pr`), because a linked PR closes the issue when it merges (#168, ADR-0026).
2. **Never commit, merge or push on `main`; never `--no-verify`; never repoint `core.hooksPath`.**
3. **Rebase onto `origin/main` before merging**; never merge `main` into a topic.
4. **The PR title is a Conventional Commit**: with squash merges it becomes the commit on `main` (ADR-0003).
5. **The PR body has every section of `.github/pull_request_template.md`**, with "none" and a reason rather than a dropped heading. Exception: Dependabot's PRs keep their own branch names and bodies (ADR-0020). `gh pr create --body` skips the template, so agents write the headings themselves (`open-pr`).
6. **Never merge a `try/*` branch or a PR labelled `do-not-merge`**; topic PRs are merged by the agent only as Review and merge below says.
7. **One release per migration step**: an expand, migrate or contract step (`live-compatibility.md` rules 2 and 6) is released before the next step's PR merges.

## Task lifecycle

Owner's request (2026-12-09, [#152](https://github.com/AndriiZakopets/pet-game/issues/152)): one agent carries a task from the issue to the merge, and the owner can step in at any stage without an orchestrator. Procedure: `run-task`; over several tasks, `orchestrate`.

1. **Stages.** Start → plan → spec (lane F) → implement test-first → verify → docs sweep → PR → CI → review rounds → merge, or a stop for the owner. Lane R runs `research-report` in place of implement and verify, and its PR waits for the owner's verdict.
2. **Plan before code.** The agent posts the plan as an issue comment: lane, approach, PR split, how each acceptance criterion will be shown, risks, owner questions. It goes ahead at once unless a checkpoint in rule 3 applies.
3. **Owner checkpoints.** Default for every task: none (the plan goes ahead, the agent merges). The owner changes this default by editing this line.

   | Checkpoint | The owner triggers it with | The agent |
   |---|---|---|
   | Plan approval | `Checkpoint: plan` in the issue's Notes, or "stop after the plan" in chat or a comment; automatic when an owner question decides the approach | posts the plan, reports, waits for "continue" or a changed plan |
   | Pause | "pause" in chat, or an issue or PR comment | finishes the current step, pushes its commits, records the stage, reports, stops |
   | Continue | "continue", or answers to the owner questions | resumes from the recorded stage (rule 5) |
   | Owner reviews or merges | `Checkpoint: merge` in the issue's Notes, or "I'll review this one myself" (the agent then adds that line to Notes) | runs the review loop, then leaves the PR open for the owner |
   | Stop | "stop" | records the stage, leaves the branch and the PR as they are, reports |
   | Owner question | found by the agent | if the approach depends on it: stops and asks; otherwise goes on with its recommendation, and the PR waits for the owner at the merge (Review and merge 6) |

4. **Reports.** At every checkpoint and at the end, the agent reports in chat, short and in Ukrainian: the stage reached with links, what changed, decisions to confirm, owner questions with options and a recommendation, and what it waits for. Issues, PRs and commits stay in English (ADR-0002).
5. **Stage record.** The agent pushes its branch after the plan and after every commit, and comments `Stage: <stage> — <detail>` on the issue when it posts the plan, opens a PR, stops for the owner or pauses, and merges; the PR body holds the review rounds. A new chat or another tool resumes from the latest stage comment, the branch, the PR body and the checks.
6. **New owner requests become issues.** When the owner asks for something new in chat (a feature, a fix, a process change), the agent creates the issue right away, or extends the open issue it belongs to (`backlog/README.md`), and works in that issue, without asking first. It still stops for real owner decisions: cost, accounts, Proposed ADRs, `owner-action` (owner, 2026-12-10).
7. **Several PRs.** A task too big for one PR is split in the plan. Sequential by default: each PR branches from `origin/main` after the previous one merged. Stacked (based on the previous PR's branch) only when waiting would block; once the lower PR merges, the upper one is rebased onto `origin/main` and its base switched to `main`. Every PR goes through the whole review loop. Only the last says `Closes #N`; the earlier ones say `Refs #N`.
8. **Two modes.** *Solo*: the owner starts one task agent ("work on #N"), which runs every stage, its own review rounds and the merge. *Orchestrated*: the owner gives a goal bigger than one task ("work on epic #N") to an orchestrator (`orchestrate`), which picks the tasks and, on every run, the open Dependabot PRs (#171), starts one task agent per task on `run-task` (in parallel only where they do not conflict), runs the review rounds and merges; the task agents stop at green CI and fix what the orchestrator relays. The orchestrator never changes a branch itself, and asks the owner only what rule 3 and Review and merge 6 reserve for the owner, in one Ukrainian batch summary. On a host without separate agents, it runs the tasks one by one in solo mode.
9. **Worktrees go after the merge.** Every task agent and every review round works in its own git worktree, created from `origin/main` by the host (a T3 thread, Claude Code worktree isolation). Owner's request (2026-12-10, [#159](https://github.com/AndriiZakopets/pet-game/issues/159)): whoever merges a PR runs `pnpm worktrees:prune --apply` after the merge, once the task is finished (`review-change` step 5): in orchestrated mode after the task agent has recorded the merge and has no further PR of the task to do. Without `--apply` it only lists every worktree with remove or keep and the reason. Wherever it runs from, it sweeps every worktree of the repository on that machine. It removes the worktrees whose branch's PR is merged or closed, the review worktrees (`t3/review-pr-<N>-…`) of a merged or closed PR N, and clean detached worktrees on `origin/main`, then deletes their local branches and runs `git worktree prune`. It keeps, whatever the PR: the main checkout; the worktree it runs from; a locked one; one used within the idle window (default 24 hours, `--idle-hours <n>`; last use is the newest change to its HEAD, HEAD log, index or directory), because a live agent or reviewer may still be in it; one with uncommitted or untracked changes; one with ignored files other than rebuildable output (`node_modules/`, `dist/`, `build/`, `coverage/`, `.turbo/`, `.terraform/`, test reports, `*.tsbuildinfo`), such as `.env*`, keys, `*.tfstate*`, `*.tfplan` or `.local/`, which `git worktree remove` would delete without asking; and one with commits on no remote branch (commits in the PR's head count as pushed, since GitHub keeps them after deleting a merged branch). It never uses `--force`. So a run removes the worktrees of tasks and reviews finished at least a day earlier, and the merged task's own worktrees go in a later run. Worktrees the rules do not match (for example a branch with no PR) stay for the owner. No scheduled job: it runs at merge time and on demand (`node scripts/worktrees/prune.ts`, needs only Node and `gh`).

## Review and merge

Owner's decision (2026-12-07, ADR-0021): nobody reviews PRs by hand; agents review in a fresh context and merge.

1. **CI first.** After every push the agent waits for the PR's checks and fixes red ones before asking for a review; a review round is spent only on a head with green checks.
2. **Independent review.** The task agent (solo) or the orchestrator gets the review from a separate context with none of the task's history: a new `reviewer` subagent call every round, or a fresh thread (`review-change`). Round 1 receives the PR number, the issue number, the base, the round number and the head SHA. Round 2 (only after a blocker in round 1) also receives the previous round's findings verbatim, each with the commit or PR comment that addresses it, to verify before reviewing the whole diff again. Never pass the agent's own reasoning or a summary of the task.
3. **Verdict.** The reviewer ends with one line: `VERDICT: ready` (no blocker or should-fix), `VERDICT: fix` (the review lists which findings are blockers), or `VERDICT: owner — <reason>` (ready, but rule 6 applies).
4. **Fix loop.** One review round by default (owner's decision, 2026-12-11, [#224](https://github.com/AndriiZakopets/pet-game/issues/224); before, up to 3 rounds). The task agent fixes every blocker and should-fix, or answers it on the PR with evidence, and pushes.
   - **Blocker** (a bug the change adds that breaks a non-negotiable, security, live sessions or data loss): the fix gets a second fresh review, the last one. At most **2 rounds**; a blocker still open after round 2 stops the task for the owner.
   - **Should-fix** only: no new round. The merger reads the fix diff itself (`git diff <reviewed-sha>..<head>`) and merges when it addresses each finding; a fix that is wrong or too big to check at a glance gets a round 2.
   - **Nits:** fixed in the same push when cheap, otherwise listed in one follow-up issue.
5. **Merge checklist.** All of these on the head being merged, then `gh pr merge <n> --squash --match-head-commit <sha>` (the PR title becomes the commit on `main`):
   - `closingIssuesReferences` lists exactly the issue this PR closes, or nothing for a `Refs #N` PR. GitHub treats a closing keyword (`close`, `fix`, `resolve` and their forms) followed by `#N` anywhere in the body as closing, even inside backticks. A `Refs #N` PR that still lists `N` only because its branch was linked to the issue may merge; the agent then reopens the issue.
   - After any `Refs #N` merge the issue is still open; if a branch link closed it, the agent reopens it with a comment (#168).
   - The head SHA is the one the last review saw, or differs from it only by a conflict-free rebase onto `origin/main` or by the fix commits for its should-fix findings and nits, which the merger has read (rule 4); a fix for a blocker needs round 2.
   - The checks are green on that SHA (if the PR has checks).
   - The title passes commitlint (`gh pr view <n> --json title --jq .title | pnpm exec commitlint`): `pr.yml` skips body-only edits ([#202](https://github.com/AndriiZakopets/pet-game/issues/202)), and the skipped run can hide an earlier failed title check.
   - No case of rule 6 applies.

   After the merge: `pnpm worktrees:prune --apply` (Task lifecycle 9).
6. **Wait for the owner instead** when the PR has an open owner question, an `owner-decision` or `owner-action` item, a Proposed ADR awaiting a verdict, a new paid resource or a cost increase, the `do-not-merge` label, or the task says `Checkpoint: merge`. Say so in the PR and leave it open. When the owner answers, the task agent applies it (for an ADR verdict, `accept-adr`, in both modes), commits and pushes; that new head starts a new review loop under rule 4.
7. **Release PRs** (release-please, production promotion) are merged by the owner (ADR-0003).
8. **Dependabot PRs** (ADR-0020) go through the same loop; with no issue, the reviewer checks them against ADR-0020 and green CI. Every `orchestrate` run picks up the open ones, so the owner does not watch for them (#171).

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
| Git hooks enabled in the clone, gitleaks and `node_modules` installed | `.claude/hooks/session-start.sh` warns | Claude Code | Now |
| Instruction layers: AGENTS.md ≤ 120 lines and ≤ 8 KB; nested ≤ 40 lines | `instruction-budget` check | CI | [#100](https://github.com/AndriiZakopets/pet-game/issues/100) |
| Layers 3: skill frontmatter, `name` = folder, description ≤ 1,024, body ≤ 500 lines | `skill-lint` check | CI | [#100](https://github.com/AndriiZakopets/pet-game/issues/100) |
| Branches 4: PR title is a Conventional Commit | `pr` job in `.github/workflows/pr.yml` (`commitlint.config.js`, tests: `scripts/commitlint/config.test.ts`) | CI | Now ([#101](https://github.com/AndriiZakopets/pet-game/issues/101)) |
| Conventional Commits inside a topic | `.githooks/commit-msg` (commitlint, same config); tests: `sh .githooks/hooks.test.sh` | git | Now ([#101](https://github.com/AndriiZakopets/pet-game/issues/101)) |
| Topic commits name their issue (`Refs: #N`) | `.githooks/commit-msg` (from the branch name); tests: `sh .githooks/hooks.test.sh` | git | Now ([#168](https://github.com/AndriiZakopets/pet-game/issues/168)) |
| Branches 5: PR body has every template heading | `pr-body` job | CI | [#100](https://github.com/AndriiZakopets/pet-game/issues/100) |
| Branches 6: `do-not-merge` label blocks merging | `pr` job in `.github/workflows/pr.yml` (it also runs on a body-only edit while the label is set) | CI | Now ([#101](https://github.com/AndriiZakopets/pet-game/issues/101)) |
| Format and lint the edited file | `PostToolUse` hook on Edit and Write | Claude Code | [#103](https://github.com/AndriiZakopets/pet-game/issues/103) |
| Affected lint, typecheck and tests pass before a turn ends | `Stop` hook | Claude Code | [#103](https://github.com/AndriiZakopets/pet-game/issues/103), after measuring its cost |
| Verifying 1–2: run the change in a real environment, record it in "How it was tested" | PR template section (presence only, `pr-body` job in [#100](https://github.com/AndriiZakopets/pet-game/issues/100)) | — | review-only (whether the check was real and enough) |
| Layers 1–2 and 5, model and session, Branches 1, 3 and 7, decision policy | — | — | review-only (`reviewer` subagent checks the PR) |
| Task lifecycle 1–8: plan, checkpoints, reports, stage record, new owner requests, PR split, modes | — | — | review-only (the agent follows `run-task`; the plan and stage comments are on the issue) |
| Review and merge 1–8: CI first, fresh review and round inputs, verdict, one-round default and 2-round cap, merge checklist, owner-wait cases | `--match-head-commit` refuses a merge if the head moved after the checklist read it | GitHub | the rest review-only (the agent follows `review-change`; the review record is in the PR) |

Claude Code hooks are fast feedback, never the only enforcement: each rule they cover also lives in git hooks or CI, which bind every tool.

## Sources

Accessed 2026-12-06.

- Claude Code hooks reference (events, `matcher`, `tool_input.command` on stdin, exit code 2 blocks and returns stderr to the model, `$CLAUDE_PROJECT_DIR`, SessionStart stdout added to context): https://code.claude.com/docs/en/hooks
- Claude Code subagents (`.claude/agents/<name>.md`; `name`, `description`, `tools`, `model`: `sonnet`, `opus`, `haiku`, `fable`, a full model ID or `inherit`; `effort`: `low` to `max`; a per-call `model` alias overrides the file's `model`; accessed 2026-12-09): https://code.claude.com/docs/en/sub-agents
- Claude Code skills (`.claude/skills/<name>/SKILL.md`; keep `SKILL.md` under 500 lines): https://code.claude.com/docs/en/skills
- Agent Skills specification (`name` 1–64 characters, lowercase and hyphens, equals the folder; `description` 1–1,024 characters): https://agentskills.io/specification
- Claude Code best practices (keep `CLAUDE.md` to what the agent cannot learn from the code; rules that must always hold belong in hooks or deny rules; a `Stop` hook is overridden after eight consecutive blocks): https://code.claude.com/docs/en/best-practices
- Conventional Commits 1.0.0: https://www.conventionalcommits.org/en/v1.0.0/
- GitHub, pull request templates (`.github/pull_request_template.md`): https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/creating-a-pull-request-template-for-your-repository
- `gh pr create` (`--template`; `--body` skips the template): https://cli.github.com/manual/gh_pr_create
- Research behind ADR-0010, with further sources: [docs/research/006-ai-dev-framework.md](../research/006-ai-dev-framework.md).
