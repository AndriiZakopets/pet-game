---
id: task-4
title: Choose code hosting and CI/CD
status: To Do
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
- `docs/adr/0008-code-hosting-ci.md` (Proposed)

## Acceptance criteria

- [ ] Compares GitHub (+ Actions), GitLab, Bitbucket, Codeberg/Forgejo (+ Woodpecker), and Google Cloud Build as CI with an external host — free CI minutes for private repos, storage, branch protection on free tier, MCP server quality, AI-agent integrations.
- [ ] Estimates monthly CI minutes for the planned pipeline (lint, typecheck, tests, e2e, build, deploy previews) and checks it fits the free tier.
- [ ] Describes keyless auth from CI to Google Cloud (workload identity federation) for the chosen option.
- [ ] Confirms branch protection and required checks are available on the free plan for a private repo.
- [ ] States which GitHub features the planned workflow needs that are paid for private repos, and the cheapest way to get them.
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

**Owner preference (2026-12-05): GitHub, free plan.** A paid plan (e.g. Pro) only if no free option works — look for free workarounds first (public repo, enforcement in CI, local hooks). Research focuses on the GitHub setup and its free-plan limits; alternatives only need a short comparison for the record.

**Owner idea (2026-12-05): deploy only what changed.** If a change touches only one game, for example a fix in the platformer's server code, the pipeline should deploy only the affected service on Google Cloud and leave every other service untouched. Untouched services then also skip a needless drain and room migration. To work out here and in task-3:

- Which code each deployable contains, and how CI computes "affected" (Turborepo `--affected` over the package graph, ADR-0006), including shared packages that touch everything.
- Tension with ADR-0017 (Proposed): one `apps/room-server` image runs in both host pools and bundles every game. A platformer fix would then rebuild that image and redeploy both pools. Options: per-pool images (standard pool carries lobbies and event-driven games; realtime pool carries realtime games), per-game images, or one image deployed only to the affected pool.
- How "build once, promote the same artifact" (task-3 notes) works when only some services get a new build: per-service versions and per-service rollback.

Starting hypothesis: private GitHub repo + GitHub Actions (2000 free minutes/month for private repos), official GitHub MCP server. Google Cloud Source Repositories is closed to new customers.

To verify: on GitHub Free, branch protection / rulesets and environment protection rules (required reviewers, wait timers) are, as far as known, available for **public** repos only; private repos need GitHub Pro (≈$4/month). Options: Pro, public repo, or enforcing the rules in CI instead.
