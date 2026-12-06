# ADR-0020: Dependency updates with Dependabot, vulnerability scanning with `pnpm audit` and Dependabot alerts

- **Status:** Proposed
- **Date:** 2026-12-07
- **Research:** [docs/research/014-dependency-updates.md](../research/014-dependency-updates.md)
- **Changes:**
  - [ADR-0003](0003-git-workflow.md) and [ADR-0009](0009-backlog-tooling.md) → branch and PR naming. Dependabot's own branches (`dependabot/<ecosystem>/...`) and PR bodies are an allowed exception to `<type>/<N>-<slug>`, the PR template and `Closes #N`/`Refs #N`. Their titles are still Conventional Commits.
  - On acceptance, both status lines get `Amended by ADR-0020: bot branch and PR-body exception`.

## Context

`security-privacy.md` → "Secrets and supply chain" rule 4 requires dependencies that are "pinned via lockfile, scanned and updated automatically", and the Verification section says dependency scanning runs in CI. #28 creates the first `package.json`, so the tool must be chosen first.

The forces:

- **Budget:** ≤ $10/month besides the AI subscription (VISION).
- **Plan:** GitHub Free, private repository. There are no rulesets, required checks or protected branches. The Actions allowance is ≈ 2,000 Linux 2-core minutes, and 1,450–1,700 are already planned in an active month (ADR-0008). CI is never cut for budget (ADR-0011).
- **The owner merges every PR**, and auto-merge stays off (ADR-0012, ADR-0003).
- **Stack (ADR-0006):** pnpm 12 workspaces and catalogs, with `minimumReleaseAge` and `allowBuilds` on.
- **Other ecosystems:** Actions pinned by SHA (ADR-0008); Docker base images and OpenTofu providers (ADR-0007).
- **Least privilege for automation** (ADR-0012).

Facts from the research (primary sources, 2026-12-06):

- **Dependabot coverage:**
  - Dependabot supports pnpm v7–v12 and pnpm catalogs.
  - It updates SHA-pinned actions together with their version comments.
  - It has `docker` and `opentofu` ecosystems; `opentofu` updates `.terraform.lock.hcl`.
  - It groups updates (`groups`) and delays them (`cooldown`, default 3 days; security updates ignore it).
  - Its jobs are free and do not use Actions minutes.
- **The pnpm 12 lockfile caveat:** pnpm 12 writes a two-document `pnpm-lock.yaml` when the pnpm version is pinned. **The dependency graph does not read it**, so Dependabot alerts and security updates do not cover our npm dependencies. Version updates still work.
- **Renovate** reads pnpm's `minimumReleaseAge` itself and groups more flexibly. It needs either the Mend GitHub App (a third party with write access; free, with terms that have changed before) or a write-scoped token in Actions secrets.
- **Dependency review action** needs GitHub Code Security on private repositories: $30 per committer per month.
- **`pnpm audit`** reads pnpm's own lockfile and uses GHSA advisories, at no cost.

## Options considered

1. **Dependabot version updates** (chosen).
   - Pros: all four ecosystems; no app, no token, no secret; maintained by GitHub.
   - Cons: release age is set by configuration (`cooldown`), not read from pnpm's setting; simpler grouping; no dashboard.
   - $0 and 0 minutes for its own jobs.
2. **Renovate, Mend GitHub App.**
   - Pros: the best pnpm fit.
   - Cons: a third party gets write access to code and workflows; free terms are outside our control.
   - $0.
3. **Renovate self-hosted in Actions.**
   - Pros: same features as option 2.
   - Cons: a write-scoped PAT or app key stored in Actions secrets; we pin and rotate it.
   - $0; ≈ 90 minutes a month for a daily run (estimate).
4. **Manual updates on a schedule.**
   - Pros: full control.
   - Cons: an AI session per run; does not meet "updated automatically".
   - $0.

For scanning, the options were Dependabot alerts (blind to pnpm 12's npm dependencies), `pnpm audit` (chosen for npm), OSV-Scanner (later, for container images), and dependency review (rejected: needs paid Code Security).

## Decision

### Updates

- **Dependabot version updates**, configured in `.github/dependabot.yml`. The draft is in research 014 → "Draft `.github/dependabot.yml`".
- **Ecosystems:** `npm` (root directory; covers workspaces and catalogs), `github-actions`, `docker` (`/apps/*`) and `opentofu` (`infra/`).
- **Grouping and cadence:**
  - npm minor and patch: one weekly group PR, Monday 06:00 Europe/Kyiv.
  - npm major: a second weekly group, only when some exist.
  - Actions, Docker and OpenTofu: one monthly group each.
  - npm security updates: one group of their own.
- **Release age:**
  - `cooldown.default-days: 3` (7 for npm majors and for the monthly ecosystems).
  - npm cooldown must stay at least as long as pnpm's `minimumReleaseAge`, so Dependabot never proposes a version that pnpm refuses.
  - A security update that pnpm refuses for its age gets a versioned `minimumReleaseAgeExclude` entry (`pkg@x.y.z`) in that PR.
- **Titles:** Conventional Commits through `commit-message.prefix`: `chore(deps)` and `chore(deps-dev)` for npm, Docker and OpenTofu; `ci(deps)` for Actions.
- **When the file is committed:**
  - **#28** commits `dependabot.yml` once `package.json`, the lockfile, Dockerfiles and `infra/` exist.
  - The `github-actions` block alone may be committed earlier, with or right after #37's first workflow.

### Vulnerability scanning

- **`pnpm audit --audit-level=high`** runs in two places:
  - in CI `checks` when `pnpm-lock.yaml` changed (the `affected` job exposes `lockfile_changed`);
  - weekly in its own one-job workflow, `audit.yml` (not a `schedule:` on `ci.yml`, which would start every job), so new advisories against an unchanged lockfile are caught.
- **How a failure reaches the owner:** GitHub notifies whoever last changed the cron line (**unverified**). If that is not the owner, `audit.yml` opens an issue instead.
- **When the fix cannot come from Dependabot:** for npm under the two-document lockfile, a failing audit is the signal, and an agent opens the fix PR (bump the catalog entry, or add a pnpm `overrides` entry).
- **Dependabot alerts on**, for whatever the dependency graph detects. **Dependabot security updates on** from #28, grouped. Both are owner settings, $0. They cover npm only if the lockfile is single-document.
- **Not used:**
  - the dependency review action (paid Code Security);
  - OSV-Scanner for now. It is revisited when container images exist (image scanning), or if the npm audit endpoint changes.

### Flow and merging

- Dependabot branches are `dependabot/<ecosystem>/...` from `main`, and PRs go into `main`.
  - They are exempt from `<type>/<N>-<slug>`, the PR template and `Closes #N`. Their titles are Conventional Commits.
  - #100's `pr-body` check skips PRs authored by `dependabot[bot]`. #101's `pr-title` check accepts Dependabot's titles.
- Update PRs run the full PR pipeline, because a root file changed. CI is not trimmed for them (ADR-0011).
- **Preview fallback:** if Dependabot-triggered runs cannot authenticate to Google Cloud (read-only `GITHUB_TOKEN`; OIDC for `dependabot[bot]` is unverified), the `preview` job is skipped for `github.actor == 'dependabot[bot]'`.
  - A run whose jobs were skipped by `if:` concludes as a success, so ADR-0008's release gate (the merged PR's CI run passed) still holds.
  - The update is then exercised by `checks`, `mutation`, the CI stack and the staging release.
