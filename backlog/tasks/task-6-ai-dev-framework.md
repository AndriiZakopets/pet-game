---
id: task-6
title: Choose the AI development framework
status: In Progress
phase: A
labels: [research, process, ai]
dependencies: []
created: 2026-12-05
---

## Goal

Decide how AI agents plan, specify, implement, test and review work here so results are accurate and cheap in tokens.

## Context

- `AGENTS.md`, `docs/adr/0001-record-decisions-as-adrs.md`, `docs/adr/0002-repository-language.md`
- `backlog/README.md`, `docs/research/README.md`
- Budget in `docs/VISION.md` (AI subscription is part of the $30)

## Deliverables

- `docs/research/006-ai-dev-framework.md`
- `docs/adr/0010-ai-dev-framework.md` (Proposed)

## Acceptance criteria

- [x] Compares spec-driven frameworks (GitHub Spec Kit, OpenSpec, BMAD Method) against a lightweight in-house setup (AGENTS.md + specs + ADRs + skills + hooks + subagents).
- [x] Covers token economy techniques with evidence: progressive disclosure, skills vs always-loaded rules, hooks for deterministic checks, subagents for exploration, model choice per task type, prompt caching, keeping chats short.
- [x] Defines the feature lifecycle: task → spec (acceptance criteria) → implementation → tests → review → PR, and which steps are skills.
- [x] Recommends which AI subscription/tier fits the budget, with current prices from primary sources.
- [x] Works for occasional collaborators using other AI tools (AGENTS.md is tool-neutral).
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

Evidence (2026-12-06, PR for task-6):

- Frameworks compared: `docs/research/006-ai-dev-framework.md` → Options A–E and Comparison table (Spec Kit, OpenSpec, BMAD vs in-house vs status quo).
- Token economy with sources: research 006 → "Token economy: what the vendor documentation says" (progressive disclosure, always-loaded rules, hooks, subagents, model choice, prompt caching, short chats); applied in ADR-0010 sections 2 and 5.
- Feature lifecycle and which steps are skills: ADR-0010 section 3 (lanes S, F, R) and section 4 (skills, subagents, hooks, checks; Now vs Phase B).
- Subscription with current prices: research 006 → "AI subscriptions"; recommendation in ADR-0010 section 6 (Claude Pro $20/month), left to the owner.
- Collaborators on other tools: research 006 → "Cross-tool support"; ADR-0010 sections 2 and 7 (AGENTS.md canonical, Agent Skills spec fields only, tool-neutral twins in git hooks/CI).
- Proposed ADR drafted: `docs/adr/0010-ai-dev-framework.md`. Owner's verdict: pending (criterion left unchecked).

Decided by agent (2026-12-06), owner to confirm:

- Skills live in `.claude/skills/` (read by Claude Code and Copilot), not `.agents/skills/`; a Codex mirror only if a regular Codex collaborator appears.
- Instruction budgets: AGENTS.md ≤ 120 lines and ≤ 8 KB, nested AGENTS.md ≤ 40 lines (task-11 may tune).
- Skill names: `work-task`, `write-spec`, `research-report`, `docs-sweep`, `review-change`, `open-pr`, `accept-adr`, `tdd-core`; subagents `reviewer`, `source-fetcher`.
- Path-scoped `.claude/rules/` not used (Claude-only); nested AGENTS.md instead.
- Specs live in the task file's acceptance criteria (no separate spec store) until the Phase C living-specs question is decided.

Owner questions (also in research 006): which subscription is in use today and whether to move to Claude Pro; whether Pro's limits fit nightly parallel runs (measure two weeks); living behaviour specs in Phase C; paid second-opinion review.

Not done here on purpose: no skills, hooks, subagents or PR template were created (deliverables are the report and the ADR only); task-11 creates them per ADR-0010 section 4.

Docs sweep (2026-12-06):

- `git grep -n "task-6\|ADR-0010\|0010"` → ROADMAP A6 row updated to "In review — ADR-0010 Proposed"; ADR index row added; task-11 and task-12 reference task-6 only as a dependency (still valid); task-18 line "agent-setup topics stay in task-6" still valid.
- `git grep -n -i "skills\|subagent\|hook runner"` → only AGENTS.md and ADR-0008/task-12 mention the git hook runner, unaffected. AGENTS.md not changed: the ADR is Proposed; the skills map line is task-11's follow-up.
- `git grep -n "\$30\|subscription"` → VISION and AGENTS.md budget lines unchanged (the ADR recommends a plan within the existing budget).
- Task-11 Notes: pointer to ADR-0010 section 4 added so task-11 can start before acceptance.

From ADR-0013 (Accepted 2026-12-06):
- C = $30 − AI subscription = $10 with Claude Pro billed monthly (owner); G = C − GitHub spend. If 20 % VAT applies, recompute ADR-0013's budgets and caps (research 010 → open question 2).

From ADR-0012 (Accepted 2026-12-06, task-9): the AI review job was named as a requirement of the merge-bot checklist; the owner deferred the merge bot (not planned; the owner merges every PR), so no merge bot needs that job now.
