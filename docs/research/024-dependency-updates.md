# 024: Dependency updates and vulnerability scanning

- Issue: #34
- Date: 2026-12-07
- Outcome: [ADR-0020](../adr/0020-dependency-updates.md) **Proposed**

## Question

`security-privacy.md` → "Secrets and supply chain" rule 4 says dependencies are "pinned via lockfile, scanned and updated automatically", and its Verification section says dependency scanning runs in CI. Nothing yet decides how. Before #28 creates the first `package.json`, decide:

1. **Which tool opens update pull requests** for every ecosystem the repository will have: npm packages (pnpm), GitHub Actions pinned by SHA, Docker base images, and OpenTofu providers.
2. **Which tool tells us about known vulnerabilities**, and what each costs on a private repository on GitHub Free.
3. **How update PRs move through ADR-0003's branch flow**, and whether they can merge without the owner.
4. **How many Actions minutes they add**, compared with the allowance.

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| ≤ $10/month besides the AI subscription | VISION | Paid security products (GitHub Code Security, $30 per committer per month) are out. |
| GitHub Free, private repository; Actions allowance $12 of compute ≈ 2,000 Linux 2-core minutes; 1,450–1,700 already planned in an active month | ADR-0008 | Update PRs run the same CI as any PR, so their count matters. No rulesets, required checks or protected branches. |
| CI is never cut for budget; if the allowance runs out, the owner makes the repository public or buys GitHub Pro | ADR-0011 | Fewer update PRs is a legitimate lever; skipping CI jobs on update PRs is not. |
| The owner merges every PR; no merge bot; auto-merge off | ADR-0012, ADR-0003 | Update PRs never merge by themselves. |
| pnpm 12 workspaces, one lockfile, catalogs; `minimumReleaseAge` and `allowBuilds` stay on; Node 26; Turborepo 2 | ADR-0006 | The bot must update catalog entries in `pnpm-workspace.yaml` and must never propose a version that pnpm refuses because it is too new. |
| Container images on a glibc Node 26 base; OpenTofu in `infra/` | ADR-0007 | Base image tags and OpenTofu providers (with `.terraform.lock.hcl`) need updates too. |
| Actions pinned by full commit SHA ("require SHA-pinned actions" with the first workflow) | ADR-0008, #37 | The bot must bump the SHA and the `# vX.Y.Z` comment together. |
| A root-file change (lockfile, root config, CI config) marks everything affected | ADR-0008 | Each update PR runs the full PR pipeline, and each merged one redeploys every deployable (a drain and room hand-off per pool). Batching matters for both minutes and live sessions. |
| Least privilege for automation; no long-lived tokens where avoidable | ADR-0012, `security-privacy.md` | A tool that needs a PAT or a third-party app with write access costs a secret or a trust decision. |
| Solo developer, agents do the work | VISION, ADR-0010 | Low setup and maintenance; well-documented, widely used tools. |

## Facts

