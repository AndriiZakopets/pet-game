# 007: Git workflow

- Task: task-7
- Date: 2026-12-06
- Outcome: [ADR-0003](../adr/0003-git-workflow.md) final draft, **Proposed**

## Question

ADR-0003 (Proposed, 2026-12-05) adapts the git project's own workflow: topic branches, a long-lived `next` integration branch on staging, `main` = production, topics that graduate one at a time. Task-7 asks whether that holds up for this product, and to settle the details:

- how the proposal compares with `gitworkflows(7)` and with trunk-based development, for a solo developer who works mostly through AI agents;
- how it behaves in six scenarios: normal feature, two features cooking at once, feature abandoned while cooking, hotfix during a cooking feature, revert of a released feature, protocol-breaking change;
- branch protection, required checks, merge methods, versioning and tags, and changelog generation on the chosen host (GitHub Free, private repository, ADR-0008).

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| One live version, continuous delivery | ADR-0003 context, VISION | No maintenance branches for old releases. `main` is close to what production runs. |
| A release never drops a game in progress; protocol N/N-1; expand/contract data; unfinished work behind flags | `live-compatibility.md` rules 2, 6, 7 | Every commit on `main` must be releasable. Breaking changes ship as several releases, not one branch. |
| GitHub Free, private: no protected branches, rulesets, required checks or environment reviewers | ADR-0008 (Accepted), research 004 | Every rule is enforced by local hooks, by CI, or by convention. Repository settings are the owner's. |
| `main` is guarded by `.githooks/` (no commits, local merges or pushes on `main`) | ADR-0008 | A new long-lived branch needs the same guard, or it is unguarded. |
| Production credentials only for `release.yml` on `refs/heads/main` | ADR-0007, ADR-0008 | Production can only be reached from `main`. Any other branch deploys at most to nonprod. |
| `release.yml` builds each affected image **once** from `main`, deploys **staging** from those digests, smoke and canary, then promotes the **same digests** to production | ADR-0007 (Accepted) "Build once, promote" | Staging already sits between `main` and production. A `next` branch on staging would need its own builds or would change ADR-0007. |
| Per-PR preview environments for every affected deployable, $0 idle | ADR-0007 "Per-PR previews" | A topic is testable on real infrastructure before it merges anywhere. |
| Actions allowance ≈ 2,000 Linux minutes a month, tight in an active month | ADR-0008 | A second integration build per change costs minutes. |
| Budget ≤ $30/month in total | VISION | Every option below costs $0. A GitHub App or PAT costs nothing but is a secret (owner action). |
| Solo developer, several AI agents working in parallel worktrees | AGENTS.md, task-7 goal | Agents rebase well but cannot ask the owner in the middle of a conflict. Fewer integration points means fewer stalled runs. |

## Facts

### `gitworkflows(7)` (git manual, last updated in Git 2.35.0) [gitworkflows]

