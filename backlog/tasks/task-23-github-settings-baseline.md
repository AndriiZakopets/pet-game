---
id: task-23
title: Record and harden the GitHub repository and account settings baseline
status: To Do
phase: A
labels: [security, repo, owner-action]
dependencies: []
created: 2026-12-06
---

## Goal

Repository settings live only in GitHub's web UI, so nobody can see when they drift and agents cannot check them. Write the current settings down, propose the free hardening that GitHub Free allows for a private repository, and let the owner apply it, before the first workflow (task-12) runs.

## Context

- `docs/adr/0008-code-hosting-ci.md` → "Repository settings" (delete head branches on merge: on; default `GITHUB_TOKEN` read-only: on; require SHA-pinned actions: when the first workflow lands; merge methods: task-7) and "Facts" (no rulesets, required checks or environment secrets on private Free).
- `docs/standards/security-privacy.md` → "Secrets and supply chain".
- task-7 owns merge methods and branch rules; task-9 owns agent token scopes and the GitHub MCP server; task-24 decides the dependency-update tool. This task does not decide those, it records where they are set.

## Deliverables

- `docs/runbooks/github-settings.md`: every relevant setting with its current value, the wanted value, who owns the decision (ADR or task), and the `gh api` command that reads it, so an agent can audit drift. At least:
  - General: visibility, merge methods (task-7), delete head branches, auto-merge availability.
  - Actions: allowed actions policy (recommendation: GitHub-owned plus an explicit allow list), require SHA pinning, default token permissions, "Allow GitHub Actions to create and approve pull requests" (recommendation: off), fork pull request workflows, artifact and log retention (lower retention saves storage quota).
  - Security: dependency graph, Dependabot alerts, Dependabot security updates (free on private repositories; verify), secret scanning / push protection availability (task-22 result).
  - Access: collaborators and their roles, deploy keys, installed GitHub Apps, webhooks (expected: none).
  - Owner account: two-factor authentication on, recovery codes stored, personal access tokens listed with scopes and expiry (values not written down, only names and scopes).
- A one-command audit (a documented `gh api` sequence, not a script yet) that prints the current values for comparison.

## Acceptance criteria

- [ ] Every setting in the runbook has a current value read on the day of the work (`gh api` output summarized in Notes, no secrets).
- [ ] Each "wanted" value that differs from the current one is listed in Notes as an **owner action** with its monthly cost ($0 expected for all) and the risk it closes.
- [ ] Facts about plan availability (Dependabot on private Free, auto-merge, CODEOWNERS enforcement, secret scanning) cite the primary GitHub docs URL and access date.
- [ ] Owner's verdict on each owner action recorded in Notes (applied, declined with reason, or deferred to a named task).
- [ ] `AGENTS.md` → Map and `docs/runbooks/` index (if any) point to the new runbook.
- [ ] Docs sweep recorded in Notes.

## Notes

- **Owner actions (the agent does not change GitHub settings):** applying any setting change, enabling two-factor authentication, reviewing tokens. The agent prepares the exact clicks or `gh api` calls; the owner runs them or approves them in chat.
- CODEOWNERS: code owners are enforced only with branch protection, which private repositories on Free do not have (verify). Starting recommendation: no CODEOWNERS file while the owner is the only reviewer; revisit with ADR-0008's "a collaborator joins" trigger.
- Decided by agent (2026-12-06), owner to confirm: a runbook, not an ADR. The decisions it records already live in ADR-0008 and the tasks named above.
- From ADR-0012 (Accepted 2026-12-06, task-9), owner action outside the repository: create the agent's fine-grained PAT (this repository only; Contents, Pull requests, Issues read/write; Actions, Metadata read; Workflows off), put it in `GITHUB_MCP_PAT` and run `gh auth login --with-token` with it, replacing the classic token agents use today. The owner merges every PR; merge gating stays the local git hooks (no merge bot or merge checks).

From ADR-0003 (Accepted 2026-12-06), owner action (agents must not change repository settings): Settings → General → Pull Requests: allow squash merging only (disable merge commits and rebase merging); squash commit title = PR title, message = PR body (`squash_merge_commit_title: PR_TITLE`, `squash_merge_commit_message: PR_BODY`); keep `delete_branch_on_merge: true` and auto-merge off. Record the setting in the baseline runbook.
