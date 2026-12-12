# ADR-0003: Git workflow — short-lived topic branches, squash merges, Release PR to production

- **Status:** Accepted (2026-12-06). Amended by [ADR-0020](0020-dependency-updates.md) (Accepted 2026-12-07): Dependabot's branches and PR bodies are exempt from the branch-name, PR-template and `Closes #N` rules. Amended by [ADR-0021](0021-agent-merges-after-review-loop.md) (Accepted 2026-12-07): agents merge topic PRs. Amended by [ADR-0027](0027-release-pipeline-as-built.md) (Accepted 2026-12-10): release detected by the tag at the commit.
- **Date:** 2026-12-05 (first draft); 2026-12-06 (final draft)
- **Research:** [docs/research/007-git-workflow.md](../research/007-git-workflow.md)
- **Changes:**
  - [ADR-0007](0007-runtime-and-deploys.md) → "Build once, promote": production promotion no longer follows every staging deploy. It runs only in the push-to-`main` run of `release.yml` that merges a Release PR (release-please's `release_created` output), and promotes the digests already on staging. Build once and same-digest promotion still hold. ADR-0007's status line says `Amended by ADR-0003: production promotion on release`.
  - [ADR-0008](0008-code-hosting-ci.md) → release gate: nothing is overruled; the gate is narrowed. "The merge commit of a pull request" includes a squash commit, and a Release PR commit, which has no PR CI run (default token), is gated on the `ci.yml` run of its push to `main`. Production credentials stay bound to `release.yml` on `refs/heads/main`. Deploy only what changed: release-please's own files (`CHANGELOG.md`, `.release-please-manifest.json`, `release-please-config.json`, the root `package.json` version) are exempt from the root-file "everything affected" rule. ADR-0008's status line says `Amended by ADR-0003: release gate for squash and Release PR commits; release-please files exempt from root-file rule`.

## Context

The owner likes the workflow of the git project (`gitworkflows(7)`): topic branches that graduate one at a time through integration branches (`seen` → `next` → `master`, `maint` for fixes). The first draft of this ADR (2026-12-05) adapted it with a long-lived `next` on staging. Task-7 checked that draft against `gitworkflows(7)`, trunk-based development and the decisions accepted since:

- **One live version**, continuous delivery, and releases that never drop a game (`live-compatibility.md`: protocol N/N-1, expand/contract, unfinished work behind flags, so `main` is always releasable).
- **ADR-0007 (Accepted):** per-PR preview environments for every affected deployable; `release.yml` on `main` builds each image once, deploys **staging** from those digests, runs smoke and canary, and promotes the same digests to production. Staging already sits between `main` and production.
- **ADR-0008 (Accepted):** GitHub Free, private repository: no protected branches, rulesets, required checks or environment reviewers. *(Public since 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): all of these are offered now; since 2026-12-12 ([#231](https://github.com/AndriiZakopets/pet-game/issues/231)) a ruleset guards `main`, with no required checks or environment reviewers; see Protection and required checks.)* `main` is guarded by `.githooks/`; a CI release gate deploys only PR-merged, green commits. Production credentials exist only for `release.yml` on `main`.
- **Solo developer, AI agents in parallel worktrees.** Agents resolve conflicts by rebasing onto `main`; a conflict inside a CI job stalls until the owner wakes up.

What the draft's `next` would cost here (research → "Checking the proposal"):

- it conflicts with ADR-0007: staging would be fed from `next`, whose commits are not the ones that reach production, or a third environment is needed;
- CI merges into `next` made with the default `GITHUB_TOKEN` trigger no workflow, so a PAT or GitHub App token (a secret) is needed to redeploy staging;
- every conflict is resolved twice, once in a CI job without `rerere`;
- `next` needs its own hooks and a rebuild script.

## Options considered

1. **A — `next` on staging (first draft).** Closest to git.git; strongest isolation of unreleased work. Needs an ADR-0007 amendment, a token secret, `next` hooks, a rebuild script; conflicts twice. $0, more Actions minutes.
2. **B — Trunk-based, continuous.** Short-lived topics, squash merge, every merge goes staging → canary → production automatically. Matches ADR-0007/0008 as accepted. No human decision before production. $0.
3. **C — Trunk-based with a Release PR gate** (recommended). As B, but production is promoted when the owner merges release-please's Release PR; `main` cooks on staging meanwhile. Keeps git.git's "integrated vs released" split without a second branch; gives versions, tags and a changelog. Timing amendment to ADR-0007. $0.
4. **D — GitFlow.** Built for release trains of versioned software. Too heavy for one live version.
5. **E — GitHub Flow without staging.** Contradicts ADR-0007's staging stage.

## Decision

Option C. The owner chose (2026-12-06, see Owner's verdict):

1. **Branches:** no long-lived `next`.
2. **Production gate:** Release PR (option C).
3. **Merge method** (repository setting): squash only.

### Branches

| Branch | Role | Lifetime | Environment |
|---|---|---|---|
| `main` | Integration and release truth. Always releasable. | permanent | **staging** on every merge; **production** at each release tag |
| topic: `<type>/<slug>` (`feat/`, `fix/`, `docs/`, `chore/`, `refactor/`, `test/`, `ci/`, `revert/`; the slug starts with the issue number, `<type>/<N>-<slug>` (ADR-0009)) | One change. Based on `main`. | hours to a few days | per-PR **preview** |
| Dependabot: `dependabot/<ecosystem>/...` | One dependency update (ADR-0020). Exempt from the `<type>/<N>-<slug>` name, the PR template and `Closes #N`/`Refs #N`; the title is still a Conventional Commit. *(Amended by ADR-0020, 2026-12-07.)* | until merged or closed | per-PR **preview** |
| throw-away integration: `try/<slug>` | Tests two or more unmerged topics together. Never merged, never a base for work. | until the test is done | preview via a draft PR labelled `do-not-merge` |
| `release-please--branches--main` | release-please's Release PR branch (bot-managed) | until the next release | none |

Mapping to git.git: per-PR previews and `try/*` play `seen`; `main` on staging plays `next`; the latest release tag plays `master`. `maint` is introduced only if a hotfix is ever blocked by unreleased work on `main`.

### Flow

1. **Start:** branch from up-to-date `main`; open a PR into `main` early (draft while unfinished). The PR gets a preview once it is ready, or as a draft labelled `preview` or `do-not-merge` (ADR-0011). *(Per ADR-0011 → Branching, 2026-12-06.)*
2. **Cook:** fixes go to the topic branch; the preview redeploys. To test with another unmerged topic, build `try/<slug>` from `main`, merge both topics into it, push, open a draft PR labelled `do-not-merge`; delete it afterwards.
3. **Graduate:** rebase onto `main` (`git rebase origin/main`), CI green, then the agent merges the PR with **squash** after the independent review loop of ADR-0021 (`docs/standards/ai-agents.md` → Review and merge), unless the PR waits for the owner. *(Amended by ADR-0021, 2026-12-07: agents merge topic PRs; the Release PR stays owner-merged.)* `release.yml` builds the affected deployables once and deploys staging (smoke, canary with bots).
4. **Release:** release-please keeps the Release PR up to date with the next version and changelog. The owner merges it when staging is good: a tag `vX.Y.Z` and a GitHub Release are created, and the same push-to-`main` run of `release.yml` promotes the staged digests to production when the tag `v<version>` points at the pushed commit, only if staging passed at the tag commit or its parent with no candidate pending (stages of `docs/runbooks/release-and-rollback.md`). release-please runs as its CLI at an exact version. *(Amended by ADR-0027, 2026-12-10: release detected by the tag at the commit, not `release_created`.)*
5. **Hotfix:** `fix/<slug>` from `main` → preview → squash merge → staging → owner merges the Release PR at once (patch). It ships what is cooking on `main` too, which rule 7 makes safe; a suspect cooking change is reverted or flagged off first. A broken production is rolled back by digest first (runbook), not by waiting for a fix.
6. **Abandon:** unmerged → close the PR. Merged, unreleased → revert PR (`git revert <sha>`) or flag off.
7. **Revert a released feature:** revert PR → staging → Release PR (patch). Check expand/contract and protocol N-1 before reverting code that wrote a new shape.

### Rules

- Topics flow upward only: nothing is merged from an integration branch (`try/*`, the Release PR branch) into a topic or into `main`, except the Release PR itself.
- Topics are small; work longer than a few days hides behind a feature flag (`live-compatibility.md` rule 7).
- **One PR = one squash commit on `main` = one revert unit.** The PR title is a Conventional Commit (it becomes the commit subject); the PR body becomes its message. Commits inside a topic should still follow Conventional Commits (AGENTS.md) but are not parsed for the changelog.
- **Multi-step changes** (protocol add → migrate → remove; data expand → contract): each step is released before the next step's PR merges, so two steps never ship in one release.
- Agents never merge PRs from `try/*`, never push to `main`, and rebase onto `origin/main` before merging (ADR-0021).
- `rerere` is recommended in every clone (`git config rerere.enabled true`); it helps repeated rebases. It is not relied on in CI.

### Protection and required checks (GitHub Free; public since 2026-12-11, ruleset on `main` since 2026-12-12)

| Rule | Enforced by |
|---|---|
| No commits, local merges, pushes, force-pushes or deletion on `main` | `.githooks/` (ADR-0008); unchanged, because no new long-lived branch is added |
| Only PR-merged, green commits deploy | `release.yml` release gate (ADR-0008, narrowed, see Changes). A squash commit counts as the commit a PR merge produced (`GET /repos/{owner}/{repo}/commits/{sha}/pulls`). The Release PR gets no PR CI run (default token), so the gate checks the `ci.yml` run on the push to `main` for it. |
| PR checks pass before merge | Advisory: the `ci.yml` jobs `affected`, `checks`, `mutation`, `e2e`, `preview`, plus the `pr` job of `pr.yml`: a Conventional Commit title, and no `do-not-merge` label (since [#101](https://github.com/AndriiZakopets/pet-game/issues/101), so it reruns on title and label edits; one job and no run on body-only edits since [#202](https://github.com/AndriiZakopets/pet-game/issues/202)). `preview` runs while the previews switch is on (off in [#202](https://github.com/AndriiZakopets/pet-game/issues/202), on again since [#216](https://github.com/AndriiZakopets/pet-game/issues/216)). Skipped jobs pass. |
| Linear history | Squash-only merge setting |

If ADR-0008's revisit trigger fires (GitHub Pro or a public repository), the same rules become a ruleset on `main`: require a pull request, required status checks above, require linear history, block force pushes and deletion. *(Amended 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): the repository is public, so the trigger has fired; creating the ruleset is a repository setting, left to the owner (`docs/runbooks/github-settings.md` → Public repository). Until then the table above holds.)* *(Amended 2026-12-12, [#231](https://github.com/AndriiZakopets/pet-game/issues/231): the owner created ruleset `main`, active on the default branch with no bypass: require a pull request (0 approvals, squash only), require linear history, block force pushes and deletion. Required status checks are left out: a check skipped by `if:` would block every merge, and the release gate and the merge checklist already require green CI. The hooks stay as the local guard.)*

### Merge method (repository settings, owner action)

- Allow **squash merging only**; disable merge commits and rebase merging.
- Squash commit title: PR title; message: PR body (`squash_merge_commit_title: PR_TITLE`, `squash_merge_commit_message: PR_BODY`).
- Keep `delete_branch_on_merge: true` (already on) and auto-merge off.

### Versions, tags, changelog

- **One product version**, SemVer, starting at `0.1.0`, managed by **release-please** at the repository root from the Conventional Commit subjects on `main`. While on `0.y.z`, a breaking change bumps the minor. `1.0.0` at public launch.
- **Tags** `vX.Y.Z` with a GitHub Release, created when the Release PR merges. Production runs the latest tag, except for deployables rolled back by digest until the next release.
- **Changelog:** `CHANGELOG.md` at the root, maintained by release-please, plus the GitHub Release notes.
- **Build identity stays per deployable** (ADR-0007: deployable + commit + run, e.g. `std-1a2b3c4-r57`); the production release manifest records which builds a version promoted. A digest rollback (runbook scenario D) is a new build, not a new version.

### Option A (not chosen; kept for reference)

- Add `next` to all three hooks, with the CI merge job as the only writer; label `cook` on a PR triggers a workflow that merges the topic into `next` with a GitHub App token (secret, owner action) and deploys a `next` environment; `scripts/rebuild-next` resets `next` to `main` and re-merges the PRs labelled `cook`.
- Amend ADR-0007 (staging from `next`, or a separate `next` lineage) and accept that production digests differ from what was tested on `next` unless rebuilt from `main`.
- Merge commits instead of squash (topic → `next` and topic → `main` must be the same commits), with every commit in a topic Conventional.

## Consequences

**Easier**

- One long-lived branch; agent rules fit in a paragraph; conflicts are resolved once, by the agent that owns the topic.
- Every topic is tested alone (preview), integrated (staging), then released by a human decision, with a version and a changelog entry.
- No new secrets, no hook changes, ADR-0007's build-once promotion keeps the same digests from staging to production.
- Any change is one commit to revert.

**Harder**

- Unmerged topics are tested together only through a throw-away branch, by hand.
- Unreleased work collects on `main` until the owner merges the Release PR; a hotfix ships it too.
- Topic commit history is visible only in the closed PR, not on `main`.
- Multi-step protocol and data changes need one release per step.

**Follow-ups** (copied into the named tasks when this ADR is accepted)

- **Owner:** set the merge-method settings above (GitHub repository settings).
- **task-12:** release-please config (root component, `0.1.0`, minor bump for breaking changes before 1.0), `release.yml` split by job inside the one push-to-`main` run (release-please runs there; when the push is a Release PR merge its `release_created` output is `true` and a promote job promotes the staged digests to production, still `release.yml` on `refs/heads/main`, so ADR-0008's production identity binding holds; a release event is not used, because releases made with the default token start no workflow and would run on `refs/tags/vX.Y.Z`); release-please's own files (`CHANGELOG.md`, `.release-please-manifest.json`, `release-please-config.json`, the root `package.json` version) do not mark anything affected, so the Release PR commit skips build and staging, and promotion uses the staging release manifest as of the previous commit; the promote check (on the Release PR's push run and on a `workflow_dispatch` retry alike) passes only when the staging release manifest's commit is the tag commit or the tag's parent and the `release.yml` staging jobs (deploy, smoke, canary) of the run that wrote that manifest succeeded; it then promotes exactly that manifest generation, and otherwise fails loudly and promotes nothing; `release.yml` uses one concurrency group on `main` with `cancel-in-progress: false`, so staging deploys and promotion run one at a time (a Release PR merged while staging runs waits for it, and a topic merged after it cannot rewrite `staging.json` mid-promotion); GitHub keeps only one pending run per group and cancels older pending ones, so a dropped staging run is caught up by the next run, whose affected set is computed against the commit in the staging manifest rather than the previous commit (task-12 may instead set `queue: max`, which keeps up to 100 pending runs and is allowed with `cancel-in-progress: false`, so catch-up becomes a fallback rather than the normal path); if promotion failed, nothing reached production: once staging is green at the tag commit or its parent, a `workflow_dispatch` of `release.yml` on `main` (still `release.yml` on `refs/heads/main`) runs the same check and promotes the tag; if staging has moved past the tag (another topic merged), the old tag is not promoted, and the release goes out with the next Release PR (patch); release gate handling of Release PR commits, `pr-title` and `do-not-merge` checks, `CHANGELOG.md`.
- **task-8:** staging holds `main`'s tip continuously and production the latest tag; previews for `try/*` draft PRs.
- **task-107** (replaces the task-5 line, per ADR-0009): task ↔ branch/PR link uses the branch slug `<type>/<N>-<slug>` with the issue number and `Closes #N` or `Refs #N` in the PR body.
- **task-11:** agent rules: rebase before merge, PR title as Conventional Commit, never merge `try/*`, one release per migration step.
- **ADR-0007:** status line `Amended by ADR-0003: production promotion on release` (if the Release PR gate is chosen).
- **ADR-0008:** status line `Amended by ADR-0003: release gate for squash and Release PR commits; release-please files exempt from root-file rule`.
- **docs/GLOSSARY.md** (on acceptance): add topic branch, Release PR and product version (`vX.Y.Z`, distinct from a deployable's `build`).

**Revisit**

- After the first month of real releases: if the Release PR is always merged right after each merge, move to option B.
- If a hotfix is ever blocked by unreleased work on `main`: introduce `maint` (release-tag-based hotfix branch).
- If a collaborator joins: add required status checks to ruleset `main` (applied without them on 2026-12-12, [#231](https://github.com/AndriiZakopets/pet-game/issues/231)).

## Owner's verdict

- **2026-12-06: accepted with the recommended options** (owner, in chat):
  1. **Branches:** no long-lived `next`; throw-away `try/*` branches for testing topics together.
  2. **Production gate:** Release PR via release-please (option C).
  3. **Merge method:** squash only; squash commit title = PR title, message = PR body. **Owner action** (agents must not do it): set it in GitHub → Settings → General → Pull Requests (disable merge commits and rebase merging).
  4. **Versions:** start at `0.1.0`, `1.0.0` at public launch (recommended option).
  5. **CI on Release PRs:** no PR CI run; the release gate checks the `ci.yml` run of the push to `main`; no GitHub App token (recommended option).
  6. The agent's light choices in task-7 (branch naming, `rerere` per clone, `try/*` rebuild instead of "rebuild `next`", check names `pr-title` and `do-not-merge`, `.githooks/` unchanged): confirmed.

## Revision log

- 2026-12-05, first draft: topic branches graduating through a long-lived `next` on staging to `main` = production; merge commits; `hotfix/*` fast track; `next` rebuilt by script; semver from Conventional Commits.
- 2026-12-06, final draft (task-7): `next` dropped in favour of previews, throw-away `try/*` branches and staging on `main`; Release PR (release-please) as the production gate; squash merges; versions, tags, changelog and protection on GitHub Free defined. Option A keeps the first draft available to the owner.
- 2026-12-06, accepted: decision written as the owner's choice; branch slug carries the issue number (ADR-0009, accepted the same day) instead of `task-N-` once task-107 migrates the backlog; the task-5 follow-up moved to task-107.
- 2026-12-10, amended in place ([#155](https://github.com/AndriiZakopets/pet-game/issues/155), ADR-0025's rule): Branches gets the Dependabot row (ADR-0020) and drops the `task-N-` slug (the backlog moved to issues); Flow step 1 says when a PR gets a preview (a pointer to ADR-0011); Flow step 3 and Rules say the agent merges topic PRs after the review loop (ADR-0021).
- 2026-12-10, amended by ADR-0027 (Accepted): Flow step 4 detects the release by its tag (#141).
- 2026-12-10, [#202](https://github.com/AndriiZakopets/pet-game/issues/202): the PR-checks row names `pr.yml`'s single `pr` job (it was `pr-title` and `do-not-merge`) and the previews switch.
- 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): the repository is public: previews on again (PR-checks row), and the ruleset under Protection and required checks (heading too) waits for the owner.
- 2026-12-12, [#231](https://github.com/AndriiZakopets/pet-game/issues/231): the owner created ruleset `main` (Context, Protection heading and note, Consequences).