- **Merge upwards:** "Always commit your fixes to the oldest supported branch that requires them", then merge the integration branches upwards.
- **Topic branches:** "Fork it off at the oldest integration branch that you will eventually want to merge it into." Merging an integration branch into a topic is discouraged: "Merge to downstream only at well-defined points."
- **Integration branches:** `maint` (next maintenance release), `master` (next release), `next` ("a testing branch for topics being tested for stability for master"), `seen` (not ready yet). Each is usually a direct descendant of the one above.
- **Graduation:** a feature "enters at an unstable branch (usually next or seen), and "graduates" to master for the next release once it is considered stable enough." Graduation cannot merge `next` into `master`, "since that would merge all changes on the unstable branch into the stable one".
- **Throw-away integration:** to test several topics together, "merge them into a throw-away branch. You must never base any work on such a branch!" (`seen` is git.git's official one.)
- **Rebuilding `next`:** after a release `next` "may optionally be rewound and rebuilt from the tip of master using the surviving topics" (`git switch -C next master`, then merge each surviving topic), with a public announcement.
- The manual itself says the full workflow "is rarely required for smaller projects".

The workflow exists because git ships **several supported releases** (`maint` for the old one, `master` for the next) to many downstream users, with many contributors whose topics cook for weeks. This project has one live version and one committer.

### Trunk-based development [tbd], [tbd-slfb], [tbd-release], [dora-tbd]

- Developers "collaborate on code in a single branch called 'trunk' and resist any pressure to create other long-lived development branches."
- **Short-lived feature branches** are part of it: a branch "should only last a couple of days", has one developer (two when pairing), and merges to trunk through a pull request.
- **Release branches** only "when necessary"; "CD teams do not do release branches." Fixes land on trunk first, then are cherry-picked.
- **DORA:** "Have three or fewer active branches", "Merge branches to trunk at least once a day", "Don't have code freezes and don't have integration phases." DORA links these practices to higher delivery performance.
- Unfinished work hides behind feature flags, which `live-compatibility.md` rule 7 already requires.

### GitHub (Free, private repository) [gh-merge], [gh-protected], [gh-rulesets], [gh-plans], [gh-trigger], [gh-notes]

- **Merge methods:** merge commit (`--no-ff`), squash (one commit), rebase (commits replayed with new SHAs). A repository enforces one method by enabling only that one.
- **Current settings** (read with `gh api repos/AndriiZakopets/pet-game`, 2026-12-06): all three methods allowed, `delete_branch_on_merge: true`, `allow_auto_merge: false`, merge-commit title `MERGE_MESSAGE`, squash title `COMMIT_OR_PR_TITLE`. Every PR so far (#1–#5) was merged with a merge commit.
- **Protected branches, rulesets, required status checks, "require linear history", merge queue:** not in GitHub Free's feature list for private repositories; the repository's API answers 403 (research 004). The protected-branches page lists the options available on paid plans or public repositories: require PR, required status checks (`successful`, `skipped` or `neutral` count as passing), require linear history (needs squash or rebase merging), block force pushes and deletion.
- **Workflows and the default token:** "events triggered by the `GITHUB_TOKEN` will not create a new workflow run", except `workflow_dispatch` and `repository_dispatch`. A CI job that merges a topic into `next` with the default token would **not** trigger the staging deploy on `next`; it needs a PAT or GitHub App token (a secret), or must deploy in the same job.
- **`pull_request` `labeled`** is an activity type, so a label can start a workflow (needed by the original `cook` label idea).
- **Auto-generated release notes:** merged PRs, contributors and a compare link, grouped by labels configured in `.github/release.yml`.

### Versioning and changelog tools (releases read with `gh api repos/<repo>/releases/latest`, 2026-12-06)

| Tool | Model | Monorepo | Latest release | Notes |
|---|---|---|---|---|
| **release-please** + action [rp], [rp-action] | Keeps a **Release PR** open; merging it updates `CHANGELOG.md` and version files, tags the commit and creates a GitHub Release | Manifest config (`release-please-config.json`, `.release-please-manifest.json`), per-package versions | v17.12.0 (2026-12-03); action v5.0.0 (2026-04-22) | Conventional Commits: `fix` → patch, `feat` → minor, `!`/`BREAKING CHANGE` → major. "Both squash-merge and merge commits work"; squash recommended. Releases and Release PRs made with the default token "will not trigger future GitHub actions workflows"; workflows on `release.created` do not run either. Outputs after each run include `release_created` (root component: `true` if a release was created) and `tag_name`, `version`, `sha`; the README's examples run the action `on: push: branches: [main]` and gate later steps with `if: ${{ steps.release.outputs.release_created }}`. |
| **semantic-release** [sr] | Releases on **every push** to a release branch; no PR | Not covered by the fetched page (**unverified**; widely reported as third-party only) | v26.0.1 (2026-11-16) | No human step between merge and version. |
| **Changesets** [cs] | Each PR adds a changeset file; a "version PR" collects them | Built for monorepos | `@changesets/changelog-github@2.0.1` (2026-12-03) | One more file per PR for agents to write; aimed at published packages. |
| **git-cliff** [cliff] | Changelog generator only, from Conventional Commits | Not covered on the fetched pages | v2.14.2 (2026-09-18) | No versioning or Release PR; pairs with hand-made tags. |
| **GitHub release notes** [gh-notes] | Generated per GitHub Release from merged PRs and labels | n/a | n/a | No `CHANGELOG.md`; needs labels on PRs. |
| **commitlint** [commitlint] | Lints commit messages against Conventional Commits | n/a | v21.3.0 (2026-11-28) | Can also lint PR titles in CI (common practice; **unverified** which action task-12 uses). |

Conventional Commits 1.0.0: `fix` → PATCH, `feat` → MINOR, `BREAKING CHANGE` → MAJOR [cc]. SemVer 2.0.0: "Major version zero (0.y.z) is for initial development. Anything MAY change at any time." [semver]

### `git rerere` [rerere]

Records conflicted merges and their hand resolutions, and replays them on the same conflict later. Enabled per clone with `rerere.enabled`. The cache (`.git/rr-cache`) is local: a fresh CI clone has none, so a CI job that merges topics into `next` cannot replay the owner's resolutions.

## Checking the proposal

### Against `gitworkflows(7)`

| `gitworkflows(7)` element | ADR-0003 (2026-12-05) | Fit for this project |
|---|---|---|
| Topics forked from the oldest branch they will merge into | Topics from `main` | Fits. Kept. |
| Merge upwards; never merge an unstable branch down | `next` never merged into `main` or a topic | Fits. Kept as a rule for any integration branch. |
| `maint` for maintenance releases | Dropped while one version is live | Fits: `main` + release tags cover it. |
| `seen` throw-away integration | Replaced by per-PR previews | Fits: ADR-0007 previews are better than `seen` (real infrastructure per topic). |
| `next` long-lived testing branch, rebuilt after releases | Kept, deployed to staging | **Does not fit ADR-0007.** Staging is already the pre-production stage of `release.yml` on `main`, with build-once promotion. A `next` on staging would need either a separate `next` environment (more nonprod cost and minutes) or staging built from `next` commits, whose digests are not the ones that reach production (breaks build-once). |
| Graduation by merging the topic itself | Topic → `main` with merge commit | Fits. Any merge method that turns one PR into one revertable unit works (see merge methods). |
| Conflicts resolved per integration branch, `rerere` | Twice (in `next` and `main`), `rerere` | Costly here: label-driven merges into `next` run in CI (ADR-0008 hooks), where `rerere` has no cache and nobody can resolve a conflict. |

The parts of git.git worth keeping are the **rules**, not the branches: topics from the stable branch, one topic = one revertable unit, never base work on an integration branch, integration branches are disposable.

### Against trunk-based development

The proposal already has most of trunk-based development: short topics, PRs to `main`, previews, feature flags, `main` always releasable. What `next` adds is a second integration point. DORA counts long-lived branches and integration phases against delivery performance; `next` is both. Trunk-based development's weak spot is testing **several unmerged topics together**, which the throw-away integration branch of `gitworkflows(7)` covers on demand.

### Trade-offs for a solo developer working through AI agents

- **Fewer integration points, fewer stalled agents.** Several agents already work in parallel worktrees, and their PRs collide on shared docs (ROADMAP, ADR index). Each collision is resolved once, by the agent, with `git rebase origin/main`. With `next`, each topic also merges into `next` in CI, where a conflict stops the pipeline until a human resolves it.
- **Fewer secrets and moving parts.** Label-driven merges into `next` that should redeploy staging need a PAT or GitHub App token, a `next` rebuild script, and hooks for `next`. Without `next`, none of these exist.
- **Clear rules for agents.** "Branch from `main`, open a PR, keep it small, rebase before merge" is one paragraph in AGENTS.md. The `next` lifecycle (cook label, re-merge after fixes, rebuild) is more state for an agent to get wrong.
- **What is lost:** a place where merged-but-unreleased topics cook together for days. Two substitutes: previews (one topic, real infrastructure), and staging between merge and production. Whether staging should hold changes for a human decision (Release PR) or pass them through automatically is the main owner choice below.
- **Cost:** $0 for every option. Option A spends extra Actions minutes on `next` builds; option C spends slightly fewer on production deploys than B (production deploys only when a release is cut).

## Options

### Option A — ADR-0003 as proposed: long-lived `next` on staging

Topics from `main`, PR to `main` stays open while cooking; a `cook` label merges the topic into `next` (CI), staging deploys `next`; graduation merges the topic into `main`, which releases to production; `next` rebuilt from `main` by script.

- **Fit:** closest to git.git; strongest isolation of unreleased work from production.
- **Needs:** `next` in the hooks (pre-commit, pre-merge-commit, pre-push with an exception for the automation); a PAT or GitHub App token so CI merges into `next` trigger the staging deploy (secret, owner action); a `next` rebuild script; an **amendment of ADR-0007** (staging fed from `next`, or a third environment), and production digests that were never on staging unless `next` and `main` are byte-identical.
- **Cost:** $0; more Actions minutes (one extra build per cook and per rebuild).
- **Risks:** conflicts resolved twice, in CI without `rerere`; `next` drifts; agents must track two PR states.

### Option B — Trunk-based, continuous: short-lived topics, every merge releases

Topics from `main`, PR with preview, squash-merge to `main`; `release.yml` on every merge: build once → staging → smoke → canary → production (ADR-0007 unchanged). Versions are build IDs only, or semantic-release tags on every merge.

- **Fit:** simplest; matches ADR-0007 and ADR-0008 exactly; DORA-style.
- **Needs:** nothing beyond ADR-0007/0008.
- **Cost:** $0; one staging + one production deploy per merge.
- **Risks:** no human decision point before production; every agent PR the owner merges goes live within the pipeline's time. Batching for players ("what's new") has no natural place.

### Option C — Trunk-based with a Release PR gate (recommended)

As B up to staging, but production is promoted when the owner merges the **Release PR** kept open by release-please. `main` = what cooks on staging; the latest release tag = what runs in production. Optional throw-away integration branches for testing two unmerged topics together.

- **Fit:** keeps git.git's split between "integrated and cooking" (`next` ≈ `main` on staging) and "released" (`master` ≈ the release tag), without a second branch. Production timing is a human decision on GitHub Free, where environment reviewers do not exist. Gives versions, tags, `CHANGELOG.md` and GitHub Releases with one maintained tool.
- **Needs:** release-please config; release-please runs inside `release.yml` on push to `main`. A normal merge: build + staging. A Release PR merge: release-please creates the tag and release, its `release_created` output is `true` [rp-action], and a promote job in the same run promotes the digests already on staging to production. A `release` event trigger cannot be used: releases made with the default token start no workflow [gh-trigger], [rp-action], and a release-triggered run would be on `refs/tags/vX.Y.Z`, while ADR-0007/0008 bind production credentials to `release.yml` on `refs/heads/main`. release-please's own files (`CHANGELOG.md`, `.release-please-manifest.json`, `release-please-config.json`, the root `package.json` version) must not mark anything affected (ADR-0008 treats root files as "everything affected"), so the release commit skips build and staging and promotion reads the staging release manifest as of the previous commit (task-12). This **exempts release-please's files from ADR-0008's root-file "everything affected" rule**. The promote check (on the Release PR's push run and on a retry) passes only when the staging manifest's commit is the tag commit or its parent and the staging jobs (deploy, smoke, canary) of the run that wrote it succeeded (else fail loudly, promote nothing), and `release.yml` needs one non-cancelling concurrency group on `main` so staging and promotion never overlap; GitHub keeps one pending run per group by default (`queue: single`) and cancels and replaces older pending runs [gh-concurrency], so a dropped staging run is caught up by the next run (affected computed against the commit in the staging manifest) (or `queue: max`, up to 100 pending runs, makes catch-up a fallback), and a failed promotion is retried by `workflow_dispatch` on `main` with the same check; if staging has moved past the tag, the old tag is not promoted and the next Release PR (patch) releases instead. This **changes ADR-0007** in timing only: build once and promote the same digests still hold; promotion happens on the Release PR merge instead of after every staging deploy. It **narrows ADR-0008's release gate**: a squash commit counts as a PR merge, and the Release PR's merge, whose PR CI does not run (default token), is gated on CI for the push to `main` (**unverified** detail for task-12).
- **Cost:** $0; production deploys only when a release is cut.
- **Risks:** unreleased work piles up on `main` if releases are rare; a hotfix ships whatever is on `main` (which rule 7 requires to be releasable anyway). If that ever blocks a hotfix, introduce `maint` (git.git) at that point.

### Option D — GitFlow

`develop`, `release/*`, `hotfix/*`, `main`. Built for versioned software with release trains. Rejected in ADR-0003 already; nothing in task-7 changes that.

### Option E — GitHub Flow without staging

Topics → `main` → production, previews only. Contradicts ADR-0007's staging stage. Listed for completeness.

## Scenarios end to end

Commands for the recommended option are in [docs/git-workflow.md](../git-workflow.md). "Release" below means the ADR-0007 pipeline (smoke, canary, promote, drain).

### 1. Normal feature

| Step | A (`next`) | B (continuous) | C (Release PR) |
|---|---|---|---|
| Start | `feat/x` from `main`, PR → preview | same | same |
| Integration test | label `cook` → CI merges into `next` → staging | — (preview only) | — (preview only) |
| Merge | owner merges PR into `main` | squash-merge | squash-merge |
| Staging | — (already done) | in `release.yml` | in `release.yml`; change sits on staging |
| Production | on merge | same run, after canary | when the owner merges the Release PR |

### 2. Two features cooking at once (`feat/x`, `feat/y`)

- **A:** both labelled `cook`; `next` contains both; staging tests them together; they graduate independently. Conflicts between them are resolved in `next` and again on `main`.
- **B/C:** each has its own preview. To test them **together before merging**, an agent builds a throw-away integration branch `try/x+y` from `main` and merges both topics into it; a draft PR labelled `do-not-merge` gives it a preview; it is deleted afterwards and nothing is based on it. Once either merges, the other rebases onto `main` and its preview shows both. In C, both may also simply merge and cook together on staging before the Release PR.

### 3. Feature abandoned while cooking

- **A:** close the PR; rebuild `next` from `main` without it (script); staging redeploys.
- **B:** if not merged, close the PR. If merged, it is already in production: revert PR (scenario 5) or flag off.
- **C:** if not merged, close the PR. If merged but not released: revert PR on `main` (`git revert <squash-sha>`), staging redeploys; the next release contains neither. If it was flag-guarded, switching the flag off is enough.

### 4. Hotfix while a feature is cooking

- **A:** `fix/y` from `main` → preview → merge into `main` → production; then merge `fix/y` into `next` too. The cooking feature is untouched.
- **B:** `fix/y` from `main` → preview → merge → released through staging/canary. Anything merged before it was already released.
- **C:** `fix/y` from `main` → preview → merge → staging → owner merges the Release PR at once (patch version). It also ships what was cooking on `main`. That is safe by rule 7 (`main` is always releasable; unfinished work is behind flags); if a cooking change is suspect, revert or flag it off in the same Release PR window. Emergency rollback of a bad release does not wait for a hotfix: runbook scenarios B–D roll back by digest.

### 5. Revert of a released feature

All options: a PR that reverts the topic's one commit (`git revert <sha>`; `git revert -m 1 <merge>` in A) → preview → merge → release (C: the Release PR gets a patch version). Before reverting, check `live-compatibility.md`: if the feature wrote a new data or snapshot shape, the revert must still read it (expand/contract rule 6); if it added a protocol version, the server keeps accepting it until clients move. When production is broken right now, roll back the deployable by digest first (runbook), then revert in git so `main` matches.

### 6. Protocol-breaking change

Never one topic. Following rule 2 (add new → ship → migrate clients → remove old), with ADR-0008's per-deployable order (servers first, then `web`):

1. `feat(protocol): add v2 messages` — server accepts v1 and v2. Released.
2. `feat(web): speak protocol v2` — client sends v2, falls back on `upgrade`. Released; old tabs keep working on v1 (N-1).
3. After the drain window and asset retention: `refactor(protocol)!: drop v1` — marked breaking in the commit (major bump in C, or minor while on 0.y.z). Released.

In A each step also cooks in `next`; in B each merge releases immediately (which is what the sequence needs); in C two steps merged before one Release PR would ship together and break the sequence. The ADR makes this a rule: each step of a protocol or data-shape change is released before the next step merges.

## Branch protection, checks, merge methods, versions, changelog (recommended option)

### Protection on GitHub Free (private)

| Rule | How it is enforced now | If GitHub Pro is bought or the repo goes public (ADR-0008 revisit) |
|---|---|---|
| No direct commits, local merges, pushes, force-pushes or deletion on `main` | `.githooks/` (exists, ADR-0008) | Ruleset on `main`: require PR, block force push, block deletion |
| No long-lived branches other than `main` | Convention (AGENTS.md); no hook change needed | — |
| PR checks pass before merge | Advisory on GitHub; the release gate (ADR-0008) refuses to deploy a commit whose CI failed | Required status checks |
| Linear history on `main` | Squash-only merge setting (owner action) | "Require linear history" |
| Throw-away integration branches never merge | `do-not-merge` label + a CI check that fails while it is set; agents never merge `try/*` | Same check, required |

No change to `.githooks/` is needed: the recommendation adds no long-lived branch.

### Required checks (names for task-12)

The `ci.yml` jobs of ADR-0008 (`affected`, `checks`, `mutation`, `e2e`, `preview`), plus `pr-title` (the PR title is a Conventional Commit, because it becomes the squash commit) and `do-not-merge`. Skipped jobs count as passing, as on GitHub.

### Merge methods

| Method | One PR = one revert unit | Changelog quality with agents | Fits release-please | History |
|---|---|---|---|---|
| **Squash only** (recommended) | yes, `git revert <sha>` | one line per PR, from the PR title | recommended by its README | linear `main`, topic history in the PR |
| Merge commit only | yes, `git revert -m 1` | every commit in the topic is parsed: agents' "address review" commits must be typed `chore` or squashed by hand | works; `BEGIN_COMMIT_OVERRIDE` does not | full topic history, as git.git |
| Rebase only | no (several commits per topic) | every commit parsed | works | linear, topic boundary lost |

### Versioning and tags

- **One product version**, SemVer, starting at `0.1.0`, owned by release-please at the repository root. While on `0.y.z`, breaking changes bump the minor (release-please `bump-minor-pre-major`; **unverified** option name until task-12 configures it). `1.0.0` at public launch (owner question).
- **Tags `vX.Y.Z`** created by release-please with the GitHub Release on the Release PR merge commit.
- **Build identity stays per deployable** (ADR-0007, research 003: `std-1a2b3c4-r57`); the release manifest records which builds a version promoted. A digest rollback (runbook D) is a new build, not a new version.
- Per-deployable versions are possible later with release-please's manifest config; not needed while one person reads the changelog.

### Changelog

`CHANGELOG.md` at the root, written by release-please from the squash commits on `main`, plus a GitHub Release per version. A player-facing "what's new" would be localized content and is out of scope here.

## Comparison table

| | A: `next` | B: continuous | C: Release PR | D: GitFlow | E: GitHub Flow |
|---|---|---|---|---|---|
| Monthly cost | $0 | $0 | $0 | $0 | $0 |
| Fits ADR-0007 as accepted | no (amend: staging from `next`) | yes | timing amendment only | no | no (no staging) |
| Long-lived branches | 2 | 1 | 1 | 3+ | 1 |
| Extra secrets | PAT/App token | none | none (optional App token for CI on Release PRs) | — | none |
| Human gate before production | graduation merge | none | Release PR merge | release branch | none |
| Unmerged topics tested together | `next` | throw-away branch | throw-away branch | `develop` | throw-away branch |
| Conflicts per topic | 2 (one in CI) | 1 | 1 | 2+ | 1 |
| Hotfix path | fast track + merge into `next` | normal PR | normal PR + immediate release | `hotfix/*` | normal PR |
| Agent rules | long | short | short | long | short |
| Versions/changelog | needs a tool | semantic-release or build IDs | release-please | release branches | needs a tool |

## Recommendation

**Option C:** trunk-based development with short-lived topic branches from `main`, squash merges, per-PR previews, and release-please's Release PR as the production gate. `main` deploys to staging on every merge; the owner promotes to production by merging the Release PR. No long-lived `next`; on-demand throw-away integration branches when two unmerged topics must be tested together. Revisit after the first month of real releases: if the Release PR only ever gets merged immediately, switch to B; if a hotfix is ever blocked by unreleased work on `main`, introduce `maint`.

## Open questions for the owner

1. **Keep `next` or drop it?** Options A (keep, amend ADR-0007, add a token and `next` hooks) or C/B (drop). Recommendation: drop (C).
2. **Production gate:** C (Release PR, human merge) or B (every merge goes to production after staging canary). Recommendation: C until launch; reconsider B once releases are routine.
3. **Merge methods** (repository setting, owner action): squash only, merge commit only, or both. Recommendation: squash only, squash commit title = PR title, message = PR body.
4. **Version start and 1.0.0:** start at `0.1.0` and go to `1.0.0` at public launch? Recommendation: yes.
5. **Token for CI on Release PRs:** release-please's PRs made with the default token get no CI run. Accept that (the release gate checks CI on the push to `main`) or create a GitHub App token (secret, owner action). Recommendation: accept, no new secret.

**Owner's answers (2026-12-06):** 1 — drop `next`; 2 — Release PR via release-please (C); 3 — squash only, title = PR title, message = PR body (the owner sets it in repository settings); 4 — yes, `0.1.0`, `1.0.0` at launch; 5 — accept, no new secret. ADR-0003 Accepted.

## Sources

Accessed 2026-12-06.

- [gitworkflows]: git manual, gitworkflows(7): https://git-scm.com/docs/gitworkflows
- [rerere]: git manual, git-rerere(1): https://git-scm.com/docs/git-rerere
- [tbd]: Trunk Based Development, introduction: https://trunkbaseddevelopment.com/
- [tbd-slfb]: Trunk Based Development, short-lived feature branches: https://trunkbaseddevelopment.com/short-lived-feature-branches/
- [tbd-release]: Trunk Based Development, branch for release: https://trunkbaseddevelopment.com/branch-for-release/
- [dora-tbd]: DORA capabilities, trunk-based development: https://dora.dev/capabilities/trunk-based-development/
- [cc]: Conventional Commits 1.0.0: https://www.conventionalcommits.org/en/v1.0.0/
- [semver]: Semantic Versioning 2.0.0: https://semver.org/
- [gh-merge]: GitHub, about merge methods: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github
- [gh-protected]: GitHub, about protected branches: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
- [gh-rulesets]: GitHub, about rulesets: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets
- [gh-queue]: GitHub, managing a merge queue: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue
- [gh-plans]: GitHub's plans: https://docs.github.com/en/get-started/learning-about-github/githubs-plans
- [gh-trigger]: GitHub Actions, triggering a workflow (`GITHUB_TOKEN` rule): https://docs.github.com/en/actions/using-workflows/triggering-a-workflow
- [gh-events]: GitHub Actions, events that trigger workflows: https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows
- [gh-concurrency]: GitHub Actions, control the concurrency of workflows and jobs: https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency
- [gh-notes]: GitHub, automatically generated release notes: https://docs.github.com/en/repositories/releasing-projects-on-github/automatically-generated-release-notes
- [rp]: release-please: https://github.com/googleapis/release-please
- [rp-action]: release-please-action: https://github.com/googleapis/release-please-action
- [sr]: semantic-release: https://github.com/semantic-release/semantic-release
- [cs]: Changesets: https://github.com/changesets/changesets
- [cliff]: git-cliff: https://git-cliff.org/ , https://github.com/orhun/git-cliff
- [commitlint]: commitlint: https://github.com/conventional-changelog/commitlint
- Repository facts (merge settings, merge history, latest tool releases): `gh api` and `git log --first-parent main`, recorded in the task-7 Notes.
