---
id: task-9
title: Choose MCP servers and the automation security model
status: To Do
phase: A
labels: [research, ai, infra, security]
dependencies: [task-3, task-4]
created: 2026-12-05
---

## Goal

Give agents the MCP servers they need to build, deploy and debug without the owner's intervention, while production stays changeable only through the pipeline.

## Context

- `AGENTS.md` (production only through CI/CD), `docs/standards/security-privacy.md`
- ADRs from task-3, task-4

## Deliverables

- `docs/research/009-mcp-automation.md`
- `docs/adr/0012-mcp-automation.md` (Proposed)
- Project MCP configuration (e.g. `.mcp.json`) listing the chosen servers, no secrets.

## Acceptance criteria

- [ ] Evaluates MCP servers for: code host (e.g. official GitHub MCP), Google Cloud (gcloud MCP, Cloud Run MCP, observability/logging, Google-managed remote MCP servers), IaC (e.g. Terraform MCP), browser testing (Playwright / Chrome DevTools MCP), docs lookup (e.g. Context7), backlog (if task-5 adopts a tool).
- [ ] For each: official vs community, maintenance, auth method, permissions it needs.
- [ ] Defines identities and permissions per environment: what agents can read/write in preview, staging, production.
- [ ] Describes the fully automated path from task to production with zero manual steps, and which gates are automatic checks.
- [ ] Proposed ADR drafted; owner's verdict recorded.