- **The owner merges** every update PR (squash), as every other PR (ADR-0012). No auto-merge (ADR-0003); GitHub does not offer it on a private Free repository anyway (research 014 → Facts).
- A merged update reaches staging with that merge's `release.yml` run, and production with the next Release PR.

## Consequences

**Easier**

- One file covers npm (with catalogs), Actions SHAs, base images and OpenTofu providers.
- $0, no secret, and no third-party write access.
- Batched updates mean about one "everything affected" redeploy a week, instead of one per package.

**Harder**

- **CI minutes:** about **440 minutes a month** with this cadence (estimate, with ADR-0008's mitigations: ≈ 8 version-update PRs and 1 security PR, 38 minutes of PR runs each, plus 10 minutes of staging release per merge, plus the weekly audit). An active month then totals ≈ 1,890–2,140 minutes, 95–107 % of the allowance.
  - The lever is cadence (everything monthly ≈ 245 minutes), not skipping CI.
  - If the allowance still runs out, ADR-0011 applies: a public repository or GitHub Pro.
- **npm vulnerability notices come from CI**, not from GitHub's Security tab, while the lockfile is two-document.
- **Release age is enforced twice:** Dependabot's `cooldown` and pnpm's `minimumReleaseAge` must be kept consistent by hand.
- **The owner has one more PR** to merge each week.

**Follow-ups**

- **#28:**
  - commit `.github/dependabot.yml` from the draft, with paths checked against the real layout;
  - add the `pnpm audit` step to `ci.yml` `checks` (with a `lockfile_changed` output on `affected`), and add `audit.yml`;
  - check who receives the scheduled-run failure email; if not the owner, make `audit.yml` open an issue;
  - check whether `pnpm-lock.yaml` is two-document and whether Insights → Dependency graph lists the npm dependencies;
  - check whether Dependabot-triggered workflows can run the preview job (read-only `GITHUB_TOKEN`, Dependabot secrets store; OIDC federation for `dependabot[bot]` is unverified); if they cannot, apply the preview fallback above;
  - check whether the `opentofu` ecosystem resolves providers from `registry.opentofu.org`;
  - update `security-privacy.md` → Verification "Secrets 4" row with the tools.
- **#100:** the `pr-body` job skips PRs authored by `dependabot[bot]`.
- **#101:** the `pr-title` commitlint config accepts Dependabot titles, for example `chore(deps): bump the npm-minor-patch group across 1 directory with 5 updates`.
- **#37:** optionally commit `dependabot.yml` with the `github-actions` block only, once its workflow exists.
- **Owner actions** (research 014 → Owner actions, all $0): turn on the dependency graph and Dependabot alerts after acceptance; turn on Dependabot security updates and grouped security updates when #28 merges `dependabot.yml`; keep auto-merge off; install no Renovate app.
- **#33:** the settings runbook lists dependency graph, Dependabot alerts, Dependabot security updates and grouped security updates (on, $0), and "Allow auto-merge" (off).
- **#34**, in the PR that accepts this ADR (`accept-adr`):
  - add the bot-PR exception to `AGENTS.md` → Conventions, `docs/git-workflow.md` and `docs/standards/ai-agents.md` → Branches and pull requests;
  - add the `Amended by ADR-0020` status lines to ADR-0003 and ADR-0009.
- **#28's issue:** list #34 as a dependency (orchestrator's call, per the issue).

**Revisit if**

- Dependabot alerts start reading pnpm 12's two-document lockfile: then `pnpm audit` may become redundant.
- Actions usage nears the allowance (ADR-0013's monthly look): move npm to monthly first.
- A collaborator joins, or the repository becomes public: dependency review becomes free on public repositories.
- Container images exist: add an image scanner (OSV-Scanner `scan image`).
- Dependabot stops covering an ecosystem we use, or Renovate's app terms change.

## Owner's verdict

Pending.
