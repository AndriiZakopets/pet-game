---
id: task-4
title: Choose code hosting and CI/CD
status: Done
phase: A
labels: [research, infra]
dependencies: []
created: 2026-12-05
---

## Goal

Pick where the code lives and what runs CI/CD, preferring a private repository at no cost.

## Context

- `docs/VISION.md` (budget, solo + occasional collaborators, private preferred)
- `docs/adr/0003-git-workflow.md` (needs label-driven automation, protected branches, preview envs)

## Deliverables

- `docs/research/004-code-hosting-ci.md`
- `docs/adr/0008-code-hosting-ci.md` (Accepted)

## Acceptance criteria

- [x] Compares GitHub (+ Actions), GitLab, Bitbucket, Codeberg/Forgejo (+ Woodpecker), and Google Cloud Build as CI with an external host — free CI minutes for private repos, storage, branch protection on free tier, MCP server quality, AI-agent integrations. → research 004, "Code hosts, for the record" and "Comparison table" (short, since GitHub was decided by the owner).
- [x] Estimates monthly CI minutes for the planned pipeline (lint, typecheck, tests, e2e, build, deploy previews) and checks it fits the free tier. → research 004, Recommendation 2: ≈ 2,160 min in an active month without mitigation (just over ≈ 2,000), ≈ 1,700 with `cancel-in-progress` and 1-core runners, ≈ 1,450 if e2e also runs once per PR (the Cloud Build option was dropped by the owner).
- [x] Describes keyless auth from CI to Google Cloud (workload identity federation) for the chosen option. → research 004, Recommendation 3; ADR-0008 "Keyless access to Google Cloud".
- [x] Confirms branch protection and required checks are available on the free plan for a private repo. → Answer: **they are not.** Docs (research 004 sources [gated-protected], [gated-rules]) and the 403 responses from this repository's API (Evidence below). Free substitute: local hooks (implemented and tested below) plus a CI-side release gate.
- [x] States which GitHub features the planned workflow needs that are paid for private repos, and the cheapest way to get them. → research 004, Recommendation 4: GitHub Pro ≈ $4/month (price unverified as current) or a public repository; free substitutes chosen.
- [x] Proposed ADR drafted; owner's verdict recorded. → ADR-0008 → "Owner's verdict": accepted 2026-12-05, without the Cloud Build fallback.
- [x] (Owner, 2026-12-05) Local hooks block commits, local merges and pushes on `main`, allow fast-forward pulls and topic branches; setup documented. → `.githooks/`, README "Setup", AGENTS.md → Commands; test evidence below.

## Notes

**Owner preference (2026-12-05): GitHub, free plan.** A paid plan (e.g. Pro) only if no free option works — look for free workarounds first (public repo, enforcement in CI, local hooks). Research focuses on the GitHub setup and its free-plan limits; alternatives only need a short comparison for the record.

**Owner idea (2026-12-05): deploy only what changed.** If a change touches only one game, for example a fix in the platformer's server code, the pipeline should deploy only the affected service on Google Cloud and leave every other service untouched. Untouched services then also skip a needless drain and room migration. To work out here and in task-3:

- Which code each deployable contains, and how CI computes "affected" (Turborepo `--affected` over the package graph, ADR-0006), including shared packages that touch everything.
- Tension with ADR-0017 (Accepted): one `apps/room-server` image runs in both host pools and bundles every game. A platformer fix would then rebuild that image and redeploy both pools. Options: per-pool images (standard pool carries lobbies and event-driven games; realtime pool carries realtime games), per-game images, or one image deployed only to the affected pool.
- How "build once, promote the same artifact" (task-3 notes) works when only some services get a new build: per-service versions and per-service rollback.

Starting hypothesis: private GitHub repo + GitHub Actions (2000 free minutes/month for private repos), official GitHub MCP server. Google Cloud Source Repositories is closed to new customers. → Confirmed in research 004: the allowance is now stated as $12 of compute ≈ 2,000 Linux 2-core minutes; the GitHub MCP server is GA.

