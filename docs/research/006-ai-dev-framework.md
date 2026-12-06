# 006: AI development framework

- Task: task-6
- Date: 2026-12-06
- Outcome: [ADR-0010](../adr/0010-ai-dev-framework.md) **Proposed**

## Question

How do AI agents plan, specify, implement, test and review work in this repository so that results are accurate and cheap in tokens? Concretely:

1. adopt a spec-driven framework (GitHub Spec Kit, OpenSpec, BMAD Method) or keep a lightweight in-house setup (AGENTS.md + task files + ADRs + skills + hooks + subagents);
2. which token-economy techniques apply, with evidence;
3. what the feature lifecycle is, and which steps become skills;
4. which AI subscription fits the $30/month budget;
5. how occasional collaborators using other AI tools work in the same repository.

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| ≤ $30/month in total **including** the AI subscription; infrastructure ≈ $0–10 | VISION | The AI subscription can take about $20 before tax, leaving about $10 for infrastructure (about $6 if 20% VAT applies, **unverified**). Anything at $100+ breaks the budget on its own. |
| Solo developer (≈99%), occasional collaborators | VISION | One primary tool; the repository must still work for someone on Codex, Copilot or Gemini. |
| Agents work in many short chats; decisions live in files | ADR-0001, ROADMAP ("one task = one fresh chat") | The process already keeps chats short and loads context from files. A framework must not undo that. |
| Repository text is English for token cost | ADR-0002 | Same goal: fewer tokens per session. |
| Stack is Node 26 + pnpm + TypeScript 7 | ADR-0006 | A framework that needs Python/uv adds a second toolchain to every clone. |
| Backlog format may change | task-5 (open; may change the backlog format) | The lifecycle must hang on "a task file", not on a specific backlog tool. |
| Functional core, everything tested | ADR-0014, `engineering.md` | Tests are part of the definition of done, not a separate phase an agent may skip. |
| Documentation is always current | `engineering.md` → Documentation stays current | The docs sweep is a recurring, error-prone step: a skill and a check, not a memory. |
| Production only through CI/CD; hooks guard `main` | AGENTS.md, ADR-0008 | Deterministic rules are enforced by git hooks and CI, which work for every tool. |

## Facts

All accessed 2026-12-06. Source keys refer to "Sources". Model names and prices are as published on that date.

### What already exists here (baseline)

- **Always-loaded context today:** `CLAUDE.md` (one line, `@AGENTS.md`) + `AGENTS.md` (54 lines, 4.9 KB ≈ 1.2k tokens). Everything else is behind pointers in the AGENTS.md map (standards about 16 KB, VISION 3 KB, ROADMAP 5 KB) and is read only when a task needs it.
- **Process already in files:** backlog tasks with acceptance criteria (`backlog/README.md`), research reports (`docs/research/README.md`), ADRs (`docs/adr/`), standards, the docs-current rule with a propagation sweep, git hooks guarding `main`.
- **Not yet present:** no skills, no agent hooks, no subagent definitions, no PR template, no automated doc checks. The recurring procedures (start a task, write a report, draft an ADR, run the docs sweep, open a PR, accept an ADR) are re-explained in every chat prompt — this very task's prompt repeats them.

### Spec-driven frameworks

**GitHub Spec Kit** [speckit], [speckit-rel], [speckit-docs], [speckit-brown]

- MIT. `specify` CLI (Python 3.11+, installed with `uv tool install specify-cli`) plus agent slash commands: `/speckit-constitution`, `-specify`, `-clarify`, `-plan`, `-tasks`, `-analyze`, `-implement`, `-converge`; opt-in extensions for bug fixing and idea assessment.
- Writes a `.specify/` directory (constitution, templates, per-feature specs; full per-feature layout **unverified**) plus command or skill files for the chosen agent. Docs list 43 integrations (Claude, Codex, Copilot, Gemini, Kiro, Zed, …).
- Very active: ~154k stars; nine releases between 10 Nov and 4 Dec (latest v1.4.8, 2026-12-04).
- Brownfield: supported, but the guide says `init` "does not infer specifications for existing behavior".
- Token cost: no figures in its docs (**unverified**). OpenSpec's README calls it "thorough but heavyweight. Rigid phase gates, lots of Markdown, Python setup" — a competitor's claim.