All accessed 2026-12-06 unless marked. The source keys point to the [Sources](#sources) list.

### Dependabot (GitHub's built-in update bot)

- **Ecosystems:** `npm` (covers pnpm), `github-actions`, `docker`, `terraform`, and a separate **`opentofu`** ecosystem "maintained by the OpenTofu community" [dbot-ecosystems].
- **pnpm:** supported versions v7 through v12 [dbot-ecosystems]. A changelog entry announces support for pnpm 11 and 12 [dbot-pnpm12]. Its URL slug says 2025-01-09 but the page shows October 20, 2026. The date is unresolved; the support itself is confirmed by the docs table.
- **pnpm catalogs:** generally available since 2025-02-04. Dependabot updates catalog entries in `pnpm-workspace.yaml` with scoped updates per workspace [dbot-catalogs].
- **pnpm 12 lockfile caveat:** when `pnpm-lock.yaml` is written as two YAML documents, the **dependency graph does not detect its dependencies**. Version updates still work, but **Dependabot alerts and security updates are not created** for them. The docs call this "the default format for pnpm 12 projects that pin a pnpm version" [dbot-ecosystems]. ADR-0006's skeleton pins pnpm, so we should expect this format.
- **Grouping:** `groups` with `patterns`, `exclude-patterns`, `dependency-type`, `update-types` and `applies-to` (`version-updates` or `security-updates`). A dependency goes into the first group it matches [dbot-options]. Multi-ecosystem groups exist (one PR across ecosystems), but their setup details are **unverified**.
- **`cooldown`:** delays version updates for a set number of days after a release. `default-days` is "3 days if unset". Per-bump options (`semver-major-days`, `-minor-`, `-patch-`) exist for npm but not for Docker, GitHub Actions, Terraform or OpenTofu. **Security updates ignore cooldown** [dbot-options]. Whether Dependabot reads pnpm's own `minimumReleaseAge` is **unverified**; the docs do not mention it. We therefore set `cooldown` at least as long as pnpm's setting.
- **SHA-pinned actions:** Dependabot updates `uses: owner/action@<sha>` and the version comment on the same line [dbot-ecosystems].
- **OpenTofu:** updates modules and providers in `.tf` and `.tofu` files, and also updates `.terraform.lock.hcl` when it is present. It does **not** create security updates for OpenTofu [dbot-ecosystems]. Whether it resolves providers from `registry.opentofu.org` is **unverified**.
- **`directories`** accepts globs, so one block can cover `apps/*` Dockerfiles or `infra/envs/*` [dbot-options].
- **Cost:** Dependabot security and version updates are listed under GitHub Free [gh-pricing]. Dependabot jobs on standard GitHub-hosted runners **are free and do not use the Actions allowance** [actions-billing].
- **Setup:** version updates start when `.github/dependabot.yml` is committed to the default branch; no app and no token [dbot-version-updates].
- **Maintenance:** dependabot-core v0.407.0 was released on 30 Nov, after v0.406.0 (25 Nov) and v0.405.0 (16 Nov). The year is not shown on the page; it is most likely 2026 [dbot-core-releases].

### Dependabot alerts and security updates

- The dependency graph, Dependabot alerts, security updates and version updates are "available for all GitHub plans", for public and private repositories. No Advanced Security licence is needed to *receive* alerts; only *assigning* alerts needs GitHub Code Security or Advanced Security [gh-security-features], [dbot-alerts].
- They come from the dependency graph, so for pnpm 12's two-document lockfile **they will not cover our npm dependencies** (caveat above). They still cover what the graph does detect, for example GitHub Actions workflows (alert coverage for Actions is **unverified**). They do not cover OpenTofu.

### Renovate

- **pnpm catalogs:** extracted as `pnpm.catalog.<name>` dependency types [renovate-npm]. The first Renovate version with this support is **unverified**.
- **`minimumReleaseAge`:** Renovate waits per version and shows a `renovate/stability-days` pending check. It **reads pnpm's `minimumReleaseAge` from `pnpm-workspace.yaml`**, and `toolSettings.pnpmMinimumReleaseAgeExcludeSecurityUpdates` can add security fixes to `minimumReleaseAgeExclude` [renovate-options]. This is Renovate's clearest advantage here.
- **`config:best-practices`** turns on digest pinning for Docker and GitHub Actions, a 3-day release age for npm, weekly lockfile maintenance and the Dependency Dashboard [renovate-presets], [renovate-security].
- **GitHub Actions:** updates a pinned SHA together with its version comment [renovate-gha].
- **OpenTofu:** the `terraform` manager reads `.tf` and `.tofu` files. For OpenTofu you add `registryUrls: ["https://registry.opentofu.org"]` per datasource. It maintains `.terraform.lock.hcl` (whether this applies to OpenTofu specifically is **unverified**) [renovate-terraform].
- **Mend Renovate Community Cloud (GitHub App):** free for public and private repositories. It allows one concurrent job, schedules active repositories every 4 hours, and has a 30-minute job timeout [renovate-mend]. A free "Pioneer" plan for organisations installed before 2025 is being phased out. That comes from a search snippet only, so it is **unverified**. The app needs write access to code, pull requests and workflows of the repository; its exact permission list is **unverified**.
- **Self-hosted in Actions (`renovatebot/github-action`):** needs a classic PAT (`repo`, plus `workflow` for the Actions manager) or a GitHub App token. With `GITHUB_TOKEN`, workflows triggered by its PRs need manual approval. The upstream example runs every 15 minutes [renovate-action]. Typical run time is **unverified**; our estimate is 2–4 minutes on a small repository.
- **Maintenance:** renovate 45.16.3 was released on 2026-12-06, the third release that day [renovate-releases].

### Vulnerability scanners

- **`pnpm audit`:** queries the registry's `/-/npm/v1/security/advisories/bulk` endpoint, with advisories identified by GHSA ID. It offers `--audit-level`, `--fix` and `--ignore` [pnpm-audit]. It reads pnpm's own lockfile, so the two-document format is not a problem. No account and no cost. Whether npm plans to retire the endpoint is **unverified** (not searched).
- **OSV-Scanner:** Google, Apache-2.0, v2.7.1 released 09 Nov [osv-releases]. It supports `pnpm-lock.yaml`; whether it parses pnpm 12's two-document format is **unverified** [osv-lockfiles]. It can also scan container images (`scan image`). `google/osv-scanner-action` provides a PR workflow that reports only new findings and a scheduled full scan [osv-action]. It runs on our Actions minutes.
- **Dependency review action:** available on public repositories, and on private ones only with GitHub Code Security or Advanced Security [dep-review]. GitHub Code Security costs **$30 per active committer per month** [gh-security-plans]. **Not available to us.**

### GitHub Free: auto-merge and minutes

- Auto-merge merges "after all required reviews and status checks pass" and must be enabled in the repository settings. The button appears only on PRs that cannot be merged yet, for example under branch protection [automerge], [automerge-settings]. The docs state no plan limit (**unverified**). A private Free repository has no protected branches or rulesets: research 004 got a 403 from this repository's API, and the docs list protected branches for private repositories only under Pro [gh-plans]. So auto-merge has nothing to wait for. Either way, ADR-0003 keeps it off and ADR-0012 has the owner merge every PR.
- Actions: Free includes $12 of compute a month. The pricing page still says "2,000 CI/CD minutes". Linux 2-core x64 costs $0.006 per minute [actions-billing], [gh-pricing]. The platform charge on self-hosted runners in private repositories, announced for 2026-03-01, is postponed with no new date [actions-2026].

## Options

### Updates A: Dependabot version updates

What it is: `.github/dependabot.yml` with one block per ecosystem, grouped and scheduled.

- **Fit:**
  - Covers all four ecosystems, including OpenTofu with its lock file and pnpm catalogs.
  - Updates SHA-pinned actions and their comments.
  - `groups` gives one PR per ecosystem per run.
  - `cooldown` covers the release-age rule if set to at least pnpm's `minimumReleaseAge` (pnpm default 1,440 minutes = 1 day; Dependabot default 3 days).
  - Weaker than Renovate: no reading of pnpm's setting, no dashboard, and less flexible grouping and scheduling.
  - Security updates ignore `cooldown`, so a security PR can name a version pnpm refuses. The fix is a versioned `minimumReleaseAgeExclude` entry in that PR.
- **Setup:** one file, no app, no token, no secret.
- **Maintenance:** GitHub maintains it.
- **Monthly cost:** $0. Its own jobs do not use Actions minutes.
- **Risks:**
  - Its branches (`dependabot/npm_and_yarn/...`) and PR bodies do not follow `<type>/<N>-<slug>` or the PR template. ADR-0020 states that exception.
  - Workflows triggered by Dependabot get a read-only `GITHUB_TOKEN` and no Actions secrets. Whether the preview job's OIDC federation works for them is **unverified** (#28 checks).

### Updates B: Renovate through the Mend GitHub App

- **Fit:** the best pnpm fit. It reads `minimumReleaseAge`, has rich grouping and schedules, the Dependency Dashboard issue, OpenTofu through `registryUrls`, and Actions digests.
- **Setup:** the owner installs a third-party GitHub App with write access to code and workflows, then commits `renovate.json`.
- **Maintenance:** Mend maintains the service. The plan terms have changed before (the Pioneer phase-out), so free terms may change again.
- **Monthly cost:** $0 today.
- **Risks:** a third party (Mend) gets write access to the whole repository, including `.github/workflows/`. That conflicts with ADR-0012's least-privilege stance, and the free terms are not under our control.

### Updates C: Renovate self-hosted in GitHub Actions

- **Fit:** same features as B.
- **Setup:** a workflow, and either a fine-grained or classic PAT, or the owner's own GitHub App, stored as an Actions secret. That is an owner action and a long-lived credential with write access to workflows.
- **Maintenance:** we pin and update Renovate itself and rotate the token.
- **Monthly cost:** $0, but it uses minutes. A daily run takes about 30 × 3 ≈ 90 minutes a month (estimate); hourly runs would take far more.
- **Risks:** a write-scoped secret in Actions, and the most moving parts.

### Updates D: manual updates on a schedule

What it is: a recurring issue each week or month. An agent runs `pnpm outdated -r`, `pnpm update -r --latest` per catalog entry, bumps action SHAs, Docker tags and `tofu init -upgrade`, and opens one PR.

- **Fit:** full control and grouping by construction.
- **Setup and maintenance:** the highest effort. Each run is an AI session; it is easy to forget, and SHA bumps are tedious and error-prone by hand.
- **Monthly cost:** $0 in money; minutes equal one grouped PR.
- **Risks:** "updated automatically" (rule 4) is not really met.

### Scanning 1: Dependabot alerts

- **Fit:** free and zero-maintenance, but **blind to our npm dependencies** under pnpm 12's two-document lockfile. It still covers whatever the dependency graph detects, and it is the alert source GitHub's own UI uses.
- **Cost:** $0. An owner setting.

### Scanning 2: `pnpm audit` in CI

- **Fit:** reads our lockfile natively and uses the GHSA advisory data through the registry. It runs as one step in the existing `checks` job (when the lockfile changed) and in a weekly scheduled job, so new advisories against an unchanged lockfile are found too. npm only.
- **Cost:** $0. About 4–5 minutes a month for the weekly job (1 minute each, rounded up).
- **Risk:** depends on the npm registry endpoint staying available (**unverified**).

### Scanning 3: OSV-Scanner in CI

- **Fit:** broader advisory database, PR-diff reporting, and container image scanning. Its two-document parsing is **unverified**.
- **Cost:** $0 in money; a few minutes a month.
- **Note:** a good second scanner when images exist. Not needed on day one.

### Scanning 4: dependency review action

Requires GitHub Code Security on a private repository: $30 per committer per month. **Rejected on budget.**

## Comparison table

### Update bots

| Criterion | A. Dependabot | B. Renovate app | C. Renovate self-hosted | D. Manual |
|---|---|---|---|---|
| pnpm 12 workspaces and catalogs | ✓ (v7–v12; catalogs GA 2025-02-04) | ✓ | ✓ | ✓ (by hand) |
| Respects `minimumReleaseAge` | by configuration: `cooldown` ≥ pnpm's setting; security updates bypass it | ✓ reads `pnpm-workspace.yaml` | ✓ | ✓ (pnpm enforces) |
| Grouping: one PR per ecosystem per week | ✓ `groups` | ✓ richer | ✓ richer | ✓ |
| npm · Actions with SHA pins · Docker · OpenTofu | ✓ · ✓ · ✓ · ✓ (lock file too; OpenTofu registry unverified) | ✓ · ✓ · ✓ · ✓ via `registryUrls` | same as B | ✓ by hand |
| Bot's own CI minutes per month | 0 (free runners) | 0 (Mend's servers) | ≈ 90 for a daily run (estimate) | 0 |
| Setup | one file | install app + file | workflow + PAT or app secret | recurring issue |
| Maintenance | none | none (plan terms may change) | pin Renovate, rotate token | an AI session per run |
| New trust or secret | none (GitHub itself) | third-party app with write access | write-scoped secret | none |
| Money per month | $0 | $0 | $0 | $0 |

