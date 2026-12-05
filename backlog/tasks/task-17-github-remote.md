---
id: task-17
title: Create the private GitHub repository and push the history
status: To Do
phase: A
labels: [chore, infra]
dependencies: []
created: 2026-12-05
---

## Goal

The repository exists only on the owner's local disk (`git remote -v` is empty as of 2026-12-05). One disk failure loses every decision, report and prototype. Put it on GitHub now, as a private repository on the free plan, without waiting for the CI/CD research in task-4.

## Context

- `docs/VISION.md` → Constraints (GitHub, private preferred, free plan first)
- `docs/adr/0003-git-workflow.md` (topic branches, PRs into `main`)
- `backlog/tasks/task-4-code-hosting-ci.md` (CI/CD and branch protection are decided there, not here)

## Deliverables

- A private GitHub repository under the owner's account, set as `origin`.
- `main` and any unmerged topic branches pushed; merged topic branches deleted locally instead of pushed.
- `README.md` and `AGENTS.md` mention where the repository lives, if useful to agents.

## Acceptance criteria

- [ ] `git remote -v` shows the GitHub repository; `git ls-remote origin main` matches local `main`.
- [ ] The repository is private and on the free plan ($0/month).
- [ ] No secrets in the pushed history (secret scan of the history, e.g. `gitleaks detect` or GitHub secret scanning, recorded in Notes).
- [ ] From now on, work merges into `main` through GitHub pull requests (ADR-0003), not local merges.

## Notes

- Only the owner can create the repository and authorize the GitHub CLI; an agent can run the push once `gh auth status` succeeds.
- Branch protection, rulesets and Actions are task-4's scope.