**OpenSpec** (Fission-AI) [openspec], [openspec-rel], [openspec-tools]

- MIT. CLI on npm (`@fission-ai/openspec`, Node 22.20+) or a curl/PowerShell installer; `openspec init`.
- Workflow: `/openspec-explore` → `/openspec-propose <name>` → `/openspec-apply-change` → `/openspec-archive-change`. Each change is a folder `openspec/changes/<change>/` with `proposal.md`, delta `specs/`, `design.md`, `tasks.md`; archiving merges the deltas into the living specs.
- Installs its commands as Agent Skills in `.agents/skills/`; does not create or edit AGENTS.md. 30+ tools, including Claude Code, Codex, Gemini CLI, Copilot, Cursor.
- ~76.5k stars; v2.0.0 (2026-11-11) removed the old `/opsx:*` commands; latest v2.3.0 (2026-12-02). Telemetry on by default (opt-out).
- Stated as "built for brownfield"; advises clearing context before implementation and using high-reasoning models.

**BMAD Method** [bmad], [bmad-rel], [bmad-docs], [bmad-brown]

- MIT. `npx bmad-method install` (Node 22+, plus uv for `bmad setup`). v7.0.0 (2026-11-29) was a "ground-up rebuild on the open Agent Skills format"; latest v7.2.0 (2026-12-04).
- Persona agents (analyst, PM, UX, architect, PO, dev) and a coordinator; a fast lane (`bmad-build`) for small changes and a full track (clarify → plan/design → slice into tickets → build and verify). Writes `_bmad/`, `_bmad-output/`, a `tickets/` tree, plan files; `bmad-project-context` writes a block into AGENTS.md.
- ~56k stars. Its own docs warn that "too much planning produces documents nobody reads".

**Common observations**

- All three are MIT, free, maintained, and multi-tool through Agent Skills or commands.
- All three **churn fast**: breaking major versions within the last four weeks (OpenSpec 2.0, BMAD 7.0) and near-daily Spec Kit releases. Pinning a version and updating its generated files becomes recurring work.
- All three bring **their own task and spec store** (`.specify/`, `openspec/changes/`, `_bmad/` + `tickets/`) that overlaps `backlog/`, `docs/adr/` and `docs/research/`. Adopting one means migrating or running two systems side by side.
- None publishes token-cost measurements (**unverified** for all three). The costs are structural: more always-listed commands/skills, more generated Markdown per change that later sessions read.

### Token economy: what the vendor documentation says

Claude Code is the reference here because it is the owner's current tool (this repository has `CLAUDE.md`); equivalents for other tools are listed where documented.

