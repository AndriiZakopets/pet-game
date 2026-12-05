# ADR-0003: Git workflow — topic branches graduating through `next` to `main`

- **Status:** Proposed (to be finalized in task-7)
- **Date:** 2026-12-05

## Context

The owner likes the workflow of the git project itself (see `gitworkflows(7)`): topic branches, integration branches `seen` → `next` → `master`, a `maint` branch for fixes, and topics that *graduate* individually rather than whole branches being merged.

git is a tool with many supported releases. This is a product with **one live version**, continuous delivery, environments, and a strict rule that releases never break live sessions. The workflow must also suit a solo developer working mostly through AI agents, with occasional collaborators.

## Options considered

1. **git.git-style, adapted (proposed below).** Topic branches, a `next` integration branch on staging, `main` = production. Keeps topics independent and revertable; lets several features "cook" together on staging. Costs: conflicts resolved twice (in `next` and in `main`), `next` occasionally rebuilt.
2. **Trunk-based + preview environments + feature flags.** Simplest for a solo developer; everything merges to `main` quickly, staging = `main`. Less isolation between features in testing.
3. **GitFlow** (`develop`, `release/*`, `hotfix/*`). Built for versioned software with release trains; too heavy for one live version.
4. **GitHub Flow.** Like option 2 without a staging integration step.

## Decision (proposed)

### Branches

| Branch | Mirrors git.git | Role | Environment |
|---|---|---|---|
| `topic/*` (`feat/…`, `fix/…`, `chore/…`) | topic branches | One change. Based on `main`, never on `next`. | Ephemeral **preview** env per PR |
| `next` | `next` | Integration of topics that are cooking. Rebuilt from `main` when it drifts. | **staging** |
| `main` | `master` | Production truth. Only graduated topics. Always releasable. | **production** |
| `hotfix/*` | fixes on `maint` | Urgent fix, based on `main`. | preview → production fast track |

`seen` is replaced by per-PR preview environments. `maint` is not needed while only one version is live: `main` *is* what runs in production. It is introduced only if `main` ever gets ahead of production.

### Flow

1. Create `feat/x` from `main`. Open a PR targeting `main`; it stays open while the topic cooks. The PR gets a preview environment.
2. When the topic is ready for integration testing, **merge the topic into `next`** (an automated action triggered by a PR label, e.g. `cook`). Staging redeploys. Fixes go to the topic branch and are re-merged into `next`.
3. When the topic has proven itself on staging, **graduate it: merge the topic branch (not `next`) into `main`** with a merge commit. That merge triggers a production release (version tag, canary, automatic rollback on failed health checks).
4. Hotfix: `hotfix/y` from `main` → preview → merge into `main` (fast track, skips `next`) → then merge `hotfix/y` into `next` too.
5. After releases, when `next` carries abandoned or reverted topics, rebuild it: reset `next` to `main` and re-merge the topics still cooking (scripted).

### Rules

- `next` is never merged into `main` or into a topic. Topics flow upward only.
- Topics are small and focused; long work hides behind feature flags.
- Merge commits for topic → `next` and topic → `main`, so a whole topic can be reverted with one `git revert -m 1`. Inside a topic: clean Conventional Commits; rebase onto `main` before graduation is allowed.
- `git rerere` enabled to replay conflict resolutions between `next` and `main`.
- `main` and `next` are protected: changes only via PRs and the automation above; required CI checks. On GitHub Free a private repository has no branch protection, rulesets or required checks, so this is enforced by local git hooks and a CI-side release gate instead (ADR-0008, Accepted); task-7 finalizes the rule set.
- Release versions follow semver, derived from Conventional Commits.

## Consequences

- Each feature is tested in isolation (preview), in integration (staging/`next`), then released independently.
- Production releases are frequent and small; any topic can be reverted alone.
- Requires automation: label-driven merge into `next`, `next` rebuild script, release-on-merge pipeline.
- Revisit after the first month: if `next` adds friction without catching bugs, fall back to option 2 (trunk-based), keeping the topic and preview rules.
