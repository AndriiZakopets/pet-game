---
id: task-6
title: Choose the AI development framework
status: To Do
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

- [ ] Compares spec-driven frameworks (GitHub Spec Kit, OpenSpec, BMAD Method) against a lightweight in-house setup (AGENTS.md + specs + ADRs + skills + hooks + subagents).
- [ ] Covers token economy techniques with evidence: progressive disclosure, skills vs always-loaded rules, hooks for deterministic checks, subagents for exploration, model choice per task type, prompt caching, keeping chats short.
- [ ] Defines the feature lifecycle: task → spec (acceptance criteria) → implementation → tests → review → PR, and which steps are skills.
- [ ] Recommends which AI subscription/tier fits the budget, with current prices from primary sources.
- [ ] Works for occasional collaborators using other AI tools (AGENTS.md is tool-neutral).
- [ ] Proposed ADR drafted; owner's verdict recorded.
