# ADR-0010: AI development framework — in-house skills, hooks and subagents on top of AGENTS.md

- **Status:** Proposed
- **Date:** 2026-12-06
- **Research:** [docs/research/006-ai-dev-framework.md](../research/006-ai-dev-framework.md)

## Context

Agents do almost all the work here, in short chats (one task = one chat, ROADMAP), loading decisions from files (ADR-0001) in English for token cost (ADR-0002). The total budget is $30/month **including** the AI subscription (VISION). The repository already has the spine of a spec-driven process: backlog tasks with acceptance criteria, research reports, ADRs, standards, a glossary and a 54-line AGENTS.md. What it lacks: the recurring procedures (start a task, write a report, run the docs sweep, open a PR, accept an ADR) are re-explained in every prompt, and deterministic rules are enforced only by the `main` git hooks.

Occasional collaborators may use Codex, Copilot or Gemini, so instructions must not depend on one vendor.

## Options considered

1. **GitHub Spec Kit** — strongest spec gates. Python/uv toolchain, `.specify/` duplicates backlog and ADRs, near-daily releases. $0.
2. **OpenSpec** — lightest framework, Node CLI, living specs plus delta specs per change. Duplicates task files; breaking v2.0 four weeks ago. $0.
3. **BMAD Method** — persona agents and full agile ceremony. Highest token use, v7 rebuild one week old, writes into AGENTS.md. $0.
4. **In-house lightweight setup** (chosen) — keep AGENTS.md + tasks + ADRs, add skills, hooks, subagents and a model-per-step policy. $0; about one task of writing.
5. **Status quo** — procedures stay in prompts; every chat pays for them again.

## Decision

### 1. Framework

No external spec-driven framework. Extend the existing process (option 4). We borrow ideas, not tools:

- Spec Kit's clarify and analyze checklist goes into the `write-spec` skill.
- BMAD's fast lane versus full track becomes the lanes in section 3.
- OpenSpec's living behaviour specs are deferred to Phase C (owner question 3 in the report).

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

Every piece of work starts from a task file (whatever backlog format task-5 settles on). The agent picks a lane at the start of `work-task`:

| Step | Lane S: small change | Lane F: feature | Lane R: research or decision | Skill | Model, effort |
|---|---|---|---|---|---|
| 1. Start | ✓ | ✓ | ✓ | `work-task` | session model |
| 2. Spec: acceptance criteria (EARS), clarify questions, test level per criterion | criteria already in the task | ✓ (first commit of the PR) | — | `write-spec` | Opus, high |
| 3. Plan | in head | plan mode, in chat; persisted in the task Notes only if the work spans chats | — | — | Opus (`opusplan` is fine) |
| 4. Research and ADR | — | only if a costly-to-reverse choice appears | ✓ | `research-report` | Opus, medium; web fetching in a `source-fetcher` subagent |
| 5. Implement test-first | ✓ | ✓ | — | `tdd-core` (Phase B) | Sonnet, medium |
| 6. Tests at the lowest level that catches the failure | ✓ | ✓ | — | `tdd-core` | Sonnet |
| 7. Review in a fresh context against criteria and standards | self-check with the skill | `reviewer` subagent | `reviewer` subagent for the ADR | `review-change` | Opus, medium |
| 8. Docs sweep | ✓ | ✓ | ✓ | `docs-sweep` | Sonnet or Haiku |
| 9. PR | ✓ | ✓ | ✓ | `open-pr` | session model |
| 10. Owner verdict on an ADR | — | if step 4 ran | ✓ | `accept-adr` | session model |

The "Model, effort" column is applied as section 5 describes: by the model of the chat that runs the step, or by the subagent's own `model`. It never means switching models inside one chat. In lanes S and R, inline steps run on the chat's model. The column applies to lane F's separate chats and to subagent rows.

Lane S fits within one chat and the task's existing criteria. Anything bigger is lane F, or is split into tasks first.

### 4. Outputs to create

This is the consumable list for task-11. "Now" means plain Markdown and POSIX `sh`, with no toolchain needed, so task-11 creates it. "Phase B" needs the Node toolchain, so task-11 specifies it and it becomes a Phase B task under task-12.

**Skills** (`.claude/skills/<name>/SKILL.md`)

