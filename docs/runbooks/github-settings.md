# GitHub settings

The settings of `github.com/AndriiZakopets/pet-game` and of the owner's account that matter for security and the git workflow. They live only in GitHub's web UI, so this file records the expected value of each and a read-only command that shows it. Issue [#33](https://github.com/AndriiZakopets/pet-game/issues/33).

- **Plan:** GitHub Free, personal account, private repository (ADR-0008).
- **Last audit:** 2026-12-07, after the owner applied the baseline. Every row below matched.
- **Who changes settings:** the owner only. Agents run the audit and propose changes in an issue labelled `owner-action`; they never send `PUT`, `PATCH`, `POST` or `DELETE` to settings endpoints and never run `gh repo edit`.

## Audit

Read-only (`gh api` GET calls only). Paste into Git Bash with `gh` logged in; each line should match the "Expected" column. Run it before a PR that touches workflows or settings (review-only: nothing enforces it).

```sh
R=repos/AndriiZakopets/pet-game; a() { printf '%-18s ' "$1"; shift; gh api "$@" 2>&1 | tr -d '\r\n' | sed -E 's/^\{"message":"([^"]*)".*/ERROR: \1/' | cut -c1-200; }
a general           "$R" --jq '{visibility, allow_forking, has_wiki, has_projects, has_discussions}'
a merge-methods     "$R" --jq '{allow_squash_merge, allow_merge_commit, allow_rebase_merge}'
a squash-message    "$R" --jq '{squash_merge_commit_title, squash_merge_commit_message}'
a branches          "$R" --jq '{delete_branch_on_merge, allow_auto_merge, allow_update_branch}'
a protection        "$R/branches/main/protection"
a rulesets          "$R/rulesets"
a actions           "$R/actions/permissions"
a actions-selected  "$R/actions/permissions/selected-actions"
a token             "$R/actions/permissions/workflow"
a retention         "$R/actions/permissions/artifact-and-log-retention"
a fork-pr-private   "$R/actions/permissions/fork-pr-workflows-private-repos"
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
| Visibility | `private` | ADR-0008 | `general` |
| Allow forking | API shows `true`; no effect on a personal account (only collaborators can fork; removing one deletes their private fork) | — | `general` |
| Wiki, Discussions / Issues, Projects | off / on | ADR-0009 | `general` |
| Merge methods (General → Pull Requests) | squash only; title `PR_TITLE`, message `PR_BODY` | ADR-0003 | `merge-methods`, `squash-message` |
| Delete head branches / auto-merge / update-branch suggestion | on / off (not on this plan) / off | ADR-0008, ADR-0003 | `branches` |
| Branch protection, rulesets, CODEOWNERS | not on this plan (`403`); `main` is guarded by `.githooks/`; no CODEOWNERS file | ADR-0008 | `protection`, `rulesets` |
| Actions permissions (Actions → General) | `selected`: actions by GitHub only, Marketplace verified creators off, allow list starts empty | #33 | `actions`, `actions-selected` |
| Require full-length commit SHA pinning | on | ADR-0008 (applied early, before #37's first workflow) | `actions` |
| Allow list entries | none: `ci.yml`, `audit.yml` and `release.yml` (#37, #28, #141) use only GitHub's own `actions/checkout`, `actions/setup-node`, `actions/cache` and `actions/upload-artifact` plus the repository's composite actions in `.github/actions/` (`gcp-auth` instead of a third-party Google auth action), install pnpm with `npm`, run release-please and firebase-tools through `npx` at exact versions, and run lychee, gitleaks and OpenTofu as checksum-verified binaries; a later workflow PR that needs a third-party action asks the owner to add it | #37, #28, #141 | `actions-selected` |
| Default `GITHUB_TOKEN` | `read` | ADR-0008 | `token` |
| Allow Actions to create and approve PRs | on: release-please opens the Release PR with the default token (ADR-0003) | owner, 2026-12-07; turned on by the owner 2026-12-10 (#141) | `token` |
| Fork PR workflows, access from other repositories | all off, `none` | #33 | `fork-pr-private`, `actions-access` |
| Retention (checks, runs, statuses, artifacts, logs) | 90 days; heavy artifacts get a short `retention-days` in the workflow | owner, 2026-12-07 | `retention` |
| Dependency graph (Security and quality → Advanced Security) | on | #34 | `dependency-graph` (package count) |
| Dependabot alerts, security updates | off: declined by the owner (email noise); `pnpm audit` in CI covers it (audit prints `ERROR: Vulnerability alerts are disabled.`) | owner, 2026-12-07; ADR-0020 (#34) | `dependabot-alerts`, `dependabot-fixes` |
| Secret scanning, code scanning, private vulnerability reporting | not on this plan; gitleaks in hooks and CI instead (#32, #37) (audit prints `ERROR: …` for all three) | #32, #37 | `secret-scanning`, `code-scanning`, `private-vuln-rep` |
| Collaborators | owner only | ADR-0008 | `collaborators`, `invitations` |
| Deploy keys, webhooks, environments, runners, Pages | none (Pages: audit prints `ERROR: Not Found`) | ADR-0008 | `deploy-keys`, `webhooks`, `environments`, `runners`, `pages` |
| Actions and Dependabot secrets, variables | none until the owner's bootstrap; then 5 variables (`GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOY_RELEASE_SA`, `GCP_DEPLOY_PREVIEW_SA`, `GCP_PROD_PROJECT_ID`, `GCP_NONPROD_PROJECT_ID`) and 1 secret (`TOFU_STATE_PASSPHRASE`), set in [`infra-bootstrap.md`](infra-bootstrap.md) step 8; never cloud keys (workload identity federation); no Dependabot secrets | ADR-0008, #140 | `actions-secrets`, `actions-variables`, `dependabot-secret` |
| Account: two-factor authentication | on (owner, 2026-12-07) | owner | not readable; account → **Settings → Password and authentication** |
| Account: installed GitHub Apps, authorized OAuth apps | none (owner, 2026-12-07) | owner | not readable; account → **Settings → Integrations → Applications** |
| Account: budgets | $0 with "stop usage" for Actions, Codespaces, Git LFS, Packages and all AI credit SKUs (owner, 2026-12-07); free included usage still runs | ADR-0008 | not readable; account → **Settings → Billing and licensing → Budgets and alerts** |
| Account: tokens | agents use the owner's `gh` login (GitHub CLI OAuth token); no agent token is created; the owner deletes any token they do not recognise (owner, 2026-12-07; ADR-0022) | owner, ADR-0022 | not readable; account → **Settings → Developer settings → Personal access tokens** |

## Plan availability

Private repository, personal account, GitHub Free. Read 2026-12-07 on docs.github.com and in the docs' own source (`github/docs`, `data/reusables/gated-features/<name>.md`, the "Who can use this feature" text).

| Feature | Here | Source |
|---|---|---|
| Dependency graph, Dependabot alerts and updates | yes (graph "Not enabled by default") | [dependency graph](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/about-the-dependency-graph), [Dependabot alerts](https://docs.github.com/en/code-security/dependabot/dependabot-alerts/configuring-dependabot-alerts); `dependency-graph.md`, `dependabot-alerts.md`, `dependabot-security-updates.md` |
| Auto-merge, code owners, protected branches, rulesets | no: public repositories on Free, private ones need Pro or higher | [auto-merge](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-auto-merge-for-pull-requests-in-your-repository), [code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners), [rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets); `auto-merge.md`, `code-owners.md`, `protected-branches.md`, `repo-rules.md` |
| Secret scanning, push protection | no, and not purchasable: user-owned repositories only on Enterprise Cloud with Managed Users; Secret Protection ($19 per committer per month) is for organisations on Team or Enterprise | [secret scanning](https://docs.github.com/en/code-security/secret-scanning/introduction/about-secret-scanning), [security plans](https://github.com/security/plans); `secret-scanning.md`, `secret-protection.md` |
| Code scanning | no (public, or organisations with Code Security) | [GitHub Advanced Security](https://docs.github.com/en/get-started/learning-about-github/about-github-advanced-security); `code-scanning.md` |
| Private vulnerability reporting | no (public repositories only) | [private reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability); `private-vulnerability-reporting.md` |
| Forking policy | organisation-owned private repositories only; personal: forks deleted when a collaborator is removed | [forking policy](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/managing-the-forking-policy-for-your-repository), [access after removing a collaborator](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/permission-levels-for-a-personal-account-repository#access-after-removing-a-collaborator) |
| Environment secrets, deployment branches | no (Pro or higher) | [environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments); `environments.md` |
| Actions settings above; retention 1–400 days, covering runs, checks and statuses since 2026-10-01 | yes | [Actions settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository); `data/reusables/actions/about-artifact-log-retention.md` |