### Vulnerability scanning

| Criterion | Dependabot alerts | `pnpm audit` | OSV-Scanner | Dependency review |
|---|---|---|---|---|
| Sees pnpm 12 npm dependencies | ✗ (two-document lockfile) | ✓ | unverified | n/a |
| Other ecosystems | what the dependency graph sees | ✗ | images, many lockfiles | — |
| Where it runs | GitHub, no minutes | CI `checks` + weekly | CI | CI |
| Cost on private Free | $0 | $0 (~5 min/month) | $0 (minutes) | $30/committer/month (Code Security) |

## Update PR flow and merging

- **Branches:** Dependabot pushes `dependabot/<ecosystem>/<...>` branches from `main` and opens PRs into `main`. They are short-lived topic branches in ADR-0003's sense, with bot-generated names.
- **Titles:** `commit-message.prefix: chore` with `include: scope` makes titles like `chore(deps): bump the npm-minor-patch group ...`, a valid Conventional Commit. The owner's squash merge keeps it as the commit on `main`. Actions updates use `ci`.
- **Bodies:** Dependabot writes its own body. It has no template sections and no `Closes #N`, because update PRs have no issue. The ADR records this as an allowed exception to AGENTS.md's PR rules for bot PRs.
- **CI:** an update PR runs the full PR pipeline, because the lockfile or CI config is a root file. A merged update PR runs `release.yml` for every deployable on staging; it reaches production with the next Release PR (ADR-0003), with drains and hand-offs in every pool. The live-compatibility tests gate it as they gate any release.
- **Changelog:** `chore(deps)` and `ci(deps)` commits do not create a release by themselves under release-please (ADR-0003); they ship with the next one.
- **Merging without the owner:** **no.**
  - ADR-0012 (Accepted 2026-12-06) has the owner merge every PR, with no merge bot.
  - ADR-0003 keeps auto-merge off.
  - On a private Free repository auto-merge has nothing to wait for anyway (no required checks).
  - Update PRs therefore wait for the owner, who can merge the weekly group PR in one click once CI is green.