To verify: on GitHub Free, branch protection / rulesets and environment protection rules (required reviewers, wait timers) are, as far as known, available for **public** repos only; private repos need GitHub Pro (≈$4/month). Options: Pro, public repo, or enforcing the rules in CI instead. → Confirmed (403 from this repository's API, see Evidence); environment required reviewers need Enterprise even. The owner chose local hooks now, a CI-side release gate later (ADR-0008).

**Owner decisions (2026-12-05), recorded in ADR-0008:**

1. Code host: GitHub, decided. The repository already exists (task-17): private `AndriiZakopets/pet-game` on GitHub Free. The comparison with other hosts is kept short, for the record.
2. Branch protection: stay on the free private plan and enforce locally with versioned git hooks for now. "Protection" means no direct commits or pushes to `main`, no local merges into `main`, no force-push or deletion of `main`. Work reaches `main` only through a GitHub pull request.
3. No GitHub repository settings change and no Actions workflow is added until the owner accepts ADR-0008.

### Evidence: GitHub Free blocks protection on this private repository (2026-12-05)

Read-only API calls, no settings changed:

```
$ gh api repos/AndriiZakopets/pet-game/branches/main/protection
{"message":"Upgrade to GitHub Pro or make this repository public to enable this feature.", ... "status":"403"}
$ gh api repos/AndriiZakopets/pet-game/rulesets
{"message":"Upgrade to GitHub Pro or make this repository public to enable this feature.", ... "status":"403"}
$ gh api repos/AndriiZakopets/pet-game --jq '{id,visibility,owner_id: .owner.id}'
{"id":1485001503,"owner_id":37348551,"visibility":"private"}
```

### Evidence: local hooks (2026-12-05)

Hooks: `.githooks/pre-commit`, `.githooks/pre-merge-commit`, `.githooks/pre-push` (POSIX `sh`, mode 100755 in the index, `sh -n` clean). Git 2.40.0.windows.1, Git Bash.

Test bed in a scratch directory: a bare `origin.git` cloned from this repository with `main` set to this branch (so `main` carries the hooks); `work` = a clone with `git config core.hooksPath .githooks`; `github` = a clone without hooks that plays the role of GitHub merging pull requests.

| # | Case | Command | Result |
|---|---|---|---|
| 1 | Commit on `main` | `git commit -m "test: commit on main"` | exit 1, `BLOCKED: commits on 'main' are not allowed.` |
| 2 | Topic branch commit and push | `git switch -c feat/demo`; `git commit -m "feat: demo"`; `git push -u origin HEAD` | exit 0, `* [new branch] HEAD -> feat/demo` |
| 3 | Local merge commit into `main` | `git merge --no-ff feat/demo -m "Merge feat/demo"` | exit 1, `BLOCKED: local merges into 'main' are not allowed.`; no commit created |
| 3b | Merge with `--no-commit`, then commit | `git merge --no-ff --no-commit feat/demo`; `git commit -m "Merge feat/demo"` | the commit exits 1, `BLOCKED: commits on 'main' …` (pre-commit) |
| 4 | Push `main` ahead of origin | `git push origin main` | exit 1, `BLOCKED: pushing to 'main' (including force-push and deletion) is not allowed.` |
| 4a | Push by refspec | `git push origin HEAD:refs/heads/main`; `git push origin feat/ff:main` (a fast-forward) | both exit 1, `BLOCKED: pushing to 'main' …` |
| 4b | Push all / mirror | `git push --all origin`; `git push --mirror origin` | both exit 1, `BLOCKED: pushing to 'main' …` |
| 4c | Force-push a rewritten `main` | `git push --force origin main`; `git push origin +main` | both exit 1, `BLOCKED: pushing to 'main' …` |
| 4d | Delete `main` | `git push origin --delete main`; `git push origin :main` | both exit 1, `BLOCKED: pushing to 'main' …` |
| 5 | PR merged on GitHub, then update `main` | merge commit pushed from the `github` clone; `git pull --ff-only` in `work` | exit 0, `Fast-forward`, `## main...origin/main` |
| 6 | Plain `git pull --no-rebase` on a clean `main` | | exit 0, `Fast-forward` (no merge commit, so the hook does not run) |
| 7 | Topic push while local `main` differs | `git push -u origin feat/ff` | exit 0, `* [new branch] feat/ff -> feat/ff` |

After cases 1–7, `origin.git` `main` was still the commit pushed from the `github` clone; nothing from `work` reached it.

Pushes that are no-ops (`Everything up-to-date`) or that the remote rejects as non-fast-forward never call `pre-push`; git stops them first, so they are harmless.

Known limits, reproduced on purpose:

- **A.** `git merge --ff-only feat/ff2` on `main` succeeds (a fast-forward creates no merge commit), but the following `git push origin main` exits 1 with `BLOCKED`. Recovery: `git reset --hard origin/main`.
- **B.** `git commit --no-verify` and `git push --no-verify origin main` both succeed: hooks are skippable.
- **C.** A clone without `core.hooksPath` commits on `main` without any message: hooks run only where the setup step was done.

Enabled in the owner's repository: `git config core.hooksPath .githooks` → `file:D:/repos/pet-game/.git/config .githooks` (shared by all worktrees). The main checkout picks the hooks up once this branch is merged and pulled, because `.githooks/` does not exist on `main` before that.

### Docs sweep (2026-12-05, after merging `main` with task-19)

Searches with `git grep -n -e <pattern> -- . ':!node_modules' ':!backlog/completed' ':!docs/research'`, excluding this task file and ADR-0008. Completed tasks and research reports are history and stay as they are.

| Pattern (value introduced or replaced) | Hits in living docs | Action |
|---|---|---|
| `0017 (Proposed)`, `ADR-0017, Proposed` | this task, line 42 | fixed to "ADR-0017 (Accepted)" |
| `protected branch`, `branch protection`, `are protected`, `required checks`, `required CI checks`, `required status` | `docs/adr/0003-git-workflow.md:46` (Proposed); `task-7` criterion | ADR-0003 rule now notes that GitHub Free cannot enforce it and points to ADR-0008; task-7 Notes carry the follow-ups |
| `2000`, `2,000`, `free minutes` | only prototype code (unrelated numbers); this task's starting hypothesis | hypothesis annotated with the confirmed value ($12 ≈ 2,000 Linux 2-core minutes) |
| `hooksPath`, `githooks`, `git hook`, `hook runner`, `lefthook`, `husky` | `.githooks/*`, AGENTS.md → Commands, README → Setup, task-7 Notes | consistent; nothing to fix |
| `0008` | hooks, AGENTS.md, README, ROADMAP, ADR index, task-3, task-7 | consistent ("Proposed") |
| `$4`, `GitHub Pro` | only netcode egress figures (unrelated) | none |
| `workload identity`, `keyless` | `docs/standards/security-privacy.md:22` (already requires it), task-3 | consistent |
| `--affected`, `turbo query` | ADR-0006 | consistent |
| `same image`, `one image` | ADR-0017 (Accepted), task-3 | not changed: the per-pool split is a proposal for task-3 (ADR-0008 `Changes` line says so); no `Amended by` marker on ADR-0017 because ADR-0008 changes nothing in it |
| `Stryker.*incremental`, `incremental file`, `Turborepo cache` | ADR-0006 follow-ups for task-4 | covered in ADR-0008 (Pipeline shape, `Changes` line) and task-12 Notes |
| `Cloud Source` | none | none |

ADR-0008 follow-ups copied into the Notes of task-3, task-7, task-8, task-9, task-10 and task-12. Task-11 is not named by ADR-0008.

### Owner's first review (2026-12-05)

- Delete head branches on merge: approved. `gh api -X PATCH repos/AndriiZakopets/pet-game -F delete_branch_on_merge=true` → `{"delete_branch_on_merge":true}`.
- `gh api repos/AndriiZakopets/pet-game/actions/permissions/workflow` → `{"can_approve_pull_request_reviews":false,"default_workflow_permissions":"read"}`: the default token is already read-only.
- The image split for "deploy only what changed" moved to task-3 (task-3 Notes); the owner wants that deploy model.
- Cloud Build explained as a possible remote builder called from Actions, not a second pipeline; not set up.

### Owner's second review and acceptance (2026-12-05)

- ADR-0008 accepted. Cloud Build dropped: GitHub Actions only. The owner's question about public-repository limits is answered in research 004 → "Owner's second review"; the repository stays private.

### Docs sweep on acceptance (2026-12-05)

`git grep -n -e <pattern> -- . ':!node_modules' ':!backlog/completed'`:

| Pattern | Hits in living docs | Action |
|---|---|---|
| `ADR-0008, Proposed`, `ADR-0008 (Proposed)`, `ADR-0008 Proposed`, `0008.*Proposed` | ADR index, ROADMAP, ADR-0003, Notes of task-3, 7, 8, 9, 10, 12 | all changed to Accepted |
| `Cloud Build` | ADR-0008 (Decision, Revisit), task-10 Notes | removed from the decision and task-10; kept only where history is recorded (research 004 options, owner's reviews, this task) |
| `apply after acceptance`, `applied after ADR-0008 is accepted` | task-7 Notes | reworded |
| `0017 (Proposed)` | none | — |

ADR-0008 follow-ups are in the Notes of task-3, task-7, task-8, task-9, task-10 and task-12 (copied in the previous sweep, statuses updated now).