| Skill | Purpose | Sources it condenses | When |
|---|---|---|---|
| `work-task` | Read the task and its links, set `In Progress`, create the topic branch, pick a lane, define done | AGENTS.md "Working a task", `backlog/README.md` | Now |
| `write-spec` | Goal → EARS acceptance criteria, clarify questions, analyze step (criteria vs standards), test level per criterion | `backlog/README.md`, `engineering.md` → Testing | Now |
| `research-report` | Research procedure, report skeleton, sources format, Proposed ADR, decision policy (what the agent decides vs the owner) | `docs/research/README.md`, `docs/adr/template.md`, ADR README | Now |
| `docs-sweep` | Propagation sweep: list changed values, `git grep` each, fix living docs, record in Notes | `engineering.md` → Documentation stays current | Now |
| `review-change` | Hand the diff and the task file to the `reviewer` subagent, then triage findings | standards, task criteria | Now |
| `open-pr` | Rebase on `origin/main`, PR body (docs touched, sweep, skills used, decided-by-agent items, owner questions, monthly cost), `gh pr create` | `engineering.md` → Change management, ADR-0008 | Now |
| `accept-adr` | Record the owner's verdict: ADR status, ADR index, ROADMAP row, follow-ups copied into tasks, sweep, close the task | ADR README, `engineering.md` rules 2–4 | Now |
| `tdd-core` | Red, green, refactor on the functional core with the real test, property and mutation commands | ADR-0014, ADR-0006 test stack | Phase B |

**Subagents** (`.claude/agents/<name>.md`, Claude Code only; other tools run the same skill inline)

| Subagent | Tools | Model | Purpose | When |
|---|---|---|---|---|
| `reviewer` | read-only (Read, Grep, Glob, read-only Bash) | `opus` | Review a diff in a fresh context against the task criteria and standards; findings only, no edits | Now |
| `source-fetcher` | WebFetch, WebSearch | `sonnet` | Fetch primary sources; return facts with URL, access date and "unverified" marks | Now |
| built-in `Explore` | — | pass `haiku` or `sonnet` per call | Broad code and docs search; no custom definition | — |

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
| Task lint: frontmatter fields and status values, unique ids, dependencies exist, ROADMAP row exists | CI | Phase B (after task-5) |
| Conventional Commits message | `commit-msg` git hook | Phase B, in the hook runner |
| Format and lint staged files | `pre-commit` git hook | Phase B |

### 5. Model and session policy

**Pick the model at chat start and keep it.** Switching models mid-chat, or editing AGENTS.md mid-chat, likely throws away the prompt cache (caches are per model and per prefix; see the report).

Per-step models from section 3 are applied in two ways, never by a mid-chat `/model` switch:

- **Separate chats per step in lane F.** The spec chat (Opus, `high`) ends with the spec committed as the PR's first commit. Implementation runs in a new chat (Sonnet, `medium`) that starts from the task file and that commit. Lanes S and R run in one chat on one model: Sonnet for S, Opus for R.
- **Subagents carry their own model** while the session keeps its model: `reviewer` runs on `opus`, `source-fetcher` on `sonnet`, and `Explore` calls pass `haiku` or `sonnet`.
- **Allowed exception: `opusplan`.** It switches by design (Opus in plan mode, Sonnet while executing) and may be the chat model for lane F when the spec, plan and implementation fit in one chat.

Defaults by kind of work:

- **Opus** for research, specs, architecture, ADRs and review.
- **Sonnet**, or `opusplan`, for implementing from a clear spec.
- **Haiku** or **Sonnet** subagents for exploration, fetching and sweeps.
- **Effort:** `medium` by default, `high` for specs and architecture.

**Session hygiene:**

- One task per chat; `/clear` between unrelated work.
- After two failed corrections, restart with a summary prompt.
- Use `/compact <focus>` only inside one task.
- No MCP server unless task-9 adopts it; prefer CLIs (`gh`, `gcloud`).
- Parallel multi-agent runs are opt-in. Agent teams cost about 7× the tokens.

### 6. Subscription (recommendation; the owner decides)

**Claude Pro at $20/month**, billed monthly, as the single AI subscription. Prices exclude tax, so that leaves about $10 for infrastructure before tax, or about $6 if 20% Ukrainian VAT applies (**unverified**; owner question 1 in the report).

- Switch to annual billing ($17/month, $200 up front) only after three months of fitting within Pro's limits.
- Max ($100) and the $200 tier break the budget.
- **Fallback:** GitHub Copilot Pro ($10) when Pro + tax + infrastructure exceeds $30/month. It has a much smaller agent allowance.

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
- Phase C starts (living specs);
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
  - Move the `main` guard and the new `commit-msg` and `pre-commit` hooks into the hook runner.
- **task-9:** the `PreToolUse` block on infrastructure writes outside CI, aligned with the agent identities.
- **task-5:** task lint follows the backlog format it picks; `work-task` refers to that format.
- **Owner:** choose the subscription (section 6) and update VISION if the budget split changes.
