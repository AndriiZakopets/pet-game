# 004: Code hosting and CI/CD

- Task: task-4
- Date: 2026-12-05
- Outcome: [ADR-0008](../adr/0008-code-hosting-ci.md) **Accepted** (2026-12-05), without the Cloud Build fallback (see "Owner's second review")

## Question

Where does the code live, and what runs CI/CD, at no cost and with a private repository? Concretely:

- what GitHub Free gives a **private** repository (Actions minutes, storage, branch protection, environments) and what it does not;
- whether the planned pipeline (lint, typecheck, tests, e2e, build, preview deploys) fits the free CI allowance;
- how CI authenticates to Google Cloud without stored keys;
- how `main` is protected while the plan stays free;
- how the pipeline deploys **only what changed** (owner's idea in the task notes).

## Owner decisions taken before the research (2026-12-05)

These were not re-researched; they are recorded here and in ADR-0008.

1. **Code host: GitHub.** The repository already exists: private `github.com/AndriiZakopets/pet-game` on GitHub Free, `origin` set, `main` pushed (task-17). The comparison with other hosts is kept to one paragraph, for the record.
2. **Branch protection: stay on the free private plan and enforce locally with git hooks for now.** Protection means: no direct commits or pushes to `main`, no local merges into `main`, no force-push or deletion of `main`. Work reaches `main` only through a GitHub pull request (AGENTS.md).
3. **No repository settings change and no Actions workflow is added until the owner accepts ADR-0008.** Everything below about workflows and settings is a proposal.

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| ≤ $30/month in total, AI subscription included; infrastructure ≈ $0–10 | VISION | CI must fit the free allowance, or overflow somewhere free. A surprise bill is worse than a stopped pipeline. |
| Private repository preferred, public acceptable if private costs money | VISION | Public would unlock every protection for free; the owner chose private plus workarounds. |
| Production changes ship only through the CI/CD pipeline | AGENTS.md | The pipeline is the real gate for production, so it is where enforcement matters most. |
| Secrets live in a secret manager or CI secrets | AGENTS.md, `security-privacy.md` | Prefer no long-lived cloud keys at all: workload identity federation. |
| Google Cloud is the only hosting platform | ADR-0016 | Deploy targets are Cloud Run, Compute Engine, Artifact Registry. A build cache on another vendor is a new dependency. |
| pnpm + Turborepo 2, `--affected` runs | ADR-0006 | "What changed" comes from Turborepo's package graph. |
| One room-server image in two host pools | ADR-0017 | Conflicts with "deploy only what changed"; section 6. |
| Topic branches → PR → `main`; `next` integration branch proposed | ADR-0003 (Proposed, task-7) | The protection and the automation have to work without paid branch rules. |
| Live sessions survive releases | `live-compatibility.md` | Every redeploy of a room-server pool means a drain and migration, so skipping needless ones has real value. |

## Facts

All accessed 2026-12-05. Source keys refer to the "Sources" section.

### GitHub Free and private repositories

- **Protected branches and rulesets are not available on private repositories on GitHub Free.** Both need Pro, Team or Enterprise [gated-protected], [gated-rules], [plans]. The pricing page lists "Repository rules" and "Code owners" for public repositories only on Free [pricing].
- **Confirmed on this repository** with read-only API calls: `GET /repos/AndriiZakopets/pet-game/branches/main/protection` and `GET …/rulesets` both return HTTP 403, "Upgrade to GitHub Pro or make this repository public to enable this feature." (task-4 Notes).
- So **required status checks and required pull requests do not exist** for this repository: CI results are advisory until something else enforces them.
- **Environments** [environments]:
  - required reviewers and wait timers: public repositories only on Free, Pro and Team; a private repository needs Enterprise;
  - deployment branch and tag rules: private repositories need Pro or Team;
  - environment secrets and environment variables: private repositories need Pro or Team. Repository-level secrets and variables work on Free.
- **GitHub Pro** costs $4/month per the plan FAQ [pro-faq]. **Unverified as current**: that FAQ dates from 2020 and today's pricing page no longer lists Pro.

### GitHub Actions on GitHub Free (private repositories)

- **Included usage:** the plans page now states it as money: $12 of compute per month for Free, $18 for Pro [plans]. The pricing page still says 2,000 minutes [pricing]. At $0.006/minute for a Linux 2-core runner the two agree: $12 ≈ **2,000 Linux 2-core minutes**.
- **Per-minute prices** (after a cut of up to 39% on 2026-01-01 [price-cut]) [actions-billing]: Linux 1-core $0.002, Linux 2-core x64 $0.006, Linux 2-core arm64 $0.005, Windows $0.010, macOS $0.062. So the same $12 buys about **6,000 Linux 1-core minutes** or **2,400 arm64 minutes**.
- **Rounding:** every job is rounded up to a whole minute [runner-pricing]. Many tiny jobs waste minutes; fewer, fuller jobs are cheaper.
- **Running out:** without a payment method, usage is blocked; with one, it is limited only by the budgets you set [actions-billing], [budgets]. With no payment method on the account the pipeline stops at the allowance instead of billing. Good for the budget, bad if it happens mid-release; the estimate below keeps a margin.
- **Storage:** 500 MB for artifacts and Packages; a separate **10 GB Actions cache per repository**, with entries evicted after 7 days without access [actions-billing], [caching]. Artifacts and logs are kept 90 days by default, adjustable 1–400 days [retention].
- **Limits on Free:** 20 concurrent jobs, 6 hours per job [limits].
- **Self-hosted runners** are free and do not use the allowance; a $0.002/minute platform charge announced for March 2026 was postponed [self-hosted].
- **Path filters and checks:** a workflow skipped by a `paths` filter leaves its checks "Pending", which blocks a PR that requires them; a **job** skipped by `if:` reports success [workflow-syntax], [troubleshoot-checks], [job-conditions]. So the safe pattern is one always-running workflow that skips jobs, not whole workflows. This matters now only for hygiene (no required checks exist), but it keeps the door open for Pro.

### Workload identity federation (GitHub Actions → Google Cloud)

- `google-github-actions/auth@v3`; the job needs `permissions: id-token: write` [gha-auth].
- **Direct workload identity federation** (the principal itself gets IAM roles, no service account) is the preferred mode; service-account impersonation is still needed when a tool requires an OAuth access token or an ID token [gha-auth].
- **An attribute condition is required** and must restrict tokens to our own repository; Google recommends the numeric `repository_id` and `repository_owner_id` over names to avoid squatting [gcp-wif].
- IAM, including workload identity federation, is free [iam-pricing].
- Pushing images to Artifact Registry: `gcloud auth configure-docker REGION-docker.pkg.dev`, or `docker login` with user `oauth2accesstoken` and a short-lived access token [ar-auth]. **Unverified:** whether direct federation (no service account) can push Docker images; impersonation with `token_format: access_token` is the known-good route.

### Turborepo 2 `--affected`

- `--affected` equals `--filter=...[main...HEAD]`: changed packages **and their dependents**. `TURBO_SCM_BASE` / `TURBO_SCM_HEAD` override the range; in GitHub Actions Turborepo reads `GITHUB_BASE_REF` on pull requests and the event payload on pushes [turbo-run], [turbo-ci].
- **A shallow checkout marks every package as changed.** Use `fetch-depth: 0` with `filter: blob:none` [turbo-run].
- `turbo query affected --packages` lists affected packages with a reason for each, which is what a deploy-selection step needs; `turbo-ignore` is deprecated in its favour [turbo-query], [turbo-ignore].
- Caching in CI: `actions/cache` on `.turbo`, or Vercel Remote Cache (free on all plans, fair use, artifacts expire after 7 days) [turbo-gha], [vercel-cache].
- **Unverified:** how `--affected` treats lockfile, root `package.json` and `globalDependencies` changes. Task-12 tests it; until then our selection step treats any root-file change as "everything affected".

### Agent tooling

- **GitHub MCP server:** official, the remote server at `https://api.githubcopilot.com/mcp/` is generally available since 2025-09-04, and the project ships releases every few weeks (v2.1.0 → v2.3.0 in November 2026) [gh-mcp-ga], [gh-mcp-releases]. Agents here already use the `gh` CLI, authenticated as the owner.
- GitLab ships an official MCP server on all tiers; Bitbucket Cloud has basic tools through Atlassian's Rovo MCP server; Forgejo/Codeberg have community servers only [gitlab-mcp], [bb-mcp], [forgejo-mcp].

## Options

### Code hosts, for the record

GitHub is decided (owner, 2026-12-05). The alternatives were checked only for the record:

- **GitLab Free**: 400 CI compute minutes a month per namespace (a fifth of GitHub's), 10 GiB per project, up to 5 users in a private namespace; protected branches are free there, and it has an official MCP server [gitlab-minutes], [gitlab-storage], [gitlab-users].
- **Bitbucket Free**: 5 users, 50 build minutes, 1 GB per repository [bb-pricing].
- **Codeberg (Forgejo + Woodpecker)**: only free/libre projects, "does not offer private hosting services", CI on request [codeberg-faq].
- **Google Cloud Build with an external host**: 2,500 free build-minutes a month on `e2-standard-2` (partly unverified, see [cloudbuild-pricing]); good for building images next to Artifact Registry, not a code host. Google's own Cloud Source Repositories closed to new customers on 2024-06-17 [csr].

GitHub wins on CI allowance, agent tooling (official MCP server, `gh`, the widest agent fluency) and on already hosting the repository. Its one gap on the free private plan is branch protection, handled below.

### Protecting `main` on the free private plan

| Option | Prevents | Cost | Weak spots |
|---|---|---|---|
| **A. Local git hooks** (chosen by the owner) | commits, local merge commits and pushes to `main` from any clone with the hooks enabled | $0 | client-side: `--no-verify` skips them; only active where `core.hooksPath` is set; the GitHub web UI and API are not covered |
| **B. CI-side checks** (once Actions are approved) | nothing directly; **detects** a push to `main` that is not a PR merge, and the release workflow **refuses to deploy** such a commit | $0, a few minutes a month | after the fact for the branch; real prevention for production |
| **C. GitHub Pro** | everything: rulesets (no force-push, no deletion, PR required, required checks), deployment branch rules, environment secrets | ≈ $4/month (unverified as current) | eats 13% of the total budget |
| **D. Public repository** | everything, for free; Actions minutes are free on standard runners for public repositories | $0 | the code and docs become public; owner prefers private |

**A now, B with the first workflows, C or D only if A + B ever prove not enough** (for example, a collaborator who does not use the hooks). Required reviewers on environments are not available to a private repository even on Pro (Enterprise only), so the production gate is the release workflow plus federation conditions in any case.

### The hooks (option A, implemented in this task)

`.githooks/`, enabled per clone with `git config core.hooksPath .githooks`:

| Hook | Blocks | Lets through |
|---|---|---|
| `pre-commit` | any commit while `main` is checked out, including `--amend` and finishing a `merge --no-commit` | commits on every other branch |
| `pre-merge-commit` | a merge that would create a merge commit on `main` | fast-forward `git pull` (no merge commit is created) |
| `pre-push` | any push whose remote ref is `refs/heads/main`: normal, `--force`, `+main`, `HEAD:main`, `topic:main`, `--all`, `--mirror`, `--delete main`, `:main` | pushes of topic branches |

Each is a few lines of POSIX `sh` and prints the fix (`git switch -c feat/<topic>`, `git push -u origin HEAD`, `gh pr create --base main`). Merging on GitHub is untouched: it happens on the server, where client hooks never run.

Every case was tested in a scratch clone; commands and output are in the task-4 Notes. Limits, reproduced on purpose there:

- `--no-verify` skips them.
- A clone without `core.hooksPath` has no guard.
- A local **fast-forward** merge of a topic into `main` (`git merge --ff-only topic`) is allowed, because no merge commit is created; the following push is blocked, and `git reset --hard origin/main` recovers. `git cherry-pick` and `git rebase` onto `main` likewise do not run `pre-commit`; their result cannot be pushed either.
- Pushes through the GitHub web UI or API (an agent calling the contents API) bypass git entirely. Agents here push with git, and the owner is the only collaborator.

Phase B (task-12) may move the hooks into the chosen hook runner (for example lefthook) so that `pnpm install` enables them automatically; the rules stay the same.

## Recommendation

### 1. GitHub Actions as the CI/CD, shaped by the free allowance

The proposed workflows (not added; they wait for ADR-0008 and are written in task-12):

- **`ci.yml`** on `pull_request` and on `push` to `main` (and `next` if task-7 keeps it).
  - One workflow that always runs; jobs are skipped with `if:`, never whole workflows (so it stays compatible with required checks if Pro ever arrives).
  - First job `affected`: `actions/checkout` with `fetch-depth: 0` and `filter: blob:none`, then `turbo query affected --packages`. Outputs: which tasks and which deployables are affected, or "docs only".
  - `checks`: pnpm install from cache, then `turbo run lint typecheck test --affected` (oxlint, `tsc -b`, Vitest with fast-check, `formatjs verify`). One job, so rounding is paid once.
  - `mutation`: StrykerJS incremental, only when a core package is affected; its incremental file is kept in the Actions cache (ADR-0006 follow-up).
  - `e2e`: Playwright with axe in Chromium, Firefox and WebKit, only when `web` or a game client is affected and the PR is not a draft.
  - `preview`: build and deploy the affected deployables to a preview environment (mechanism from task-3).
  - `concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }` so a new push cancels the run it replaces.
  - Turborepo cache in the Actions cache (`.turbo`), inside the 10 GB limit. Vercel Remote Cache is free but adds a vendor outside Google Cloud; not needed at this size.
- **`release.yml`** on `push` to `main`: build images for affected deployables once, push to Artifact Registry by commit SHA, deploy to staging, smoke, then promote the same digests to production (stages from `docs/runbooks/release-and-rollback.md`; details in task-3, task-7, task-8). It refuses to deploy a commit that is not the merge commit of a pull request whose `ci.yml` run succeeded (option B above): `GET /repos/{owner}/{repo}/commits/{sha}/pulls`, then the check runs of the PR head.
- **`main-guard`** (part of `release.yml` or its own small job): when `main` receives a commit that is not a PR merge, fail loudly and open an issue.
- **Scheduled:** weekly full mutation run and the rollback drill from the runbook.
- **Hygiene, all free:** pin third-party actions by commit SHA (the repository setting `sha_pinning_required` exists and is currently `false`); default `GITHUB_TOKEN` permissions read-only, raised per job.

Repository settings to change **after** ADR-0008 is accepted (none changed now):

- Actions: require SHA-pinned actions; default workflow token permissions read-only.
- "Automatically delete head branches" on (currently off), so merged topic branches do not pile up.
- Merge methods: left to task-7 (ADR-0003 wants merge commits).

### 2. CI-minute estimate

Assumptions (an active development month after Phase B; the foundation stage now is mostly docs and uses a fraction of this):

- 60 pull requests a month, 3 pushes each → 180 PR runs; 40 % of them docs-only (as today) → 108 code runs and 72 docs-only runs.
- 40 merges to `main` a month → 40 release runs; 20 of them reach production.
- Linux 2-core runners ($0.006/min) unless stated; each job rounded up.

| Item | Runs/month | Billed minutes per run | Minutes |
|---|---|---|---|
| `affected` + docs-only check | 180 | 1 | 180 |
| `checks` (install from cache, lint, typecheck, unit/property tests) | 108 | 4 | 432 |
| `mutation` incremental (about half the code runs touch core) | 54 | 4 | 216 |
| `e2e` 3 browsers (web or game client affected, non-draft; about half) | 54 | 8 | 432 |
| `preview` image build + deploy (a server deployable affected; about half) | 54 | 6 | 324 |
| `release`: build affected images, staging deploy, smoke | 40 | 10 | 400 |
| production promotion (no rebuild) | 20 | 3 | 60 |
| scheduled: full mutation (weekly) + rollback drill (weekly) | 4 + 4 | 20 + 10 | 120 |
| **Total, no mitigation** | | | **≈ 2,160** |

That is **just over the ≈ 2,000-minute allowance** ($12.96 of $12). It fits with any two of these, all free:

1. **`cancel-in-progress`** on PR runs: superseded pushes stop early. Saves roughly 15–25 % of PR minutes (estimate) → ≈ −250.
2. **Small jobs on a Linux 1-core runner** ($0.002/min, a third of the price): `affected`, the docs-only check, the deploy and promotion steps that only call `gcloud`. Saves ≈ −200. **Unverified:** the runner label (`ubuntu-slim` as far as known) and its per-job time limit; task-12 checks.
3. **Build images on Cloud Build** (2,500 free build-minutes a month, next to Artifact Registry), triggered from Actions through the same federated identity. Moves ≈ 500 of the preview and release minutes off the GitHub allowance. Partly unverified free-tier wording [cloudbuild-pricing].
4. **e2e once per PR** (on "ready for review" or a label) instead of on every push: ≈ −250.
5. Turborepo cache hits shorten `checks` and `e2e` further; not counted.

With 1 + 2 the total is ≈ 1,700 minutes (≈ 85 %); with 1 + 2 + 3 ≈ 1,200 (≈ 60 %). **Recommendation: 1 and 2 from the start, 3 if usage passes 80 %**, measured from the billing page once workflows run. Keep the account without a payment method (or a $0 budget with "stop usage"), so running out stops CI instead of billing.

During the foundation stage (mostly docs PRs) the expected usage is a few dozen minutes a month.

### 3. Keyless authentication to Google Cloud

One workload identity pool and one OIDC provider for `https://token.actions.githubusercontent.com`:

- **Attribute condition (required):** `assertion.repository_id == '1485001503' && assertion.repository_owner_id == '37348551'` (numeric IDs of `AndriiZakopets/pet-game` and its owner, from the GitHub API; IDs survive renames and cannot be squatted).
- **Attribute mapping:** `google.subject = assertion.sub`, plus `attribute.ref`, `attribute.event_name`, `attribute.workflow_ref = assertion.job_workflow_ref`.
- **Two identities, least privilege:**
  - **preview / CI**: allowed for `pull_request` runs; can push to a preview repository in Artifact Registry and deploy preview services only.
  - **release**: allowed only when `attribute.ref == 'refs/heads/main'` **and** `attribute.workflow_ref` is `AndriiZakopets/pet-game/.github/workflows/release.yml@refs/heads/main`. A pull request that edits `release.yml` runs with its own branch ref and never matches. This replaces the environment protection rules that GitHub Free does not offer private repositories.
- Direct federation where the tool accepts it; service-account impersonation (`token_format: access_token`) for Docker pushes to Artifact Registry until direct federation is verified for that.
- **No Google Cloud key in GitHub.** The provider name and the service-account email are not secrets: repository variables. IAM and federation cost $0 [iam-pricing].
- Created by IaC (task-3 picks the tool) in task-12, after this ADR is accepted.

### 4. Paid GitHub features the planned workflow would use, and the free substitute

| Feature (private repository) | Plan needed | Planned use (ADR-0003, runbook) | Free substitute chosen |
|---|---|---|---|
| Protected branches / rulesets: no force-push, no deletion, PR required | Pro ($4, unverified) | protect `main` (and `next`) | local hooks (A) + `main-guard` and the release gate (B) |
| Required status checks | Pro | merge only when CI is green | the owner merges only green PRs; the release workflow refuses commits whose PR CI did not pass |
| Environment secrets and variables | Pro | per-environment config | no secrets in GitHub at all (federation); per-environment config lives in Google Cloud (Secret Manager, IaC) |
| Deployment branch rules | Pro | production only from `main` | federation condition on `ref` and `job_workflow_ref` |
| Required reviewers / wait timer on environments | Enterprise only | manual production approval | not needed: promotion is automatic with canary and rollback (runbook); a manual gate, if ever wanted, is a `workflow_dispatch` run by the owner |
| Code owners | Pro | — | not needed for a solo owner |

**Cheapest way to get the real thing: GitHub Pro at ≈ $4/month** (price unverified as current), which turns on rulesets and required checks. Free alternative: make the repository public. Neither is needed now.

### 5. Deploy only what changed

The owner's idea (task notes): a fix in one game redeploys only the service that runs it; every other service keeps its build, and so skips a needless drain and room migration.

#### 5.1 Deployables and what each one contains

From ADR-0006, ADR-0017 and the task-3 working assumptions (task-3 makes the final call):

| Deployable | Runs on | Contains | Release cost when redeployed |
|---|---|---|---|
| `apps/web` (static SPA) | static hosting (task-3) | platform shell, every game's lazy `client` chunk, locale catalogs | cheap: new assets next to the old ones, no live session touched |
| room server, **standard pool** | Cloud Run | API, lobbies and control channel for every game, event-driven games | drain + migrate every lobby and event-driven room |
| room server, **realtime pool** | Compute Engine VM | realtime games (the platformer) | drain + migrate every realtime room at its safe point |
| infrastructure | IaC (task-3) | Google Cloud resources | `plan` on PR, `apply` on release |

#### 5.2 How CI computes "affected"

Turborepo already knows the package graph. `turbo run <task> --affected` runs tasks only for packages changed since the base commit **and their dependents**, and `turbo query affected --packages` lists them with a reason each [turbo-run], [turbo-query]. So a deployable is affected exactly when its app package is in the affected set. No hand-kept path lists.

Rules that fall out of it:

- A shared package (`room-core`, `room-protocol`, `game-contract`, a sync kit) is a dependency of every server entry, so a change there marks every server deployable as affected. That is correct: the code in every image changed.
- Root files that are global inputs (lockfile, root `package.json`, `turbo.json`, `pnpm-workspace.yaml`, CI config): our selection step treats a change there as "everything affected". Safe default; how Turborepo itself scopes lockfile changes is unverified and checked in task-12.
- Docs-only changes (`docs/`, `backlog/`, `*.md`) touch no package: nothing builds, nothing deploys.

#### 5.3 The tension with ADR-0017: one image, two pools

ADR-0017 runs **the same `apps/room-server` image** in both pools, and that image bundles every game. Then a platformer-only fix changes the image and, naively, redeploys both pools — the standard pool's lobbies and word games drain for nothing.

Options:

| Option | How | "Only what changed" | Cost |
|---|---|---|---|
| **A. One image, deploy only to affected pools** | Build one image; a small script decides per pool whether anything that pool runs changed | yes, but through a hand-written mapping (game → pool) next to Turborepo | ADR-0017 unchanged; the mapping must stay correct |
| **B. One entry app per pool** | `apps/room-server-standard` and `apps/room-server-realtime`, both thin entries over one shared server package; each depends only on the games it hosts | yes, natively: Turborepo's affected set *is* the deploy set | two images; ADR-0017 amended from "same image" to "same server code, one entry per pool" |
| **C. One image per game** | Each realtime game gets its own VM image | finest grain | one VM pool per game: more infrastructure, more idle cost; no gain at one realtime game |

Catch in option B: every room starts on the standard pool, so the standard pool needs each game's **lobby-facing** data (id, player counts, settings schema, `hosting.pool`, catalog and i18n keys) — but not its simulation. In ADR-0017's contract, `definition` also carries `sync` (the step function) and the snapshot codec, which import the game's `core`. If the standard entry imports the full `definition`, a platformer `core` fix still touches the standard image.

So option B needs one refinement of the game contract: split each game into

- `games/<id>/manifest` — lobby-facing, tiny, no simulation import;
- `games/<id>/definition` — the runtime part (sync kit, snapshot codec), imported only by the pool that runs the game.

Then: a platformer simulation fix → only `room-server-realtime` (and `web`, if the client changed). A settings-schema change → both pools, which is right, because the lobby validates settings.

**Recommendation: B with the manifest split, decided finally in task-3** (it owns the image split and amends ADR-0017). A is the fallback if two entries turn out to cost more than they save. C is rejected while there is one realtime game.

#### 5.4 Build once, promote — per service

"Build once, promote the same artifact" (task-3 notes) still holds, per deployable:

- CI builds an image only for affected deployables, tagged with the commit SHA, and records its digest.
- Each environment keeps a **release manifest**: deployable → digest (and the commit it came from). Promotion to staging and production copies only the entries that changed; untouched services keep their digest and are not restarted.
- **Rollback is per service:** redeploy that service's previous digest from the manifest. Other services stay as they are.
- Rooms already record `build` (ADR-0017); with per-service builds that is the build of the pool the room runs on.
- Cross-service compatibility is already required: protocol N and N-1 (`live-compatibility.md`). When a shared protocol package changes, every server deployable is affected; the release order is servers first (they accept N and N-1), then `web`.

Where the manifest lives (Artifact Registry tags, a file in a GCS bucket, or IaC state) is a task-3 / task-12 detail.

## Comparison table

| | GitHub Free (chosen) | GitHub Pro | GitLab Free | Bitbucket Free | Codeberg | Cloud Build + external host |
|---|---|---|---|---|---|---|
| Private repository | yes | yes | yes (≤ 5 users) | yes (≤ 5 users) | no (free/libre only) | needs a host |
| CI allowance (private) | $12 ≈ 2,000 Linux 2-core min | $18 ≈ 3,000 min | 400 min | 50 min | Woodpecker on request | 2,500 build-min (partly unverified) |
| Storage | 500 MB artifacts/packages, 10 GB cache | 2 GB packages (not re-checked) | 10 GiB/project | 1 GB/repo | small | Artifact Registry pricing |
| Branch protection, private | **no** (403 confirmed) | yes | yes | yes (not re-checked) | n/a | n/a |
| Environment protection, private | no | branch rules only | — | — | — | — |
| MCP / agent tooling | official GA MCP server, `gh` | same | official MCP server | Rovo MCP, basic | community only | gcloud MCP (task-9) |
| Monthly cost | $0 | ≈ $4 (unverified) | $0 | $0 | $0 | $0 within free tier |

## Open questions for the owner

1. **Accept ADR-0008?** GitHub Free + Actions, local hooks now, CI-side release gate when workflows arrive, Pro or public only if that is ever not enough.
2. **Approve, after acceptance, the repository settings** in Recommendation 1: SHA-pinned actions, read-only default token, delete head branches on merge. (Workflows themselves are written in task-12.)
3. **Deploy only what changed:** agree with one entry app per pool plus the `manifest`/`definition` split (section 5.3)? It amends ADR-0017's "same image" wording; task-3 makes the final call.
4. **CI overflow:** fine to move image builds to Cloud Build's free tier if Actions usage passes 80 %?

## Owner's first review (2026-12-05)

- **Question 2:** delete head branches on merge approved and applied (`delete_branch_on_merge: true`). The Actions settings need no wider `gh` access; the default workflow token is already read-only, SHA pinning is applied with the first workflow.
- **Question 3:** the owner wants "deploy only what changed". The image split (section 5.3) is decided in task-3, which has the runtime context.
- **Question 4:** Cloud Build is Google Cloud's managed build service. It would not be a second CI/CD: GitHub Actions stays the only pipeline definition, and a release job would call `gcloud builds submit` through the same federated identity to build an image on Google's machines. It needs the Cloud Build API enabled, a build role for the release identity and a staging bucket for the uploaded source. Kept as a fallback, not set up, until Actions usage passes 80 %.

## Owner's second review (2026-12-05)

- **ADR-0008 accepted.**
- **No Cloud Build:** GitHub Actions stays the only CI/CD and build service. If usage passes 80 % after mitigations 1, 2 and 4 in section 2 (≈ 1,450 minutes), the choice is GitHub Pro or a public repository.
- **Public repository limits** (owner's question): Actions on standard GitHub-hosted runners is free for public repositories, with no minute allowance to run out [actions-billing]. Protected branches, rulesets, required checks, environment protection rules and environment secrets are also free there [gated-protected], [gated-rules], [environments]. The concurrency limit (20 jobs on Free) and the 10 GB cache stay the same [limits], [caching]. The cost is that all code, docs and history become readable by anyone; no secrets are in the history (gitleaks, task-17), and pull requests from forks run without secrets or cloud credentials. The repository stays private.

## Sources

All accessed 2026-12-05.

- [gated-protected]: GitHub Docs source, protected branches availability: https://raw.githubusercontent.com/github/docs/main/data/reusables/gated-features/protected-branches.md
- [gated-rules]: GitHub Docs source, rulesets availability: https://raw.githubusercontent.com/github/docs/main/data/reusables/gated-features/repo-rules.md
- [plans]: GitHub's plans: https://docs.github.com/en/get-started/learning-about-github/githubs-plans
- [pricing]: GitHub pricing: https://github.com/pricing
- [pro-faq]: FAQ about changes to GitHub's plans (2020): https://docs.github.com/en/get-started/learning-about-github/faq-about-changes-to-githubs-plans
- [protected-about]: About protected branches: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
- [environments]: Deployments and environments: https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments
- [actions-billing]: GitHub Actions billing: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- [runner-pricing]: Actions runner pricing: https://docs.github.com/en/billing/reference/actions-runner-pricing
- [budgets]: Set up budgets: https://docs.github.com/en/billing/how-tos/set-up-budgets
- [price-cut]: Changelog 2026-01-01, reduced pricing for GitHub-hosted runners: https://blog.github.com/changelog/2026-01-01-reduced-pricing-for-github-hosted-runners-usage/
- [self-hosted]: Changelog 2025-12-16, Actions pricing (self-hosted charge postponed): https://blog.github.com/changelog/2025-12-16-coming-soon-simpler-pricing-and-a-better-experience-for-github-actions/
- [limits]: Actions limits: https://docs.github.com/en/actions/reference/limits
- [caching]: Dependency caching: https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching
- [retention]: Artifact and log retention: https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization
- [workflow-syntax]: Workflow syntax, `paths`: https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax
- [troubleshoot-checks]: Troubleshooting required status checks: https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks
- [job-conditions]: Control jobs with conditions: https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-jobs-with-conditions
- [gha-auth]: google-github-actions/auth: https://github.com/google-github-actions/auth
- [gcp-wif]: Workload identity federation with deployment pipelines: https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines
- [iam-pricing]: IAM pricing: https://cloud.google.com/iam/pricing
- [ar-auth]: Artifact Registry, Docker authentication: https://docs.cloud.google.com/artifact-registry/docs/docker/authentication
- [turbo-run]: Turborepo `run` reference (`--affected`): https://turborepo.dev/docs/reference/run
- [turbo-ci]: Turborepo, constructing CI: https://turborepo.dev/docs/crafting-your-repository/constructing-ci
- [turbo-query]: Turborepo `query`: https://turborepo.dev/docs/reference/query
- [turbo-ignore]: `turbo-ignore` (deprecated): https://turborepo.dev/docs/reference/turbo-ignore
- [turbo-gha]: Turborepo with GitHub Actions: https://turborepo.dev/docs/guides/ci-vendors/github-actions
- [vercel-cache]: Vercel Remote Cache: https://vercel.com/docs/monorepos/remote-caching
- [gh-mcp-ga]: Remote GitHub MCP server GA (2025-09-04): https://github.blog/changelog/2025-09-04-remote-github-mcp-server-is-now-generally-available/
- [gh-mcp-releases]: github-mcp-server releases: https://github.com/github/github-mcp-server/releases
- [gitlab-mcp]: GitLab MCP server: https://docs.gitlab.com/user/model_context_protocol/mcp_server/
- [bb-mcp]: Atlassian Rovo MCP server and Bitbucket Cloud: https://www.atlassian.com/blog/bitbucket/the-atlassian-rovo-mcp-server-now-supports-bitbucket-cloud
- [forgejo-mcp]: community Forgejo MCP server: https://github.com/goern/forgejo-mcp
- [gitlab-minutes]: GitLab compute minutes: https://docs.gitlab.com/ci/pipelines/compute_minutes/
- [gitlab-storage]: GitLab storage quotas: https://docs.gitlab.com/user/storage_usage_quotas/
- [gitlab-users]: GitLab Free user limit: https://docs.gitlab.com/user/free_user_limit/
- [bb-pricing]: Bitbucket pricing: https://www.atlassian.com/software/bitbucket/pricing
- [codeberg-faq]: Codeberg FAQ: https://docs.codeberg.org/getting-started/faq/
- [cloudbuild-pricing]: Cloud Build pricing (the English page did not render; figures from localized snippets, partly unverified): https://cloud.google.com/build/pricing
- [csr]: Cloud Source Repositories release notes: https://docs.cloud.google.com/source-repositories/docs/release-notes
- Repository facts (IDs, 403 responses, current settings): `gh api` calls recorded in the task-4 Notes.
