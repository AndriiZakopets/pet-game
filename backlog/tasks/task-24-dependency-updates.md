---
id: task-24
title: Choose dependency update and vulnerability scanning automation
status: To Do
phase: A
labels: [research, security, ci]
dependencies: []
created: 2026-12-06
---

## Goal

`security-privacy.md` says dependencies are "scanned and updated automatically", but no task decides how. Pick the update bot and the vulnerability scan before task-12 creates the first `package.json`, so the skeleton ships with them and their CI-minute cost is inside ADR-0008's allowance.

## Context

- `docs/standards/security-privacy.md` → "Secrets and supply chain" (4) and "Verification".
- `docs/adr/0006-stack.md` → Monorepo: pnpm 12 workspaces, one lockfile, catalogs, supply-chain defaults `minimumReleaseAge` and `allowBuilds`; Node 26, TypeScript 7, Turborepo 2.
- `docs/adr/0008-code-hosting-ci.md`: GitHub Free private repository, Actions allowance ≈ 2,000 Linux 2-core minutes a month, ≈ 1,450–1,700 already planned; no required checks, so auto-merge may not be available (verify).
- `docs/adr/0007-runtime-and-deploys.md`: container images (base image updates), OpenTofu providers in `infra/`.
- `docs/research/README.md` (how to write the report).

## Deliverables

- `docs/research/024-dependency-updates.md`
- A Proposed ADR (next free number in `docs/adr/` when the task starts; 0009–0013 and 0018–0019 are reserved, check open PRs for collisions).
- The chosen tool's config (e.g. `.github/dependabot.yml` or `renovate.json`) drafted in the report; it is committed in task-12 once `package.json`, the lockfile, Dockerfiles and `infra/` exist, unless it can be useful earlier (GitHub Actions updates once task-27 adds a workflow).

## Acceptance criteria

- [ ] Compares at least Dependabot (version and security updates), Renovate (GitHub App and self-hosted in Actions), and manual updates on a schedule, against: pnpm 12 catalogs and workspaces support, respect for `minimumReleaseAge`, grouping (one PR per week, not one per package), ecosystems covered (npm, GitHub Actions with SHA pins, Docker base images, OpenTofu providers), CI minutes per month, setup and maintenance effort, cost.
- [ ] Decides vulnerability scanning: GitHub Dependabot alerts, `pnpm audit`, OSV-Scanner, or the dependency review action, with what each costs on a private Free repository (primary sources, access dates).
- [ ] States how update PRs flow through ADR-0003's branches and whether they can merge without the owner (auto-merge availability on private Free, verified).
- [ ] Estimates the monthly CI minutes the update PRs add and compares the total with the Actions allowance (CI is not cut for budget, ADR-0011; if the allowance runs out, the owner makes the repository public or buys GitHub Pro).
- [ ] Lists the **owner actions** (enable Dependabot alerts or install the Renovate app; any setting in `docs/runbooks/github-settings.md` from task-23) with cost.
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

- Starting hypothesis: Renovate (better pnpm catalog and grouping support, `minimumReleaseAge` built in) for updates, Dependabot alerts for vulnerability notices, both free. Verify.
- The license check of dependencies is task-25, not this task.
- task-12 should list this task as a dependency (orchestrator to decide; this task file does not edit task-12).
- ADR-0012 (Accepted 2026-12-06): the owner merges every PR and merge gating stays the local git hooks; no merge bot. Update PRs therefore do not auto-merge; the criterion on merging without the owner is answered by that decision unless the owner reopens it.
