---
id: task-26
title: Add the contributing guide, pull request template and security policy
status: To Do
phase: A
labels: [docs, process, repo]
dependencies: []
created: 2026-12-06
---

## Goal

The pull request and contribution conventions exist only as prose in `docs/standards/engineering.md` and `AGENTS.md`, so every PR description is written from memory and a human collaborator has no entry point. Put them where GitHub and people look: a pull request template, a short contributing guide, and a security policy.

## Context

- `AGENTS.md` (conventions, working a task, commands), `README.md` → Setup.
- `docs/standards/engineering.md` → "Documentation stays current" (6: PR lists docs touched and sweep searches) and "Change management" (what changed, how tested, docs touched, monthly cost of new paid resources).
- `docs/adr/0002-repository-language.md` (English in the repository), `docs/adr/0003-git-workflow.md` (Proposed; branch naming), `docs/adr/0008-code-hosting-ci.md` (hooks, PRs only).
- task-5 decides whether tasks stay in `backlog/` or move to GitHub Issues; task-7 decides merge methods and changelog; task-11 adds automated doc-drift checks against the PR template. Write what is true today and mark those points as "set by task-N".
- `docs/standards/security-privacy.md` (what counts as a security issue for this site).

## Deliverables

- `.github/pull_request_template.md` with sections: Summary, Task (link to `backlog/...`), How it was tested, Docs touched and sweep searches (or "no docs affected" with reason), New paid resources and monthly cost (or "none"), Live-compatibility impact (protocol or deploy risk, or "none").
- `CONTRIBUTING.md` for humans, short and pointing to `AGENTS.md` instead of repeating it: setup (hooks), how to pick a task, branch and commit conventions, opening a PR with `gh pr create`, language rule, where decisions live. States that AI agents follow `AGENTS.md`.
- `SECURITY.md`: how to report a vulnerability in the repository or the live site privately (contact channel chosen by the owner), what is in scope, expected response. Notes that GitHub private vulnerability reporting is a public-repository feature (verify).
- Issue templates: decided, not necessarily added. If task-5 is not done, add `.github/ISSUE_TEMPLATE/config.yml` with `blank_issues_enabled` set per the decision and a link to `backlog/README.md`, or record "no issue templates until task-5" in Notes.
- `AGENTS.md` → Map and `README.md` point to the new files (one line each).

## Acceptance criteria

- [ ] Opening a pull request in the GitHub web UI (or `gh pr create` without `--body`) pre-fills the template: shown on this task's own PR or on a throwaway PR closed without merging (URL in Notes).
- [ ] Every PR requirement in `engineering.md` has a matching section in the template (mapping in Notes).
- [ ] `CONTRIBUTING.md` contains no rule that contradicts `AGENTS.md` and repeats none at length (reviewer can check side by side).
- [ ] `SECURITY.md` names a contact channel the owner approved; no personal data the owner did not approve is published in it.
- [ ] Docs sweep recorded in Notes.

## Notes

- **Owner action:** choose the security contact channel (agent's recommendation: a dedicated email alias or "open a private message to the owner"; never a personal phone number).
- Decided by agent (2026-12-06), owner to confirm: no CODEOWNERS (see task-23 Notes), no `CODE_OF_CONDUCT.md` while the project is private and friends-only; revisit if the repository becomes public.
- `gh pr create --body` ignores the template; agents that pass `--body` should follow the same sections. Mention this in `CONTRIBUTING.md` and hand enforcement to task-11.
