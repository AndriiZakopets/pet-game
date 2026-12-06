---
id: task-26
title: Add the contributing guide and security policy
status: To Do
phase: A
labels: [docs, process, repo]
dependencies: [task-11]
created: 2026-12-06
---

## Goal

The contribution conventions exist only as prose in `docs/standards/engineering.md` and `AGENTS.md`, so a human collaborator has no entry point and nobody knows how to report a security problem. Put them where GitHub and people look: a short contributing guide that points people to `AGENTS.md` and to task-11's pull request template, and a security policy.

## Context

- `AGENTS.md` (conventions, working a task, commands), `README.md` → Setup.
- `docs/standards/engineering.md` → "Documentation stays current" (6: PR lists docs touched and sweep searches) and "Change management" (what changed, how tested, docs touched, monthly cost of new paid resources).
- `docs/adr/0002-repository-language.md` (English in the repository), `docs/adr/0003-git-workflow.md` (Accepted 2026-12-06; branch naming, squash merges), `docs/adr/0008-code-hosting-ci.md` (hooks, PRs only).
- Decided 2026-12-06: tasks move to GitHub Issues (ADR-0009, migration in task-107); squash-only merges and a release-please changelog (ADR-0003); task-11 owns `.github/pull_request_template.md` and the automated doc-drift checks against it. Write what is true today and mark those points as "set by task-N".
- `docs/standards/security-privacy.md` (what counts as a security issue for this site).

## Deliverables

- `CONTRIBUTING.md` for humans, short and pointing to `AGENTS.md` instead of repeating it: setup (hooks), how to pick a task, branch and commit conventions, opening a PR with `gh pr create`, language rule, where decisions live. States that AI agents follow `AGENTS.md`. `CONTRIBUTING.md` links to `.github/pull_request_template.md` (owned by task-11) and says agents that pass `--body` must use its headings.
- `SECURITY.md`: how to report a vulnerability in the repository or the live site privately (contact channel chosen by the owner), what is in scope, expected response. Notes that GitHub private vulnerability reporting is a public-repository feature (verify).
- Issue templates: decided, not necessarily added. If task-107 has not run yet, add `.github/ISSUE_TEMPLATE/config.yml` with `blank_issues_enabled` set per the decision and a link to `backlog/README.md`, or record "no issue templates until task-107" in Notes.
- `AGENTS.md` → Map and `README.md` point to the new files (one line each).

## Acceptance criteria

- [ ] `CONTRIBUTING.md` links to `.github/pull_request_template.md` and does not restate its headings.
- [ ] `CONTRIBUTING.md` contains no rule that contradicts `AGENTS.md` and repeats none at length (reviewer can check side by side).
- [ ] `SECURITY.md` names a contact channel the owner approved; no personal data the owner did not approve is published in it.
- [ ] Docs sweep recorded in Notes.

## Notes

- **Owner action:** choose the security contact channel (agent's recommendation: a dedicated email alias or "open a private message to the owner"; never a personal phone number).
- Decided by agent (2026-12-06), owner to confirm: no CODEOWNERS (see task-23 Notes), no `CODE_OF_CONDUCT.md` while the project is private and friends-only; revisit if the repository becomes public.
- `gh pr create --body` ignores the template; agents that pass `--body` must use its headings. Enforcement is by task-11's PR-body check (task-102 once PR #16 lands).

From ADR-0009 (Accepted 2026-12-06): issue forms and `.github/ISSUE_TEMPLATE/config.yml` are done by task-107; the contributing guide points to `backlog/README.md` for issue conventions. From ADR-0003 (Accepted 2026-12-06): squash-only merges, the PR title becomes the commit on `main`, release-please writes `CHANGELOG.md` (task-12).
