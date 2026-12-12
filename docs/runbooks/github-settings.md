# GitHub settings

The settings of `github.com/AndriiZakopets/pet-game` and of the owner's account that matter for security and the git workflow. They live only in GitHub's web UI, so this file records the expected value of each and a read-only command that shows it. Issue [#33](https://github.com/AndriiZakopets/pet-game/issues/33).

- **Plan:** GitHub Free, personal account, public repository since 2026-12-11 (owner, [#216](https://github.com/AndriiZakopets/pet-game/issues/216); private before, ADR-0008).
- **Last audit:** 2026-12-12 ([#231](https://github.com/AndriiZakopets/pet-game/issues/231)), read-only, after the owner's guided settings session: every row below matched. The account rows, which no API shows, were confirmed by the owner with screenshots. The previous audit was 2026-12-11 ([#216](https://github.com/AndriiZakopets/pet-game/issues/216)), when the repository went public.
- **Who changes settings:** the owner only. Agents run the audit and propose changes in an issue labelled `owner-action`; they never send `PUT`, `PATCH`, `POST` or `DELETE` to settings endpoints and never run `gh repo edit`.

## Audit

Read-only (`gh api` GET calls only). Paste into Git Bash with `gh` logged in; each line should match the "Expected" column. Run it before a PR that touches workflows or settings (review-only: nothing enforces it).

```sh
R=repos/AndriiZakopets/pet-game; a() { printf '%-18s ' "$1"; shift; gh api "$@" 2>&1 | tr -d '\r\n' | sed -E 's/^\{"message":"([^"]*)".*/ERROR: \1/' | cut -c1-200; }
a general           "$R" --jq '{visibility, allow_forking, has_wiki, has_projects, has_discussions}'
a sec-analysis      "$R" --jq '.security_and_analysis'
a merge-methods     "$R" --jq '{allow_squash_merge, allow_merge_commit, allow_rebase_merge}'
a squash-message    "$R" --jq '{squash_merge_commit_title, squash_merge_commit_message}'
a branches          "$R" --jq '{delete_branch_on_merge, allow_auto_merge, allow_update_branch}'
a protection        "$R/branches/main/protection"
a rulesets          "$R/rulesets"
a actions           "$R/actions/permissions"
a actions-selected  "$R/actions/permissions/selected-actions"
a token             "$R/actions/permissions/workflow"
a retention         "$R/actions/permissions/artifact-and-log-retention"
a fork-pr-approval  "$R/actions/permissions/fork-pr-contributor-approval"
a actions-access    "$R/actions/permissions/access"
a dependency-graph  "$R/dependency-graph/sbom" --jq '.sbom.packages | length'
a dependabot-alerts "$R/vulnerability-alerts"
a dependabot-fixes  "$R/automated-security-fixes"
a secret-scanning   "$R/secret-scanning/alerts" --jq length
a code-scanning     "$R/code-scanning/alerts" --jq length
a private-vuln-rep  "$R/private-vulnerability-reporting"
a collaborators     "$R/collaborators" --jq '[.[] | "\(.login):\(.role_name)"]'
a invitations       "$R/invitations" --jq length
a deploy-keys       "$R/keys" --jq length
a webhooks          "$R/hooks" --jq length
a environments      "$R/environments" --jq .total_count
a actions-secrets   "$R/actions/secrets" --jq .total_count
a actions-variables "$R/actions/variables" --jq .total_count
a dependabot-secret "$R/dependabot/secrets" --jq .total_count
a runners           "$R/actions/runners" --jq .total_count
a pages             "$R/pages" --jq .html_url
```

## Expected values

"Read" is the audit line. Click paths start at the repository's **Settings** unless they say "account".

| Setting | Expected | Decided by | Read |
|---|---|---|---|
| Visibility | `public` | owner, 2026-12-11 ([#216](https://github.com/AndriiZakopets/pet-game/issues/216)); ADR-0008 | `general` |
| Allow forking | `true`; anyone can fork a public repository (it cannot be turned off) | — | `general` |
| Wiki, Discussions / Issues, Projects | off / on | ADR-0009 | `general` |
| Merge methods (General → Pull Requests) | squash only; title `PR_TITLE`, message `PR_BODY` | ADR-0003 | `merge-methods`, `squash-message` |
| Delete head branches / auto-merge / update-branch suggestion | on / off (offered since the repository is public; agents merge after the review loop, ADR-0021) / off | ADR-0008, ADR-0003 | `branches` |
| Branch protection, rulesets, CODEOWNERS | no classic branch protection (audit prints `ERROR: Branch not protected`); ruleset `main`, active, on the default branch, no bypass: restrict deletions, block force pushes, require linear history, require a pull request (0 approvals, squash only); no required status checks (a check skipped by `if:` would block merges; the release gate and the merge checklist enforce green CI); `.githooks/` guard `main` locally too; no CODEOWNERS file | owner, 2026-12-12 ([#231](https://github.com/AndriiZakopets/pet-game/issues/231)); ADR-0008, ADR-0003 → Protection | `protection`, `rulesets` |
| Actions permissions (Actions → General) | `selected`: actions by GitHub only, Marketplace verified creators off, allow list starts empty | #33 | `actions`, `actions-selected` |
| Require full-length commit SHA pinning | on | ADR-0008 (applied early, before #37's first workflow) | `actions` |
| Allow list entries | none: `ci.yml`, `audit.yml` and `release.yml` (#37, #28, #141) use only GitHub's own `actions/checkout`, `actions/setup-node`, `actions/cache` and `actions/upload-artifact` plus the repository's composite actions in `.github/actions/` (`gcp-auth` instead of a third-party Google auth action), install pnpm with `npm`, run release-please and firebase-tools through `npx` at exact versions, and run lychee, gitleaks and OpenTofu as checksum-verified binaries; a later workflow PR that needs a third-party action asks the owner to add it | #37, #28, #141 | `actions-selected` |
| Default `GITHUB_TOKEN` | `read` | ADR-0008 | `token` |
| Allow Actions to create and approve PRs | on: release-please opens the Release PR with the default token (ADR-0003) | owner, 2026-12-07; turned on by the owner 2026-12-10 (#141) | `token` |
| Fork PR workflows | approval required for all outside contributors (`all_external_contributors`; owner, 2026-12-12, [#231](https://github.com/AndriiZakopets/pet-game/issues/231)). A fork PR gets a read-only token, no secrets and no OIDC token, and every job with deploy credentials skips it (`scripts/checks/fork-guard.ts`) | #33, [#216](https://github.com/AndriiZakopets/pet-game/issues/216) | `fork-pr-approval` |
| Access from other repositories | not applicable to a public repository (audit prints `ERROR: Access policy only applies to internal and private repositories.`) | #33 | `actions-access` |
| Retention (checks, runs, statuses, artifacts, logs) | 90 days; heavy artifacts get a short `retention-days` in the workflow | owner, 2026-12-07 | `retention` |
| Dependency graph (Security and quality → Advanced Security) | on | #34 | `dependency-graph` (package count) |
| Dependabot alerts, security updates | off: declined by the owner (email noise); `pnpm audit` in CI covers it (audit prints `ERROR: Vulnerability alerts are disabled.`) | owner, 2026-12-07; ADR-0020 (#34) | `dependabot-alerts`, `dependabot-fixes` |
| Secret scanning, push protection | on (audit: `sec-analysis` shows both `enabled`, `secret-scanning` prints the open alert count, 0 on 2026-12-12); non-provider patterns off; gitleaks stays in the hooks and CI (#32, #37) | owner, 2026-12-12 ([#231](https://github.com/AndriiZakopets/pet-game/issues/231)); #32, #37 | `sec-analysis`, `secret-scanning` |
| Code scanning, private vulnerability reporting | code scanning off (`ERROR: no analysis found`): oxlint and the type checks cover the code; private vulnerability reporting on (`{"enabled":true}`) | owner, 2026-12-12 ([#231](https://github.com/AndriiZakopets/pet-game/issues/231)); #32 | `code-scanning`, `private-vuln-rep` |
| Collaborators | owner only | ADR-0008 | `collaborators`, `invitations` |
| Deploy keys, webhooks, environments, runners, Pages | none (Pages: audit prints `ERROR: Not Found`) | ADR-0008 | `deploy-keys`, `webhooks`, `environments`, `runners`, `pages` |
| Actions and Dependabot secrets, variables | none until the owner's bootstrap; then 5 variables (`GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOY_RELEASE_SA`, `GCP_DEPLOY_PREVIEW_SA`, `GCP_PROD_PROJECT_ID`, `GCP_NONPROD_PROJECT_ID`) and 1 secret (`TOFU_STATE_PASSPHRASE`), set in [`infra-bootstrap.md`](infra-bootstrap.md) step 8; never cloud keys (workload identity federation); no Dependabot secrets: a Dependabot PR that touches `infra/` gets no `tofu plan` (ci.yml skips it with a warning) and is planned only by `release.yml` after the merge, which fails closed if the plan breaks; giving Dependabot the state passphrase would put it in reach of the updated dependency's code (owner, 2026-12-12, [#191](https://github.com/AndriiZakopets/pet-game/issues/191)) | ADR-0008, #140, #191 | `actions-secrets`, `actions-variables`, `dependabot-secret` |
| Account: two-factor authentication | on (owner, 2026-12-07) | owner | not readable; account → **Settings → Password and authentication** |
| Account: installed GitHub Apps, authorized OAuth apps | no GitHub Apps; OAuth apps: GitHub CLI (agents' and the owner's `gh` login, ADR-0022) and Visual Studio Code (the owner's editor) only; unused ones revoked on 2026-12-12 (Git Credential Manager, Snyk Login) | owner, 2026-12-07; 2026-12-12 ([#231](https://github.com/AndriiZakopets/pet-game/issues/231)) | not readable; account → **Settings → Integrations → Applications** |
| Account: budgets | $0 with "stop usage" for Actions, Codespaces, Git LFS, Packages and all AI credit SKUs (owner, 2026-12-07); free included usage still runs | ADR-0008 | not readable; account → **Settings → Billing and licensing → Budgets and alerts** |
| Account: email privacy | "Keep my email addresses private" and "Block command line pushes that expose my email" on; commits use the `users.noreply.github.com` address, which the `pre-commit` hook enforces | owner, 2026-12-12 ([#231](https://github.com/AndriiZakopets/pet-game/issues/231), [#239](https://github.com/AndriiZakopets/pet-game/issues/239)) | not readable; account → **Settings → Emails** |
| Account: tokens | agents use the owner's `gh` login (GitHub CLI OAuth token); no agent token is created; the owner deletes any token they do not recognise (owner, 2026-12-07; ADR-0022) | owner, ADR-0022 | not readable; account → **Settings → Developer settings → Personal access tokens** |

## Plan availability

Read 2026-12-07 for the private repository on docs.github.com and in the docs' own source (`github/docs`, `data/reusables/gated-features/<name>.md`, the "Who can use this feature" text). Since 2026-12-11 the repository is public ([#216](https://github.com/AndriiZakopets/pet-game/issues/216)): the "Here" column says what that changed, as the audit of that day shows (every feature below answered it, with an error only where it is off).

| Feature | Here | Source |
|---|---|---|
| Dependency graph, Dependabot alerts and updates | yes (graph "Not enabled by default") | [dependency graph](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/about-the-dependency-graph), [Dependabot alerts](https://docs.github.com/en/code-security/dependabot/dependabot-alerts/configuring-dependabot-alerts); `dependency-graph.md`, `dependabot-alerts.md`, `dependabot-security-updates.md` |
| Auto-merge, code owners, protected branches, rulesets | yes since public (private ones need Pro or higher) | [auto-merge](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-auto-merge-for-pull-requests-in-your-repository), [code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners), [rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets); `auto-merge.md`, `code-owners.md`, `protected-branches.md`, `repo-rules.md` |
| Secret scanning, push protection | yes since public, free (for the private repository it was not purchasable: user-owned repositories only on Enterprise Cloud with Managed Users; Secret Protection, $19 per committer per month, is for organisations on Team or Enterprise) | [secret scanning](https://docs.github.com/en/code-security/secret-scanning/introduction/about-secret-scanning), [security plans](https://github.com/security/plans); `secret-scanning.md`, `secret-protection.md` |
| Code scanning | yes since public (private: organisations with Code Security) | [GitHub Advanced Security](https://docs.github.com/en/get-started/learning-about-github/about-github-advanced-security); `code-scanning.md` |
| Private vulnerability reporting | yes since public (public repositories only) | [private reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability); `private-vulnerability-reporting.md` |
| Forking policy | organisation-owned private repositories only; a public repository can always be forked | [forking policy](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/managing-the-forking-policy-for-your-repository), [access after removing a collaborator](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/permission-levels-for-a-personal-account-repository#access-after-removing-a-collaborator) |
| Environment secrets, deployment branches | yes since public (private: Pro or higher); not used, workload identity federation binds credentials to the workflow instead (ADR-0007) | [environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments); `environments.md` |
| Actions settings above; retention 1–400 days, covering runs, checks and statuses since 2026-10-01 | yes | [Actions settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository); `data/reusables/actions/about-artifact-log-retention.md` |

## Public repository: owner items

The repository went public on 2026-12-11 ([#216](https://github.com/AndriiZakopets/pet-game/issues/216)), which made these settings free. **Done** in the owner's guided session on 2026-12-12 ([#231](https://github.com/AndriiZakopets/pet-game/issues/231)): items 1–4 and 6 are set as recommended below (the rows above record them); item 5 needs nothing on GitHub. The recommendations, kept as the record of why:

1. **A ruleset on `main`** (Settings → Rules → Rulesets → New branch ruleset, target the default branch): require a pull request (0 approvals: the owner merges agents' PRs, ADR-0021), require linear history, block force pushes and deletion, as ADR-0003 → Protection lists. Required status checks: only if the owner wants GitHub to enforce green CI; the release gate and the merge checklist already do, and a required check that is skipped by `if:` blocks a merge, so leave it out at first. Bypass: none, or the owner only.
2. **Secret scanning and push protection** (Settings → Advanced Security): both on. Free, no maintenance; gitleaks stays in the hooks and CI.
3. **Fork PR approval** (Settings → Actions → General → "Approval for running fork pull request workflows from contributors"): "Require approval for all external contributors", so no fork code runs on Actions before the owner looks at it. The fork guard keeps credentials away either way; this keeps runners and logs away too.
4. **Private vulnerability reporting** (Settings → Advanced Security): on, so a finder can report privately. Code scanning (CodeQL default setup): optional; recommended off for now, oxlint and the type checks cover the code, and it adds alert triage.
5. **A license** (ADR-0023, amended 2026-12-12): decided, proprietary and all rights reserved; the root `LICENSE` says so and others may only view and fork the repository on GitHub ([#238](https://github.com/AndriiZakopets/pet-game/issues/238)). Nothing to set on GitHub; a later change to an open license is an ADR-0023 revision.
6. **Commit email** (account → Settings → Emails): commits made before 2026-12-11 carry a work address in their author and committer fields, now public. Rewriting public history is not worth it (decided 2026-12-12, [#239](https://github.com/AndriiZakopets/pet-game/issues/239)): the old pull requests keep their commits under `refs/pull/*` that a force push cannot change, and every SHA, tag and release record would change. Recommended: "Keep my email addresses private" and "Block command line pushes that expose my email" on. New commits use the `users.noreply.github.com` address (README → Setup), which the `pre-commit` hook enforces.