- **When CI fails on an update PR:** the owner (or an agent asked to) pushes a fix to the Dependabot branch, or closes the PR and ignores that version (`@dependabot ignore this minor version`).

## CI minutes

Per update PR, using research 004's per-job figures without mitigations, everything is affected:

- `affected` 1 + `checks` 4 + `mutation` 4 + `e2e` 8 + `preview` 6 = **23 minutes per run**.
- Assume 2 runs per PR: the first, and one after Dependabot rebases it when `main` moves.
- A merge adds the staging `release` run: **10 minutes**. Production promotion runs only with the next Release PR (ADR-0003), shared with other changes, so it is not counted here.

| Cadence (decided below) | Update PRs per month | PR runs | Minutes |
|---|---|---|---|
| **Proposed:** npm minor and patch weekly (≈ 4.3), npm major weekly when any exist (≈ 1), Actions, Docker and OpenTofu monthly (3) | ≈ 8 | 16 × 23 = 368 | + 8 × 10 = 80 → **≈ 450** |
| Everything monthly | ≈ 4 | 8 × 23 = 184 | + 4 × 10 = 40 → **≈ 225** |
| Weekly `pnpm audit` scheduled job | 4 | — | **≈ 4** |
| Dependabot's own jobs | — | — | **0** |

**Total against the allowance.** ADR-0008's active month (1,450–1,700) plus ≈ 455 comes to **≈ 1,905–2,155 minutes**, which is 95–108 % of 2,000. With monthly cadence everywhere it is ≈ 1,680–1,930 (84–96 %).