1. **Progressive disclosure via skills.** At startup only each skill's `name` + `description` (+ `when_to_use`) is loaded — about 100 tokens per skill; the `SKILL.md` body (keep under 500 lines, under 5k tokens) loads only when the skill is used; bundled scripts are executed, not loaded [cc-skills], [skills-overview]. The skill listing budget is 1% of the context window, max 1,536 characters per skill [cc-skills].
2. **Always-loaded rules cost every turn.** Target under 200 lines per `CLAUDE.md`; longer files "consume more context and may reduce adherence" [cc-memory], [cc-costs]. Path-scoped rules (`.claude/rules/*.md` with `paths:`) load only when matching files are touched [cc-memory]. Codex stops concatenating AGENTS.md files at 32 KiB by default [codex-agents]. Best practice: put in the instructions file only what the agent cannot learn from the repository, and move rules with no exceptions into hooks or deny rules [cc-best].
3. **Hooks for deterministic checks.** Hooks run shell commands on events (`PreToolUse`, `PostToolUse`, `Stop`, `SessionStart`, … 34 events) configured in `.claude/settings.json`; exit code 2 blocks the action and feeds stderr back to the model [cc-hooks]. They cost zero model tokens to *enforce* a rule, and a `PreToolUse` hook can also *filter* verbose output (e.g. keep the last 100 lines of a test run) [cc-costs]. A `Stop` hook can refuse to end the turn until a check passes; Claude Code overrides it after eight consecutive blocked stops [cc-best].
4. **Subagents for exploration and review.** Each subagent runs in its own context window and returns only a summary; definitions live in `.claude/agents/` with a per-agent `model` and tool list; built-in `Explore` (read-only search) and `Plan` start without CLAUDE.md [cc-subagents]. The costs page recommends delegating verbose operations to subagents and `model: haiku` for simple ones [cc-costs]. Best-practices page: a reviewer subagent is useful because "it hasn't seen your reasoning" [cc-best]. Counter-evidence: agent teams use "approximately 7x more tokens than standard sessions" [cc-costs] — fan-out is not free.
5. **Model choice per task type.** Aliases `opus`, `sonnet`, `haiku`, `opusplan` (Opus while planning, Sonnet while executing); `default` is Opus 5.5 on Pro and above; effort levels `low`–`max`, default `medium` on current models; skills and subagents can set `model` and `effort` in frontmatter [cc-model]. API list prices per MTok (input/output): Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50 for prompts up to 100k tokens ($0.50/$2.50 above) [api-pricing] — Haiku is 40× cheaper than Opus per token on prompts up to 100k tokens, 8× above. On a subscription the price is the same, but heavier models use up the 5-hour and weekly limits faster (exact weights **unverified**).
6. **Prompt caching.** Claude Code caches automatically [cc-costs]; on a subscription the cache lasts about an hour, on an API key five minutes [cc-best]. Cache reads cost 0.05–0.1× of base input, writes 1.25× (5 min) or 2× (1 h) [prompt-caching]. A cache hit needs an identical prefix, so a stable, small instruction prefix is cheap on every turn and editing AGENTS.md or switching models mid-chat invalidates it (model-switch invalidation **unverified** from docs; follows from per-model caches).
7. **Keeping chats short.** `/clear` between unrelated tasks; "/clear plus one new prompt that folds in what you learned works better almost every time", after two failed corrections; `/compact <focus>`; plan mode; course-correct early with Esc or `/rewind` [cc-best], [cc-costs]. Prefer CLI tools (`gh`, `gcloud`) over MCP servers; MCP tools are deferred by default [cc-costs].
8. **Scale reference.** Anthropic reports enterprise averages of about $13 per developer per active day at API prices [cc-costs] — far above a $20 subscription, which is why subscription limits, not dollars, are this project's real constraint.

### Cross-tool support (collaborators)

- **AGENTS.md** is an open Markdown format stewarded by the Agentic AI Foundation under the Linux Foundation; the nearest file in the tree wins [agentsmd]. Read natively by Codex [codex-agents], GitHub Copilot (which also reads a root `CLAUDE.md` or `GEMINI.md`) [copilot-instr], Gemini CLI via `context.fileName` [gemini-md]; agents.md lists Cursor, Windsurf, Zed, Aider and others (per-tool **unverified**).
- **Claude Code** reads AGENTS.md natively only when no CLAUDE.md exists; the documented pattern is a CLAUDE.md containing `@AGENTS.md` [cc-memory] — exactly what this repository does. Symlinks on Windows need admin or Developer Mode, so the import is the right choice here.
- **Agent Skills** is an open standard originally from Anthropic [agentskills]: a folder with `SKILL.md`, required `name` (1–64 chars, lowercase-hyphen, equals the folder name) and `description` (≤1,024 chars), optional `license`, `compatibility`, `metadata`, `allowed-tools` [agentskills-spec]. Claude-Code-only frontmatter (`model`, `effort`, `context`, `disable-model-invocation`, …) works only in Claude Code [cc-skills].
- **Skill directories differ:** Claude Code reads `.claude/skills/` [cc-skills]; Codex reads `.agents/skills/` [codex-skills]; Copilot reads `.github/skills/`, `.claude/skills/` and `.agents/skills/` [copilot-skills]. Whether Claude Code also reads `.agents/skills/` is **unverified**.
- **Hooks and subagents are not portable**: formats are per tool. Gemini CLI's support for skills, hooks and subagents is **unverified**. Git hooks and CI are the tool-neutral layer.

