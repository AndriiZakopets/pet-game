---
id: task-9
title: Choose MCP servers and the automation security model
status: In Progress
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

- [x] Evaluates MCP servers for: code host (e.g. official GitHub MCP), Google Cloud (gcloud MCP, Cloud Run MCP, observability/logging, Google-managed remote MCP servers), IaC (e.g. Terraform MCP), browser testing (Playwright / Chrome DevTools MCP), docs lookup (e.g. Context7), backlog (if task-5 adopts a tool).
- [x] For each: official vs community, maintenance, auth method, permissions it needs.
- [x] Defines identities and permissions per environment: what agents can read/write in preview, staging, production.
- [x] Describes the fully automated path from task to production with zero manual steps, and which gates are automatic checks.
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

- From ADR-0008 (Accepted): the official GitHub MCP server (remote, GA since 2025-09-04) and the token scopes agents get; agents currently use `gh` with `repo, workflow, read:org, gist`. Any GitHub web-UI or API write bypasses the local hooks that guard `main`, so agent tokens should not be used to write to `main` through the API.
- From ADR-0007 (Accepted 2026-12-06): the Terraform/OpenTofu MCP server (provider docs) and a Cloud Run MCP server, used only within the `deploy-preview` / `deploy-release` identities; no keys.

### Work log (2026-12-06, research agent)

Evidence for the checked criteria:

- Servers evaluated (code host, Google Cloud local and managed remote, Cloud Run, Firebase, IaC, browser, docs lookup, backlog): `docs/research/009-mcp-automation.md` → Facts, Options, Comparison table.
- Official vs community, maintenance (latest version and date), auth and permissions per server: research 009 → Comparison table.
- Identities and per-environment read/write: research 009 → "Identities and permissions per environment"; ADR-0012 → Identities, "What agents may do per environment".
- Automated path with its gates, and the merge-gate options GitHub Free forces: research 009 → "The automated path from task to production", "Merge options"; ADR-0012 → "Path from task to production".
- Proposed ADR: `docs/adr/0012-mcp-automation.md`. Owner's verdict pending, so the last criterion stays open and the task stays In Progress.
- `.mcp.json` added at the repository root: `github` (remote, token from `${GITHUB_MCP_PAT}`, restricted toolsets, branch-writing tools excluded), `playwright`, `chrome-devtools` (versions pinned), `context7`, `opentofu`. No secrets. The Google remote servers are added in task-12 once the agent identity exists.

Nothing was installed or configured: no MCP server, service account, token, IAM binding or GitHub setting was created or changed. Owner actions are listed in ADR-0012 → Follow-ups.

Decided by agent (2026-12-06), owner to confirm:

- Environment variable name `GITHUB_MCP_PAT` and the server names in `.mcp.json` (`github`, `playwright`, `chrome-devtools`, `context7`, `opentofu`).
- OpenTofu's hosted MCP endpoint in `.mcp.json` rather than HashiCorp's Terraform MCP (no install, no auth, read-only; Terraform MCP with `--toolsets=registry` is the named fallback because the OpenTofu server has had no release since 2025-06).
- Both browser servers configured (Playwright for flows, Chrome DevTools for performance and network), headless and isolated, Chrome DevTools telemetry and CrUX lookups off.
- GitHub MCP toolsets `context,repos,issues,pull_requests,actions` and the excluded tool list.
- Context7 configured without an API key (free tier).
- Name `agent-reader` for the read-only service accounts, and `automerge.yml` / the `automerge` label for the later merge bot.

Owner questions (security, accounts or budget; in ADR-0012 → Owner's verdict): agent GitHub identity; Workflows permission on the agent PAT; merge gate (M1 now, M3 after task-12, or GitHub Pro); dedicated agent Google account; production read scope; Context7 vs alternatives; cloud sandbox access.

Docs sweep (`git grep`, skipping lockfiles):

- `task-9`: ROADMAP row updated to "In review — ADR-0012 Proposed"; other hits are completed tasks and accepted ADRs' follow-up lists (history, unchanged).
- `0012`: new rows in `docs/adr/README.md`, ROADMAP, AGENTS.md, README.md; the "ADRs 0009–0013 are reserved" lines stay true.
- `Cloud Run MCP`, `MCP server`, `token scopes`, `repo, workflow`: hits in ADR-0007/0008 follow-up lists and research 003/004 are history. ADR-0007's follow-up asked for Cloud Run MCP "within the deploy identities"; ADR-0012's Changes line records why agents use a read-only identity instead. No living document needed a change.
- `.mcp.json`: AGENTS.md → Commands and README → Setup now point to it.
- ADR follow-ups are not copied into task-5, -6, -8, -10, -11, -12 yet: that happens in the PR that accepts ADR-0012.

From ADR-0013 (Accepted 2026-12-06):
- The Cloud Monitoring / Logging MCP access stays read-only for agents. ADR-0012's follow-up for task-10 (MCP and log-read usage against free quotas) goes to task-12's dashboard when ADR-0012 is accepted.
