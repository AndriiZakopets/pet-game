# ADR-0010: AI development framework — in-house skills, hooks and subagents on top of AGENTS.md

- **Status:** Accepted (2026-12-06). Amended by [ADR-0021](0021-agent-merges-after-review-loop.md) (Accepted 2026-12-07): review after the PR, then the agent merges. Amended by [ADR-0025](0025-one-agent-runs-a-task-end-to-end.md) (2026-12-10): plan step, the `run-task` and `orchestrate` skills, model roles.
- **Date:** 2026-12-06
- **Research:** [docs/research/006-ai-dev-framework.md](../research/006-ai-dev-framework.md)
- **Changes:** [ADR-0013](0013-observability-security-cost.md) → budget input: C is its own ceiling ($10, up to $15 by an owner decision in a PR), independent of the AI subscription; VAT contingency removed (owner's budget change, 2026-12-06). Every cap, budget, brake and the kill switch at G = C − GitHub spend stay as ADR-0013 sets them. ADR-0013's status line says `Amended by ADR-0010: budget input independent of the AI subscription; VAT contingency removed`.

## Context

Agents do almost all the work here, in short chats (one task = one chat, ROADMAP), loading decisions from files (ADR-0001) in English for token cost (ADR-0002). The AI subscription is budgeted on its own; everything else has a ceiling of $10/month (VISION, owner 2026-12-06; the first draft assumed $30 in total including the subscription). The repository already has the spine of a spec-driven process: backlog tasks with acceptance criteria, research reports, ADRs, standards, a glossary and a 54-line AGENTS.md. What it lacks: the recurring procedures (start a task, write a report, run the docs sweep, open a PR, accept an ADR) are re-explained in every prompt, and deterministic rules are enforced only by the `main` git hooks.

Occasional collaborators may use Codex, Copilot or Gemini, so instructions must not depend on one vendor.

## Options considered

1. **GitHub Spec Kit** — strongest spec gates. Python/uv toolchain, `.specify/` duplicates backlog and ADRs, near-daily releases. $0. (Owner, 2026-12-06: trialled on the first Phase C feature, section 1.)
2. **OpenSpec** — lightest framework, Node CLI, living specs plus delta specs per change. Duplicates task files; breaking v2.0 four weeks ago. $0.
3. **BMAD Method** — persona agents and full agile ceremony. Highest token use, v7 rebuild one week old, writes into AGENTS.md. $0.
4. **In-house lightweight setup** (chosen) — keep AGENTS.md + tasks + ADRs, add skills, hooks, subagents and a model-per-step policy. $0; about one task of writing.
5. **Status quo** — procedures stay in prompts; every chat pays for them again.

## Decision

### 1. Framework

No external spec-driven framework for now. Extend the existing process (option 4). We borrow ideas, not tools:

- Spec Kit's clarify and analyze checklist goes into the `write-spec` skill.
- BMAD's fast lane versus full track becomes the lanes in section 3.
- OpenSpec's living behaviour specs are deferred to Phase C (owner question 3 in the report).

**Spec Kit trial (owner, 2026-12-06).** GitHub Spec Kit (option 1) is trialled on the first Phase C feature: that one feature goes through Spec Kit's spec, plan and tasks flow, pinned to one release, instead of `write-spec`; the backlog task (issue after task-107) stays the task of record. After that feature merges, the owner decides whether to keep Spec Kit (then an ADR amends this section) or drop it (then the in-house lane F stays as written). Tracked in task-108; the first Phase C feature task carries a pointer to it.

### 2. Instruction layers (what is loaded when)

| Layer | Loaded | Holds | Budget |
|---|---|---|---|
| `AGENTS.md` (canonical, tool-neutral) | every turn | map, non-negotiables, conventions, commands | ≤ 120 lines and ≤ 8 KB, checked in CI |
| `CLAUDE.md` | every turn (Claude Code) | only `@AGENTS.md` | 1 line |
| Nested `AGENTS.md` in a package (Phase B) | when working in that directory | package-specific commands and rules | ≤ 40 lines |
| Skills `.claude/skills/<name>/SKILL.md` | description always (~100 tokens); body on use | procedures | body ≤ 500 lines |
| `docs/standards/`, VISION, ADRs, research | on demand, through the AGENTS.md map | rules and reasoning | — |
| Hooks, git hooks, CI | never in context; output only on failure | deterministic rules | — |

Rules:

- A rule with no exceptions is enforced by a hook or check, not repeated in prose.
- Path-scoped `.claude/rules/` is not used, because it is Claude-only. Nested `AGENTS.md` files serve that role.
- Skills follow the Agent Skills spec fields only (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`), so any tool can read them. Model and effort guidance goes in the skill body.
- AGENTS.md gets one map line pointing at `.claude/skills/` and telling any agent to read the matching `SKILL.md` before that step.

### 3. Feature lifecycle

Every piece of work starts from a task: a GitHub issue (ADR-0009), or a task file until task-107 migrates the backlog. The agent picks a lane at the start of `work-task`:

*Amended by ADR-0021 (2026-12-07) and ADR-0025 (2026-12-10): review after the PR in every lane, then the agent merges; a plan on the issue; CI before review; model roles.* `run-task` chains these steps for one task; `orchestrate` runs several tasks (ADR-0025).

| Step | Lane S: small change | Lane F: feature | Lane R: research or decision | Skill | Model role |
|---|---|---|---|---|---|
| 1. Start | ✓ | ✓ | ✓ | `work-task` | session model |
| 2. Plan, posted as an issue comment | ✓ (a few lines) | ✓ | ✓ | `run-task` | session model |
| 3. Spec: acceptance criteria (EARS), clarify questions, test level per criterion | criteria already in the task | ✓ (in the issue body) | — | `write-spec` | default |
| 4. Research and ADR | — | only if a costly-to-reverse choice appears | ✓ | `research-report` | default; web fetching in a `source-fetcher` subagent (light) |
| 5. Implement test-first, tests at the lowest level that catches the failure | ✓ | ✓ | — | `tdd-core` (Phase B) | default; light for docs-only work and chores |
| 6. Verify by running it | ✓ | ✓ | — | `run-task` | session model |
| 7. Docs sweep | ✓ | ✓ | ✓ | `docs-sweep` | session model |
| 8. PR, then green CI | ✓ | ✓ | ✓ | `open-pr` | session model |
| 9. Review in a fresh context, fix (one round; a second only for a blocker, amended 2026-12-11 by ADR-0021), merge | ✓ | ✓ | ✓ (the Proposed ADR waits for the owner) | `review-change` | `reviewer` subagent: default; light for docs-only PRs |
| 10. Owner verdict on an ADR | — | if step 4 ran | ✓ | `accept-adr` | session model |

The "Model role" column names the roles in [`docs/standards/ai-agents.md`](../standards/ai-agents.md) → Model and session 2 (default: Opus, medium effort; light: Sonnet). A role is applied by the model a chat starts on, or by a subagent's own `model` and `effort`; never by switching models inside one chat. The owner overrides it per task with a `Model:` line in the issue's Notes.

Lane S fits within one chat and the task's existing criteria. Anything bigger is lane F, or is split into tasks first.

### 4. Outputs to create

This is the consumable list for task-11. "Now" means plain Markdown and POSIX `sh`, with no toolchain needed, so task-11 creates it. "Phase B" needs the Node toolchain, so task-11 specifies it and it becomes a Phase B task under the Bootstrap epic, blocked by task-12 (ADR-0009).

**Skills** (`.claude/skills/<name>/SKILL.md`)

| Skill | Purpose | Sources it condenses | When |
|---|---|---|---|
| `work-task` | Read the task and its links, set `In Progress`, create the topic branch, pick a lane, define done | AGENTS.md "Working a task", `backlog/README.md` | Now |
| `write-spec` | Goal → EARS acceptance criteria, clarify questions, analyze step (criteria vs standards), test level per criterion | `backlog/README.md`, `engineering.md` → Testing | Now |
| `research-report` | Research procedure, report skeleton, sources format, Proposed ADR, decision policy (what the agent decides vs the owner) | `docs/research/README.md`, `docs/adr/template.md`, ADR README | Now |
| `docs-sweep` | Propagation sweep: list changed values, `git grep` each, fix living docs, record in Notes | `engineering.md` → Documentation stays current | Now |
| `review-change` | Fresh-context review rounds (a new `reviewer` per round; a round 2, only after a blocker, verifies the previous findings), fixes, merge checklist and merge (amended by ADR-0021 and ADR-0025) | standards, task criteria | Now |
| `open-pr` | Rebase on `origin/main`, PR body (docs touched, sweep, skills used, decided-by-agent items, owner questions, monthly cost), `gh pr create` | `engineering.md` → Change management, ADR-0008 | Now |
| `accept-adr` | Record the owner's verdict: ADR status, ADR index, ROADMAP row, follow-ups copied into tasks, sweep, close the task | ADR README, `engineering.md` rules 2–4 | Now |
| `run-task` | One task end to end: the steps of section 3, owner checkpoints, stage record for resuming (ADR-0025, 2026-12-10) | `docs/standards/ai-agents.md` → Task lifecycle | Now |
| `orchestrate` | A goal over several tasks, plus the open Dependabot PRs on every run: task agents, reviews, merges, batched owner questions (ADR-0025, 2026-12-10; #171) | `docs/standards/ai-agents.md` → Task lifecycle 8 | Now |
| `tdd-core` | Red, green, refactor on the functional core with the real test, property and mutation commands | ADR-0014, ADR-0006 test stack | Phase B |

**Subagents** (`.claude/agents/<name>.md`, Claude Code only; other tools run the same skill inline)

| Subagent | Tools | Model | Purpose | When |
|---|---|---|---|---|
| `reviewer` | read-only (Read, Grep, Glob, read-only Bash) | `opus` (default role; light per call for docs-only PRs, *amended by ADR-0025, 2026-12-10*) | Review a diff in a fresh context against the task criteria and standards; findings only, no edits | Now |
| `source-fetcher` | WebFetch, WebSearch | `sonnet` | Fetch primary sources; return facts with URL, access date and "unverified" marks | Now |
| built-in `Explore` | — | pass the light role's model per call (*amended by ADR-0025, 2026-12-10*) | Broad code and docs search; no custom definition | — |

**Claude Code hooks** (`.claude/settings.json`, committed). They give fast feedback but are never the only enforcement: each rule also lives in git hooks or CI.

| Event | Does | When |
|---|---|---|
| `PreToolUse` on Bash | Block (exit 2) `--no-verify`, `git push` to `main`, and force-push to `main` | Now (POSIX `sh` script in `.claude/hooks/`) |
| `SessionStart` | Warn if `core.hooksPath` is not `.githooks`; print the branch | Now |
| `PostToolUse` on Edit and Write | `oxfmt` + `oxlint` on the edited file, output only on failure | Phase B |
| `Stop` | Run affected `lint typecheck test`; block the stop on failure (bounded by Claude Code's eight-stop override) | Phase B, after measuring its cost |
| `PreToolUse` on Bash | Block `tofu apply` and `gcloud` writes outside CI, once project IDs exist | Phase B, with task-9 |

Test-output filtering: configure terse reporters (Vitest prints failures only) rather than a filtering hook. Add a hook only if output still floods context.

**Tool-neutral checks** (git hooks and CI, work for every collaborator)

| Check | Where | When |
|---|---|---|
| PR template `.github/pull_request_template.md` with Docs touched, Sweep, Skills used, Decided by agent, Owner questions, Monthly cost | GitHub | Now |
| Instruction budget: AGENTS.md ≤ 120 lines and ≤ 8 KB, nested ≤ 40 lines | CI | Phase B |
| Skill lint: Agent Skills spec frontmatter, `name` equals the folder, description ≤ 1,024 characters, body ≤ 500 lines | CI | Phase B |
| Markdown links resolve | CI | Phase B |
| ADR index matches each ADR's status line; open tasks cite no stale ADR status | CI | Phase B |
| Issue-structure check (ADR-0009): every open non-epic issue has one parent epic, one priority label and a milestone | CI | Phase B (after task-107) |
| Conventional Commits message | `commit-msg` git hook | Done in [#101](https://github.com/AndriiZakopets/pet-game/issues/101), in `.githooks/` (no hook runner) |
| Format and lint staged files | `pre-commit` git hook | Done in [#101](https://github.com/AndriiZakopets/pet-game/issues/101) (check only) |

### 5. Model and session policy

**Pick the model at chat start and keep it.** Switching models mid-chat, or editing AGENTS.md mid-chat, likely throws away the prompt cache (caches are per model and per prefix; see the report).

*Amended by ADR-0025 (2026-12-10):* three roles replace the per-step models, to save tokens. **Default** (`opus`, effort `medium`) for code, netcode, security, design, specs, research, ADRs, the orchestrator and reviews of such PRs; **light** (`sonnet`, effort `medium`) for docs-only changes, chores, mechanical edits, fetching sources, exploration and reviews of docs-only PRs; **heavy** (`opus`, effort `high`) only for one short, self-contained question behind a costly-to-reverse choice, in a separate subagent or thread with the few files it needs. The table of record is [`docs/standards/ai-agents.md`](../standards/ai-agents.md) → Model and session 2. Roles are applied without a mid-chat `/model` switch:

- **A chat's model at its start**: picked by the owner, or by the orchestrator when it starts a task agent with the host's model option.
- **Subagents carry their own model**: `reviewer` runs on the default role (`opus`, `medium`) and is passed the light model per call for a docs-only PR (as `ai-agents.md` defines it: no agent instructions or rules touched); `source-fetcher` runs on the light role; `Explore` calls pass the light model.
- **The owner overrides** per task with a `Model: default` or `Model: light` line in the issue's Notes, or in chat.

**Session hygiene:**

- One task per chat; `/clear` between unrelated work.
- After two failed corrections, restart with a summary prompt.
- Use `/compact <focus>` only inside one task.
- No MCP server unless task-9 adopts it; prefer CLIs (`gh`, `gcloud`).
- Parallel multi-agent runs are opt-in. Agent teams cost about 7× the tokens.

### 6. Subscription

**Claude Pro at $20/month** (list price), billed monthly, as the single AI subscription (owner, 2026-12-06). It is budgeted separately from everything else, so tax on it does not change the $10/month ceiling for the rest (VISION).

- Switch to annual billing ($17/month, $200 up front) only after three months of fitting within Pro's limits.
- Max ($100) and the $200 tier are a different subscription decision for the owner; nothing in this ADR assumes them.
- **Fallback:** GitHub Copilot Pro ($10) if Pro's limits block work (see Revisit). It has a much smaller agent allowance.

Prices and sources are in the research report.

### 7. Collaborators on other tools

They read AGENTS.md (Codex, Copilot and Gemini read it natively or by setting). They follow skills by reading `SKILL.md` through the AGENTS.md pointer; Copilot discovers `.claude/skills/` itself. They are bound by the same git hooks and CI.

If a regular Codex collaborator appears, add an `.agents/skills/` mirror generated from `.claude/skills/` plus a CI check that the two stay in sync.

## Consequences

**Easier:**

- Prompts shrink to "work on task-N": each procedure lives once, in a skill.
- Deterministic rules stop costing tokens.
- Any tool can follow the process.
- There is no framework churn to track.

**Harder:**

- We maintain about eight skills ourselves.
- Claude-only pieces (subagents, `.claude/settings.json` hooks) need tool-neutral twins in git hooks and CI.
- Pro's limits may constrain nightly parallel runs (report, owner question 2).

**Revisit when:**

- a skill grows past 500 lines, or was not used in any PR during the last month (judged from the skills named in PR bodies by `open-pr`; merge or delete it);
- Phase C starts (living specs; the Spec Kit trial, task-108);
- the Spec Kit trial ends (task-108): keep (amend section 1) or drop;
- Pro's limits block work for two weeks running;
- a collaborator joins regularly with another tool.

### Follow-ups

Each is copied into the named task's Notes in the PR that accepts this ADR.

- **task-11:**
  - Create the "Now" skills, the two subagents, the two "Now" hooks and the PR template.
  - Add the `.claude/skills/` map line to AGENTS.md.
  - Specify the "Phase B" hooks, checks and the `tdd-core` skill as tasks under task-12.
  - Set the instruction budgets if they should differ from section 2.
- **task-12** (Phase B):
  - Implement the Phase B rows of section 4.
  - Write `tdd-core` with the real commands.
  - Move the `main` guard and the new `commit-msg` and `pre-commit` hooks into the hook runner. (Dropped in [#101](https://github.com/AndriiZakopets/pet-game/issues/101): the hooks stay in `.githooks/`.)
- **task-9:** the `PreToolUse` block on infrastructure writes outside CI, aligned with the agent identities.
- **task-5:** task lint follows the backlog format it picks; `work-task` refers to that format. (Superseded by ADR-0009: the issue-structure check in task-102; `work-task` switches to issues in task-107.)
- **task-108** (new, owner 2026-12-06): trial Spec Kit on the first Phase C feature, then the owner decides keep or drop; the first Phase C feature task (task-45, first in C1) points to it.
- **Owner:** choose the subscription (section 6) and update VISION if the budget split changes. (Done 2026-12-06: Claude Pro monthly, budgeted separately; VISION updated.)

## Owner's verdict

- **2026-12-06: accepted** (owner, in chat), with the option "trial Spec Kit on the first Phase C feature, then decide whether to keep it": the in-house setup (option 4) is the framework now, and Spec Kit (option 1) gets one trial in Phase C (section 1, task-108). Answers to research 006 → "Open questions for the owner", the recommended option for each:
  1. **Subscription:** Claude Pro, $20 monthly. Budgeted separately (owner's budget change, 2026-12-06): everything except the AI subscription gets $10/month, up to $15 only with an explicit owner decision in a PR; whether VAT applies no longer matters.
  2. **Pro's limits:** measure for two weeks with `/usage` and revisit.
  3. **Living behaviour specs:** decide in Phase C, together with the Spec Kit trial.
  4. **Second-opinion review by another vendor:** no, until a real bug escapes the reviewer subagent.
  5. The agent's light choices in task-6 (`.claude/skills/` location, instruction budgets, skill and subagent names, no `.claude/rules/`, specs in the task's acceptance criteria): confirmed.

## Revision log

- 2026-12-06, first draft (task-6).
- 2026-12-06, accepted: Spec Kit trial added to section 1 and Revisit; ADR-0009's changes applied (task issue, issue-structure check instead of task lint, Phase B tasks under the Bootstrap epic); subscription section and Context follow the owner's budget change (AI subscription budgeted separately; the VAT contingency removed); Changes line amends ADR-0013's budget input (review r1).
- 2026-12-10, amended by ADR-0025 (accepted that day; owner: accepted ADRs are updated in place to state the current rule): section 3 table (plan, verify, CI, review after the PR in every lane, model roles; also brings in ADR-0021's change), section 4 skill rows (`review-change`, `run-task`, `orchestrate`) and subagent model column, section 5 model policy (three roles).
- 2026-12-10, section 4 `orchestrate` row: every run also takes the open Dependabot PRs (owner, #171).