- This is a worst case: an *active* code month, every job running on every update PR, and no Turborepo cache hits.
- During Phase B the code-PR volume is lower and there is headroom.
- When the monthly look (ADR-0013) shows usage near the limit, the levers are fewer update PRs (monthly cadence, tighter groups) and then ADR-0011's rule (public repository, or GitHub Pro: $18 of compute ≈ 3,000 minutes, about $4/month per ADR-0008).
- CI on update PRs is not trimmed.

## Recommendation

1. **Updates: Dependabot version updates (A).** It covers all four ecosystems, including pnpm 12 catalogs, SHA-pinned actions and the OpenTofu lock file. It costs no money and no minutes for its own jobs, and needs no app, no token and no secret.
   - Renovate's real advantages are reading pnpm's `minimumReleaseAge` and richer grouping. They do not outweigh giving a third party write access to the repository (B), or keeping a write-scoped token in Actions secrets (C), under ADR-0012's least-privilege model. `cooldown` covers release age if it is set at least as long as pnpm's setting.
   - This **reverses the issue's starting hypothesis** (Renovate). That hypothesis predates Dependabot's catalog support, pnpm 12 support, `cooldown` and the `opentofu` ecosystem.
2. **Scanning: `pnpm audit` in CI as the npm scanner, plus Dependabot alerts.**
   - `pnpm audit --audit-level=high` runs in the `checks` job when `pnpm-lock.yaml` changed, and in a weekly scheduled job. A failing scheduled run emails the owner.
   - Dependabot alerts are switched on for everything the dependency graph does see (owner action, $0).
   - Dependabot security updates are switched on with #28. They only work for npm if the lockfile is single-document.
   - OSV-Scanner is the follow-up when container images exist (image scanning), or if the npm audit endpoint goes away.
   - Dependency review action: rejected, because it needs paid Code Security.