### AI subscriptions (prices on 2026-12-06)

| Plan | Price/month | Coding agent | Limits as published | Source |
|---|---|---|---|---|
| Claude Pro | **$20** ($17 billed annually, $200 up front) | Claude Code (terminal, IDE) | 5-hour and weekly limits, shared with claude.ai; Opus, Sonnet, Haiku | [claude-pricing], [claude-cc-plans] |
| Claude Max | $100 | Claude Code | 5× Pro | [claude-pricing] |
| Claude top tier ("Ultra", formerly Max 20×) | $200 | Claude Code | 10× Pro weekly | [claude-pricing] |
| ChatGPT Plus | $20 | Codex CLI, IDE, web | messages per 5 hours, weekly caps | [openai-pricing] |
| ChatGPT Go | $8 | "limited" Codex | lightweight coding | [openai-pricing] |
| GitHub Copilot Pro | **$10** | Copilot CLI and coding agent | unlimited completions, $15/month of AI credits (Opus, Sonnet, GPT, Gemini) | [copilot-plans] |
| GitHub Copilot Pro+ | $39 | as above, plus third-party agents | $70/month of AI credits | [copilot-plans] |
| Google AI Pro | **unverified** in USD (UAH 909.99/month on the Ukrainian page) | Antigravity CLI (Gemini CLI moved to it for individuals on 2026-06-18) | 4× free Gemini limits | [google-ai], [gemini-cli] |
| Cursor | **unverified** (pricing URL redirected to another product on 2026-12-06) | — | — | [cursor] |

Notes:

