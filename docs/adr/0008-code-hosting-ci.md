# ADR-0008: Code hosting and CI/CD — GitHub Free, GitHub Actions, local guard for `main`

- **Status:** Accepted (2026-12-05). Amended by [ADR-0011](0011-environments-testing.md) (Accepted 2026-12-06): CI scope is never cut to save Actions minutes. The 80 % Revisit-if mark stays as an early look (ADR-0013: a monthly look, GitHub's 90/100 % email); only its precondition "after the mitigations (including e2e once per PR)" is dropped. When the allowance runs out, the owner makes the repository public or buys GitHub Pro. Also from ADR-0011: e2e per PR is Chromium only on ready PRs (Firefox and WebKit on staging), and previews run for ready PRs or drafts labelled `preview` or `do-not-merge`. Amended by [ADR-0003](0003-git-workflow.md) (Accepted 2026-12-06): release gate for squash and Release PR commits; release-please files exempt from root-file rule. Amended by [ADR-0007](0007-runtime-and-deploys.md) (Accepted 2026-12-06): every deploy step uses service-account impersonation (Cloud Run does not support direct federation). Amended by [ADR-0027](0027-release-pipeline-as-built.md) (Accepted 2026-12-10): full checkouts where commits are diffed; the preview runs a smaller e2e spec. Amended by the owner (2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216)): the repository is public, so standard hosted runners cost no Actions minutes and per-PR previews are on again; jobs with deploy credentials skip fork PRs.
- **Date:** 2026-12-05
- **Research:** [docs/research/004-code-hosting-ci.md](../research/004-code-hosting-ci.md)
- **Changes:** none. The per-pool image split under "Deploy only what changed" is a proposal for task-3; if task-3 adopts it, its ADR-0007 amends [ADR-0017](0017-platform-room-runtime.md) ("same image" in both pools). Takes over the task-4 follow-ups of [ADR-0006](0006-stack.md): Turborepo cache in CI and persisting Stryker's incremental file (see Pipeline shape).

## Context

The repository is already on GitHub: private `github.com/AndriiZakopets/pet-game` on GitHub Free (task-17). The owner decided on 2026-12-05:

1. **GitHub is the code host.** Other hosts are compared only for the record.
2. **Stay on the free private plan; guard `main` locally with git hooks for now.** "Protection" means no direct commits or pushes to `main`, no local merges into `main`, no force-push or deletion of `main`. Work reaches `main` only through a GitHub pull request.
3. **No repository settings change and no Actions workflow** until this ADR is accepted.

The forces:

- **Budget:** ≤ $30/month in total, AI subscription included (VISION).
- **Production changes ship only through the pipeline** (AGENTS.md). Secrets stay out of the repository.
- **Google Cloud only** (ADR-0016). pnpm + Turborepo with `--affected` (ADR-0006).
- **ADR-0017** runs one room-server image in two host pools.
- **Owner's idea:** deploy only the services a change affects, so untouched services skip a drain and room migration.

Facts that shape it (research → "Facts"):

- On a private repository, GitHub Free has **no protected branches, no rulesets, no required checks**. This repository's API returns 403 "Upgrade to GitHub Pro or make this repository public".
- Free has **no environment secrets or deployment branch rules** on private repositories. Required reviewers on environments need Enterprise.
- **Actions allowance:** $12/month of compute, about 2,000 Linux 2-core minutes or about 6,000 Linux 1-core minutes. Each job is rounded up to a whole minute. Without a payment method, usage stops at the allowance instead of billing.
- **Workload identity federation** from Actions to Google Cloud is free. It requires an attribute condition on our repository.

## Options considered

1. **GitHub Free + Actions, local hooks now, CI-side release gate later** (chosen). $0.
   - Protection is client-side until workflows exist.
2. **GitHub Pro.** About $4/month (price unverified as current).
   - Real rulesets and required checks.
   - Not needed while the owner is the only committer.
3. **Public repository.** $0, with every protection and free Actions minutes.
   - The owner prefers private.
4. **Another host** (GitLab Free: 400 CI minutes; Bitbucket Free: 50; Codeberg: no private projects) **or Cloud Build as the only CI.**
   - Less CI or weaker agent tooling.
   - Moving off an existing repository for no gain.

## Decision

### Hosting and CI

- **Code on GitHub**, public repository, GitHub Free, $0/month. *(Amended by the owner, 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): private until then. Standard GitHub-hosted runners are free for a public repository, so the allowance and the minute estimates below no longer limit anything; they stay as the record. Rulesets, required checks and secret scanning become available on Free; turning them on is the owner's call, `docs/runbooks/github-settings.md`. Every job that gets an OIDC token or a secret on a `pull_request` event skips fork PRs, checked by `scripts/checks/fork-guard.ts`.)*
- **CI/CD on GitHub Actions**, Linux runners.
- **GitHub Actions is the only CI/CD and the only build service.** Cloud Build is not used (owner, 2026-12-05).
- **Keep the account without a payment method**, or with a $0 budget that stops usage, so CI can never create a bill.

### Guarding `main` (now)

- **Versioned hooks in `.githooks/`**, enabled once per clone with `git config core.hooksPath .githooks` (README, AGENTS.md → Commands).
  - `pre-commit` blocks commits on `main`.
  - `pre-merge-commit` blocks local merge commits on `main`.
  - `pre-push` blocks any push to `refs/heads/main`: normal, force, refspec, `--all`, `--mirror` and deletion.
- **Allowed:** fast-forward `git pull` of `main`, topic branches, and merging pull requests on GitHub.
- **Nobody uses `--no-verify`** to get around them.
- **Phase B (task-12)** may move the hooks into the chosen hook runner, with the same rules. (Not done: [#101](https://github.com/AndriiZakopets/pet-game/issues/101) kept the plain `sh` hooks in `.githooks/` and added `commit-msg` and the `pre-commit` format and lint step there, orchestrator for the owner, 2026-12-10.)

### Guarding `main` (when workflows arrive, task-12)

- **Release gate:** the release workflow deploys a commit on `main` only if it is the commit a pull request merge produced (a squash commit counts) and that PR's CI run passed. A Release PR commit has no PR CI run (default token), so it is gated on the `ci.yml` run of its push to `main`. Production credentials stay bound to `release.yml` on `refs/heads/main`. *(Amended by ADR-0003, 2026-12-06: squash and Release PR commits.)*
- **Alarm:** a commit on `main` that is not a PR merge fails the run loudly and opens an issue.

### Pipeline shape (written in task-12)

- **`ci.yml`** on pull requests and on pushes to `main`. It always runs; jobs are skipped with `if:`.
  1. `affected`: `turbo query affected` over a full-history checkout with file contents (`fetch-depth: 0`, no `filter: blob:none`), diffed with `--no-renames`. *(Amended by ADR-0027, 2026-12-10: full checkouts.)*
  2. `checks`: lint, typecheck, unit and property tests, `formatjs verify` in one job.
  3. `mutation` (StrykerJS incremental), only when core is affected. Stryker's incremental file is persisted in the Actions cache between runs (ADR-0006 follow-up).
  4. `e2e` in Chromium only, on every push of a ready PR when `web`, a game client or a room server is affected: the full suite on the in-runner stack, and a smaller spec against the PR's preview. Firefox and WebKit run on staging before production. *(Amended by ADR-0011, 2026-12-06: e2e scope per PR and when previews run.)* *(Amended by ADR-0027, 2026-12-10: the preview's e2e scope.)* *(Amended by the owner, 2026-12-10, [#202](https://github.com/AndriiZakopets/pet-game/issues/202): previews were switched off, so the preview spec did not run; on again since 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216).)*
  5. `preview` for affected deployables, on a ready PR or a draft labelled `preview` or `do-not-merge`. *(Amended by ADR-0011, 2026-12-06: e2e scope per PR and when previews run.)*
  - `cancel-in-progress` on each ref.
  - Turborepo cache (`.turbo`) in the Actions cache, inside its 10 GB limit (ADR-0006 follow-up). Vercel Remote Cache is not used: it would add a vendor outside Google Cloud.
  - Light jobs on a 1-core runner.
- **`release.yml`** on `main`.
  - Build each affected deployable's image **once**, tagged by commit SHA.
  - Staging, then smoke and canary. Production gets the **same digests** only when a Release PR merges (ADR-0003, ADR-0007). Stages from `docs/runbooks/release-and-rollback.md`. *(Amended by ADR-0003, 2026-12-06: promotion on release.)*
- **Scheduled:** a weekly full mutation run and the rollback drill.
- **Estimated usage:** about 2,160 minutes in an active month without mitigation. That drops to about 1,700 with `cancel-in-progress` and 1-core runners for light jobs, and to about 1,450 if e2e runs once per PR (research → section 2).
- **CI scope is never cut to save Actions minutes.** The levers that trim it (e2e once per PR and the others ADR-0011 lists) are optional optimisations, off by default, turned on only for speed or noise. If the allowance runs out, the owner makes the repository public or buys GitHub Pro. *(Amended by ADR-0011, 2026-12-06.)* *(Amended by the owner, 2026-12-10, [#202](https://github.com/AndriiZakopets/pet-game/issues/202): per-PR previews were the exception, switched off to save minutes; on again since 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216), when the repository went public; ADR-0011 → Previews.)*

### Deploy only what changed

The owner wants deploys to work this way (2026-12-05). How the images are split is decided in task-3, which has the runtime context.

- **A deployable is redeployed only if Turborepo marks its app package as affected.** A change to a root file (lockfile, root config, CI config) counts as everything affected, except release-please's own files (`CHANGELOG.md`, `.release-please-manifest.json`, `release-please-config.json`, the root `package.json` version), which mark nothing affected. *(Amended by ADR-0003, 2026-12-06.)* *(2026-12-12, [#270](https://github.com/AndriiZakopets/pet-game/issues/270): the exception has one limit. The web shell's footer shows the release version, so a root `package.json` version bump marks `web` affected, and the Release PR commit builds, stages and promotes a new web bundle and nothing else: the bundle is built once and promoted, and a bundle built before the Release PR cannot know its version.)* Inputs outside the package graph count for the deployables that read them (`scripts/release/affected.ts` → `OUTSIDE_INPUTS`); *(#142, 2026-12-10)* `apps/realtime-supervisor/` counts for `room-server-realtime`, since only a realtime release with Form B's bots puts a supervisor change through a game. It does so only when staging's VM boots for Form B's game (a VM still up runs the old supervisor), and production's VM runs the new supervisor from its next boot whatever Form B found; both until [#209](https://github.com/AndriiZakopets/pet-game/issues/209). Each supervisor-only change also promotes a new realtime build of an unchanged image, which drains production's live rooms to it.
- **Each environment keeps a release manifest** (deployable → image digest).
  - Promotion copies only the changed entries.
  - Rollback is per service, to its previous digest.
  - When a shared protocol package changes, servers release first, then `web` (protocol N and N-1).
- **Proposal handed to task-3** (adopted: ADR-0007 amends ADR-0017):
  - one thin entry app per host pool over the shared server code (`room-server-standard`, `room-server-realtime`);
  - each game split into a lobby-facing `manifest` and a runtime `definition`.
  - A simulation fix in a realtime game then redeploys only the realtime pool. The fallback is one image deployed only to the affected pools.

### Keyless access to Google Cloud

- **One workload identity pool with a GitHub OIDC provider.**
  - Attribute condition: `assertion.repository_id == '1485001503' && assertion.repository_owner_id == '37348551'`.
- **A preview identity** for pull-request runs.
- **A release identity** bound to `ref == refs/heads/main` and `job_workflow_ref == AndriiZakopets/pet-game/.github/workflows/release.yml@refs/heads/main`.
- **Service-account impersonation for every deploy step**, because Cloud Run does not support direct federation (ADR-0007). *(Amended by ADR-0007, 2026-12-06: replaces "direct federation where possible".)*
- **No Google Cloud keys in GitHub.** The provider and identity names are repository variables.

### Repository settings

- **Delete head branches on merge:** on (applied 2026-12-05 with the owner's approval).
- **Read-only default `GITHUB_TOKEN` permissions:** already the repository's setting (`default_workflow_permissions: read`); keep it.
- **Require SHA-pinned actions:** to apply when the first workflow is added (task-12). It concerns workflows only, not the `gh` CLI or agent access.
- Merge methods are left to task-7.

## Consequences

**Easier**

- **$0/month** for hosting and CI. CI stops rather than bills.
- **Agents get a clear, immediate refusal** when they touch `main`, with the commands to do it right.
- **Production is protected where it matters:** only `release.yml` on `main` can obtain production credentials, and only for PR-merged, green commits. No cloud keys exist to leak.
- **A one-game change rebuilds and redeploys one service.** Other pools keep running untouched.

**Harder**

- **The hooks are client-side.**
  - `--no-verify` skips them.
  - A clone without `core.hooksPath` has none.
  - The GitHub web UI and API bypass git entirely.
  - A local fast-forward of a topic into `main` is allowed, though its push is blocked.
  - These are acceptable while the owner is the only committer and agents follow AGENTS.md.
- **CI results are advisory on GitHub.** Merging a red PR is possible; the release gate catches it before production.
- **The CI allowance is tight** in an active month, and usage must be watched (task-10). CI is not cut to fit it; running out means a public repository or GitHub Pro (owner's call). *(Amended by ADR-0011, 2026-12-06.)* *(2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): the repository is public, so standard GitHub-hosted runners cost no minutes; no workflow here uses a larger runner.)*
- **Per-service versions** add a release manifest and per-pool builds to reason about.

**Follow-ups**

- **task-3:** image split per pool and the `manifest`/`definition` split (amends ADR-0017); preview environment mechanism; where the release manifest lives; IaC for the federation pool.
- **task-7:** merge methods, `next` protection with the same hooks (add `next` to the hooks if ADR-0003 keeps it), versioning and tags.
- **task-8:** e2e scope per PR; WebKit dependencies on Linux runners.
- **task-9:** GitHub MCP server and agent token scopes.
- **task-10:** watch Actions usage against the allowance.
- **task-12:**
  - write `ci.yml` and `release.yml` and apply the settings above;
  - check how `--affected` treats lockfile changes, and the 1-core runner label;
  - optionally move the hooks into the hook runner (dropped in [#101](https://github.com/AndriiZakopets/pet-game/issues/101): no hook runner).

**Revisit if**

- **A collaborator joins** who will not use the hooks, or `main` is ever changed outside a PR: buy GitHub Pro (about $4/month) for rulesets and required checks, or make the repository public. *(Amended 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): it is public; rulesets and required checks are free and wait for the owner, `docs/runbooks/github-settings.md`. Since 2026-12-12 ([#231](https://github.com/AndriiZakopets/pet-game/issues/231)) ruleset `main` is active, without required checks.)*
- **Actions usage stays above 80 %** (an early look: the monthly check and GitHub's 90/100 % email, ADR-0013): the owner weighs GitHub Pro ($18 of compute ≈ 3,000 minutes, plus rulesets) against a public repository (free minutes on standard runners); CI scope is not cut. *(Amended by ADR-0011, 2026-12-06: the precondition "after the mitigations" is dropped.)*
- **GitHub changes Free-plan limits.**

## Owner's verdict

- **First review (2026-12-05):**
  - Asked what ADR-0008 is: explained in chat (this decision record for code hosting and CI/CD).
  - Delete head branches on merge: approved and applied.
  - Asked whether the Actions settings need wider `gh` CLI access. They do not: they are repository settings for workflows; the current `gh` token (`repo`, `workflow`) is enough to apply them. The default token is already read-only; SHA pinning waits for the first workflow.
  - Deploy only what changed: the owner wants it; the image split moves to task-3.
  - Asked what Cloud Build is and whether CI/CD would live in two places. Explained: Actions stays the only pipeline; Cloud Build would only be a remote builder it calls. Kept as an unused fallback for when Actions usage passes 80 %.
- **Accepted (2026-12-05).** Stay with GitHub Actions only: the Cloud Build fallback is dropped. The owner asked whether public repositories get bigger limits: yes, standard GitHub-hosted runners are free without a minute limit for public repositories, and protection features are free there too (research → "Owner's second review"). The repository stays private.

## Revision log

- 2026-12-05, accepted (see Owner's verdict).
- 2026-12-10, amended in place ([#155](https://github.com/AndriiZakopets/pet-game/issues/155), ADR-0025's rule): release gate, `release.yml` promotion and the root-file rule follow ADR-0003 (squash and Release PR commits, promotion on release, release-please files exempt); the CI-minute rule, the allowance consequence and the 80 % Revisit-if mark follow ADR-0011 (CI never cut for budget), and so do Pipeline shape items 4 and 5 (e2e in Chromium on ready PRs, previews for ready PRs or labelled drafts); the task-3 proposal is marked adopted and Keyless access uses impersonation for every deploy step (ADR-0007, whose amendment had not reached this status line).
- 2026-12-10, amended by ADR-0027 (Accepted): Pipeline shape items 1 (full checkouts) and 4 (the preview's smaller e2e spec) (#141).
- 2026-12-10, amended by the owner ([#202](https://github.com/AndriiZakopets/pet-game/issues/202)): the CI-minute rule's exception for per-PR previews (switched off).
- 2026-12-11, amended by the owner ([#216](https://github.com/AndriiZakopets/pet-game/issues/216)): the repository is public; previews on again; credentialed jobs skip fork PRs (Hosting and CI, Pipeline shape item 4, the CI-minute rule).
- 2026-12-12, [#231](https://github.com/AndriiZakopets/pet-game/issues/231): ruleset `main` created by the owner (note under Revisit triggers).