3. **Cadence:** npm minor and patch in one weekly group PR; npm majors in a second weekly group; Actions, Docker and OpenTofu monthly, one group each. `cooldown` 3 days, 7 for majors.
4. **Owner merges** every update PR (ADR-0012). No auto-merge.
5. **Commit the config in #28**, when `package.json`, the lockfile, Dockerfiles and `infra/` exist. Exception: the `github-actions` block is useful as soon as #37 adds the first workflow, so #37 (or the first PR after it) may commit a `dependabot.yml` with only that block.

### Draft `.github/dependabot.yml`

To be committed in #28 (and the `github-actions` block possibly with #37). Paths assume ADR-0007's layout and are checked by #28.

```yaml
# Dependency updates (ADR-0020). Dependabot jobs do not use Actions minutes.
# cooldown must stay >= pnpm's minimumReleaseAge (pnpm default: 1 day).
version: 2
updates:
  - package-ecosystem: npm            # pnpm 12 workspaces and catalogs
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "06:00"
      timezone: Europe/Kyiv
    cooldown:
      default-days: 3
      semver-major-days: 7
    open-pull-requests-limit: 5
    commit-message:
      prefix: chore
      include: scope                  # → "chore(deps): ..." / "chore(deps-dev): ..."
    groups:
      npm-minor-patch:
        applies-to: version-updates
        update-types: [minor, patch]
        patterns: ["*"]
      npm-major:
        applies-to: version-updates
        update-types: [major]
        patterns: ["*"]
      npm-security:
        applies-to: security-updates
        patterns: ["*"]

  - package-ecosystem: github-actions # updates the SHA and the "# vX.Y.Z" comment
    directory: /
    schedule:
      interval: monthly
      timezone: Europe/Kyiv
    cooldown:
      default-days: 7
    commit-message:
      prefix: ci
      include: scope
    groups:
      github-actions:
        patterns: ["*"]

  - package-ecosystem: docker         # glibc Node 26 base images (ADR-0007)
    directories: ["/apps/*"]
    schedule:
      interval: monthly
      timezone: Europe/Kyiv
    cooldown:
      default-days: 7
    commit-message:
      prefix: chore
      include: scope
    groups:
      docker:
        patterns: ["*"]

  - package-ecosystem: opentofu       # providers, modules and .terraform.lock.hcl
    directories: ["/infra/bootstrap", "/infra/envs/*", "/infra/modules/*"]
    schedule:
      interval: monthly
      timezone: Europe/Kyiv
    cooldown:
      default-days: 7
    commit-message:
      prefix: chore
      include: scope
    groups:
      opentofu:
        patterns: ["*"]
```