- Copilot Pro's page contradicts itself about third-party agents (Claude Code, Codex) on Pro [copilot-plans]; **unverified**.
- At the Opus 5.5 API rate, $15 of Copilot AI credits is roughly 0.75 MTok of Opus output — a handful of agentic sessions per month (estimate; Copilot's credit-to-token mapping **unverified**).
- Prices are in USD before tax; Ukrainian VAT on digital services may apply (**unverified**).

## Options

### Option A — Adopt GitHub Spec Kit

- **Fit:** strongest spec discipline (constitution, clarify, analyze gates). Constitution ≈ our AGENTS.md + standards; per-feature specs ≈ our task files.
- **Cost:** free. Python/uv as a second toolchain; `.specify/` alongside `backlog/` and `docs/adr/`.
- **Tokens:** more phases per change, each producing Markdown that the next phase reads; heavy for one-chat tasks.
- **Risks:** near-daily releases; double bookkeeping with the backlog; migration if dropped.

### Option B — Adopt OpenSpec

- **Fit:** lightest of the three; Node-based; delta specs per change and **living specs** of current behaviour are a genuinely useful idea we lack. Skills in `.agents/skills/` work across tools.
- **Cost:** free; telemetry on by default.
- **Tokens:** moderate; a change folder of four files per change.
- **Risks:** v2.0 broke commands four weeks ago; `openspec/changes/` duplicates task files; does not touch AGENTS.md, so our rules stay separate from its flow.

### Option C — Adopt BMAD Method

- **Fit:** full agile team simulation; fast lane for small changes.
- **Cost:** free; Node + uv.
- **Tokens:** highest — persona hand-offs and planning artefacts; built for larger teams' ceremony.
- **Risks:** v7 rebuild one week old; writes into AGENTS.md; persona model does not match a solo developer's one-chat tasks.

### Option D — In-house lightweight setup (extend what exists)

- **What:** keep AGENTS.md (tool-neutral, small) + backlog tasks with acceptance criteria + research reports + ADRs; add **skills** for every recurring procedure, **hooks** and **git hooks/CI** for every deterministic rule, a few **subagents** for exploration and review, and a **model-per-step** policy. Borrow ideas, not tools: OpenSpec's living specs (later, when product code exists), Spec Kit's clarify/analyze checklist inside the spec skill, BMAD's fast lane vs full track.
- **Fit:** matches the existing process; no migration; works with whatever task-5 picks.
- **Cost:** free; effort is writing ~8 short skills and a few hook scripts (task-11, Phase B).
- **Tokens:** lowest; only skill descriptions are always loaded (~100 tokens each).
- **Risks:** we maintain the procedures ourselves; no community upgrades. Mitigation: skills follow the Agent Skills spec, so a framework can be adopted later without rewriting the task store.

### Option E — Nothing new (status quo)

- Keep repeating procedures in prompts. Zero setup, but every chat pays for the instructions again and accuracy depends on the prompt. Already visibly costly (this task's prompt carries the whole procedure).

## Comparison table

| | A Spec Kit | B OpenSpec | C BMAD | D In-house | E Status quo |
|---|---|---|---|---|---|
| Monthly cost | $0 | $0 | $0 | $0 | $0 |
| Extra toolchain | Python + uv | Node CLI | Node + uv | none | none |
| Overlap with backlog/ADRs | high | medium | high | none | none |
| Always-loaded token cost | medium (commands) | low–medium | high | **low** | low, but procedures in every prompt |
| Per-change artefacts read later | many | 4 files | many | task file + ADR when costly | task file |
| Churn risk (last 30 days) | very high release rate | breaking 2.0 | breaking 7.0 | none | none |
| Collaborators on other tools | yes (43 integrations) | yes (30+) | yes (skills) | yes (AGENTS.md + Agent Skills + git hooks/CI) | yes |
| Solo-developer effort | setup + learning | setup | setup + ceremony | ~1 task to write skills | none, but repeated prompting |
| Lock-in | `.specify/` | `openspec/` | `_bmad/` | none | none |

## Recommendation

**Option D**, with the concrete outputs in ADR-0010. Reasons: the repository already has the spec-driven core these frameworks add (tasks with acceptance criteria, ADRs, research reports, a lean AGENTS.md); what is missing is packaging the recurring procedures as skills and enforcing deterministic rules with hooks and CI. Every framework would add a second task/spec store and a fast-moving dependency for no gain in a one-developer, one-task-per-chat process.

**Subscription:** **Claude Pro at $20/month** (monthly first; switch to annual $17/month only after three months of fitting within its limits). Prices exclude tax: it leaves about $10 for infrastructure before tax, the VISION target, or about $6 if 20% VAT applies (**unverified**). Use model and effort per step (ADR-0010) to stay inside Pro's limits. Max ($100) or the top tier ($200) break the budget on their own. Copilot Pro ($10) is the fallback when Pro + tax + infrastructure exceeds $30/month, at the price of much smaller agent allowance.

## Open questions for the owner

1. **Which subscription is in use today?** If it is Max or higher, the $30 total is already exceeded; ADR-0010 recommends Pro. Options: (a) Pro $20 monthly (recommended), (b) Pro annual $17/month, (c) raise the budget in VISION, (d) Copilot Pro $10 with Claude as an occasional extra. Also: is VAT (likely 20%) charged on the subscription in Ukraine? If so, Pro costs about $24 and infrastructure gets about $6.
2. **Does Pro's usage limit fit the actual pace?** Nightly multi-agent orchestration like this one uses many parallel sessions; on Pro it may hit the 5-hour window. Recommendation: measure for two weeks with `/usage` (or the account page) and revisit.
3. **Living behaviour specs** (OpenSpec-style `docs/specs/<capability>.md` updated by every PR) — adopt when Phase C starts, or never? Recommendation: decide in Phase C; not needed while there is no product code.
4. **Second-opinion review by another vendor** (e.g. Copilot code review or Codex) on risky PRs — worth a paid add-on? Recommendation: no, until a real bug escapes the reviewer subagent.

**Owner's answers (2026-12-06):** ADR-0010 accepted with a trial of GitHub Spec Kit on the first Phase C feature, then keep or drop (task-108). 1 — Claude Pro, $20 monthly; the owner changed the budget: the AI subscription is budgeted separately and everything else gets $10/month (up to $15 with an owner decision), so VAT on the subscription no longer matters; 2 — measure for two weeks; 3 — decide in Phase C; 4 — no.

## Sources

All accessed 2026-12-06.

- [speckit]: GitHub Spec Kit repository: https://github.com/github/spec-kit
- [speckit-rel]: Spec Kit releases: https://github.com/github/spec-kit/releases
- [speckit-docs]: Spec Kit docs: https://github.github.io/spec-kit/
- [speckit-brown]: Spec Kit, existing projects: https://github.github.io/spec-kit/how-to/existing-projects.html
- [openspec]: OpenSpec repository: https://github.com/Fission-AI/OpenSpec
- [openspec-rel]: OpenSpec releases: https://github.com/Fission-AI/OpenSpec/releases
- [openspec-tools]: OpenSpec supported tools: https://openspec.dev/docs/supported-tools
- [bmad]: BMAD Method repository: https://github.com/bmad-code-org/BMAD-METHOD
- [bmad-rel]: BMAD releases: https://github.com/bmad-code-org/BMAD-METHOD/releases
- [bmad-docs]: BMAD docs: https://docs.bmad-method.org/
- [bmad-brown]: BMAD, existing codebases: https://docs.bmad-method.org/existing-codebases/start-in-an-existing-codebase/
- [cc-costs]: Claude Code, manage costs: https://code.claude.com/docs/en/costs
- [cc-skills]: Claude Code, skills: https://code.claude.com/docs/en/skills
- [skills-overview]: Agent Skills overview (Claude platform): https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview
- [cc-hooks]: Claude Code, hooks reference: https://code.claude.com/docs/en/hooks and guide: https://code.claude.com/docs/en/hooks-guide
- [cc-subagents]: Claude Code, subagents: https://code.claude.com/docs/en/sub-agents
- [cc-memory]: Claude Code, memory: https://code.claude.com/docs/en/memory
- [cc-best]: Claude Code, best practices: https://code.claude.com/docs/en/best-practices
- [cc-model]: Claude Code, model configuration: https://code.claude.com/docs/en/model-config
- [prompt-caching]: Prompt caching: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- [api-pricing]: Claude API pricing: https://platform.claude.com/docs/en/about-claude/pricing
- [claude-pricing]: Claude plans: https://claude.com/pricing
- [claude-cc-plans]: Using Claude Code with Pro or Max: https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan
- [openai-pricing]: ChatGPT / Codex pricing: https://chatgpt.com/pricing and https://learn.chatgpt.com/docs/pricing (redirect target of https://developers.openai.com/codex/pricing)
- [copilot-plans]: GitHub Copilot plans: https://github.com/features/copilot/plans
- [google-ai]: Google AI plans: https://gemini.google/subscriptions/
- [gemini-cli]: Gemini CLI README: https://github.com/google-gemini/gemini-cli
- [cursor]: Cursor pricing: https://cursor.com/pricing (redirected to another domain; not used)
- [agentsmd]: AGENTS.md: https://agents.md
- [codex-agents]: Codex AGENTS.md guide: https://learn.chatgpt.com/docs/agent-configuration/agents-md (redirect target of https://developers.openai.com/codex/guides/agents-md)
- [codex-skills]: Codex skills: https://learn.chatgpt.com/docs/build-skills (redirect target of https://developers.openai.com/codex/skills)
- [gemini-md]: Gemini CLI context files: https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/gemini-md.md
- [copilot-instr]: Copilot repository instructions: https://docs.github.com/en/copilot/customizing-copilot/adding-repository-custom-instructions-for-github-copilot
- [copilot-skills]: Copilot agent skills: https://docs.github.com/en/copilot/concepts/agents/about-agent-skills
- [agentskills]: Agent Skills: https://agentskills.io
- [agentskills-spec]: Agent Skills specification: https://agentskills.io/specification
