---
id: task-17
title: Create the private GitHub repository and push the history
status: Done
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

- [x] `git remote -v` shows the GitHub repository; `git ls-remote origin main` matches local `main`.
- [x] The repository is private and on the free plan ($0/month).
- [x] No secrets in the pushed history (secret scan of the history, e.g. `gitleaks detect` or GitHub secret scanning, recorded in Notes).
- [x] From now on, work merges into `main` through GitHub pull requests (ADR-0003), not local merges.

## Notes

- Only the owner can create the repository and authorize the GitHub CLI; an agent can run the push once `gh auth status` succeeds.
- Branch protection, rulesets and Actions are task-4's scope.

### Evidence (2026-12-05)

- **Tools.** `gh` was not installed; installed GitHub CLI 2.106.1 and gitleaks 8.30.1 with winget. The owner ran `gh auth login`; `gh auth status` → logged in to github.com as `AndriiZakopets`.
- **Secret scan.** `gitleaks git --log-opts="--all" -v --redact .` → `31 commits scanned … no leaks found`, run before the first push.
- **Branches.** All four topic branches were already merged into `main` and were deleted locally (`git branch -d`): `chore/task-14-teardown`, `feat/task-1-netcode`, `feat/task-2-stack`, `feat/task-13-room-runtime`. `git branch --no-merged main` was empty, so only `main` was pushed.
- **Repository.** After the owner confirmed: `gh repo create pet-game --private --source . --remote origin`, then `git push -u origin main`. `git remote -v` → `origin https://github.com/AndriiZakopets/pet-game.git`. `git ls-remote origin main` → `951e8354cc08488276b83f54932422476349d28d`, identical to `git rev-parse main` at push time.
- **Private, $0/month.** `gh repo view --json visibility,isPrivate` → `PRIVATE`, `true`. Private repositories are free on GitHub Free; no paid add-on was enabled.
- **Pull requests.** AGENTS.md (Conventions) and README.md now say work reaches `main` only through a GitHub pull request. This task's own change is the first one merged that way.