`pnpm audit` step for `ci.yml` (#28), plus a weekly `schedule:` trigger:

```yaml
- name: Audit dependencies
  if: needs.affected.outputs.lockfile_changed == 'true' || github.event_name == 'schedule'
  run: pnpm audit --audit-level=high
```

## Open questions for the owner

1. **Update bot:** Dependabot (recommended: $0, no third-party access, no token), the Renovate app (better pnpm fit, but Mend gets write access), or self-hosted Renovate (needs a write-scoped token in Actions secrets)?
2. **Cadence:** npm weekly with Actions, Docker and OpenTofu monthly (recommended, ≈ 450 minutes a month), or everything monthly (≈ 225 minutes; slower fixes for non-security bugs)? Security updates are immediate either way.
3. **Severity that fails `pnpm audit`:** `high` (recommended; fewer false alarms) or `moderate`?

## Sources

All accessed 2026-12-06.

- [dbot-ecosystems]: Dependabot supported ecosystems and repositories: https://docs.github.com/en/code-security/dependabot/ecosystems-supported-by-dependabot/supported-ecosystems-and-repositories ; https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories
- [dbot-options]: Dependabot options reference (`groups`, `cooldown`, `directories`): https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference
- [dbot-version-updates]: About Dependabot version updates: https://docs.github.com/en/code-security/dependabot/dependabot-version-updates/about-dependabot-version-updates
- [dbot-catalogs]: Changelog, Dependabot supports pnpm workspace catalogs (GA), 2025-02-04: https://blog.github.com/changelog/2025-02-04-dependabot-now-supports-pnpm-workspace-catalogs-ga/
- [dbot-pnpm12]: Changelog, Dependabot supports npm 12, pnpm 11 and 12, Bun 1.4: https://blog.github.com/changelog/2025-01-09-dependabot-now-supports-npm-12-pnpm-11-and-12-and-bun-1-4/
- [dbot-alerts]: About Dependabot alerts: https://docs.github.com/en/code-security/dependabot/dependabot-alerts/about-dependabot-alerts
- [dbot-core-releases]: dependabot-core releases: https://github.com/dependabot/dependabot-core/releases
- [gh-security-features]: GitHub security features: https://docs.github.com/en/code-security/getting-started/github-security-features
- [gh-security-plans]: GitHub security plans and prices: https://github.com/security/plans
- [gh-pricing]: GitHub pricing: https://github.com/pricing
- [gh-plans]: GitHub's plans: https://docs.github.com/en/get-started/learning-about-github/githubs-plans
- [dep-review]: About dependency review: https://docs.github.com/en/code-security/concepts/supply-chain-security/about-dependency-review
- [automerge]: Automatically merging a pull request: https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request
- [automerge-settings]: Managing auto-merge for pull requests: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-auto-merge-for-pull-requests-in-your-repository
- [actions-billing]: GitHub Actions billing (included usage, per-minute prices, Dependabot free on standard runners): https://docs.github.com/en/billing/concepts/product-billing/github-actions
- [actions-2026]: Changelog, simpler pricing for GitHub Actions, 2025-12-16: https://blog.github.com/changelog/2025-12-16-coming-soon-simpler-pricing-and-a-better-experience-for-github-actions/
- [renovate-npm]: Renovate npm manager: https://docs.renovatebot.com/modules/manager/npm/
- [renovate-options]: Renovate configuration options (`minimumReleaseAge`, `toolSettings`): https://docs.renovatebot.com/configuration-options/
- [renovate-presets]: Renovate config presets (`config:best-practices`): https://docs.renovatebot.com/presets-config/
- [renovate-security]: Renovate security presets: https://docs.renovatebot.com/presets-security/
- [renovate-gha]: Renovate github-actions manager: https://docs.renovatebot.com/modules/manager/github-actions/
- [renovate-terraform]: Renovate terraform manager (OpenTofu `registryUrls`): https://docs.renovatebot.com/modules/manager/terraform/
- [renovate-mend]: Mend-hosted Renovate overview: https://docs.renovatebot.com/mend-hosted/overview/
- [renovate-action]: renovatebot/github-action: https://github.com/renovatebot/github-action
- [renovate-releases]: Renovate releases: https://github.com/renovatebot/renovate/releases
- [pnpm-audit]: `pnpm audit`: https://pnpm.io/cli/audit
- [pnpm-settings]: pnpm `minimumReleaseAge` (minutes, default 1440) and `minimumReleaseAgeExclude`: https://pnpm.io/settings/dependency-resolution
- [pnpm-catalogs]: pnpm catalogs: https://pnpm.io/catalogs
- [osv-lockfiles]: OSV-Scanner supported lockfiles: https://google.github.io/osv-scanner/supported-languages-and-lockfiles/
- [osv-releases]: OSV-Scanner releases: https://github.com/google/osv-scanner/releases
- [osv-action]: google/osv-scanner-action: https://github.com/google/osv-scanner-action
- [dep-review-releases]: dependency-review-action releases: https://github.com/actions/dependency-review-action/releases
