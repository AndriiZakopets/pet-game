# GitHub settings

The settings of `github.com/AndriiZakopets/pet-game` and of the owner's account that matter for security and the git workflow. They live only in GitHub's web UI, so this file records them: the current value, the wanted value, who owns the decision, and the read-only command that shows it. Issue [#33](https://github.com/AndriiZakopets/pet-game/issues/33).

- **Last audit:** 2026-12-07, with the owner's `gh` login (GitHub CLI OAuth app; scopes `gist`, `project`, `read:org`, `repo`, `workflow`).
- **Plan:** GitHub Free, personal account, private repository (ADR-0008).
- **Who changes settings:** the owner only. Agents run the read-only audit and propose changes; they never send `PUT`, `PATCH`, `POST` or `DELETE` to settings endpoints and never run `gh repo edit`. The write commands below are for the owner's reference.

## Audit

One command, read-only (`gh api` GET calls only). Run it in Git Bash or any POSIX shell with `gh` logged in:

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
a workflows         "$R/actions/workflows" --jq .total_count
a dependency-graph  "$R/dependency-graph/sbom" --jq '.sbom.packages | length'
a dependabot-alerts "$R/vulnerability-alerts"
a dependabot-fixes  "$R/automated-security-fixes"
a secret-scanning   "$R/secret-scanning/alerts" --jq length
a code-scanning     "$R/code-scanning/alerts" --jq length
a private-vuln-rep  "$R/private-vulnerability-reporting"
a immutable-release "$R/immutable-releases"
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
a owner-2fa         user --jq 'if .two_factor_authentication == null then "not readable (token lacks the user scope)" else .two_factor_authentication end'
```

It prints one line per label. Compare each line with the "Current" column below; an `ERROR:` line is expected where the tables say so. Counts of secrets and variables show names never, values never.

**When to run it:** before a PR that touches workflows or settings, and after the owner applies an owner action (review-only: no check enforces it yet). **On drift:** update "Current" here in a PR; if the change was not intended, open an issue labelled `owner-action`.

## Settings

"Current" is the value read on 2026-12-07. A row whose wanted value differs points to an owner action (next section). "Read" names the audit line (`a <label>`, after the audit's first line has defined `R` and `a`) or a full command.

### General and pull requests

Click path: repository → **Settings → General**.

| Setting | Current | Wanted | Decision owner | Read |
|---|---|---|---|---|
| Visibility | `private` | `private` | ADR-0008 | `a general` (`.visibility`) |
| Allow forking | `true` (the API returns the field, but GitHub documents the setting only for organisation-owned private repositories) | n/a on a personal account: only collaborators can fork, and removing a collaborator deletes their private fork | #33 | `a general` (`.allow_forking`) |
| Wiki, Discussions | off, off | off, off (docs live in the repository) | #33 | `a general` |
| Issues, Projects | on, on | on, on | ADR-0009 | `gh api $R --jq '{has_issues, has_projects}'` |
| Allow squash merging | `true` | `true` | ADR-0003 | `a merge-methods` |
| Allow merge commits | `true` | `false` | ADR-0003 → action 1 | `a merge-methods` |
| Allow rebase merging | `true` | `false` | ADR-0003 → action 1 | `a merge-methods` |
| Squash commit message | `COMMIT_OR_PR_TITLE` / `COMMIT_MESSAGES` (GitHub's default) | `PR_TITLE` / `PR_BODY` ("Pull request title and description") | ADR-0003 → action 1 | `a squash-message` |
| Automatically delete head branches | `true` | `true` | ADR-0008, ADR-0003 | `a branches` |
| Allow auto-merge | `false` | `false`; not available on private Free anyway | ADR-0003 | `a branches` |
| Always suggest updating PR branches | `false` | `false` (agents rebase, `docs/git-workflow.md`) | #33 | `a branches` |
| Protected branches, rulesets | not available (`403 Upgrade to GitHub Pro`) | none; `main` is guarded by `.githooks/` | ADR-0008 | `a protection`, `a rulesets` |
| CODEOWNERS file | none | none while the owner is the only reviewer; code owners are not available on private Free | #33; revisit on ADR-0008's "a collaborator joins" | `git ls-files CODEOWNERS .github/CODEOWNERS docs/CODEOWNERS` |
| Immutable releases | off | off until #28 sets up release-please and checks it is compatible | #28 | `a immutable-release` |

### Actions

Click path: repository → **Settings → Actions → General**.

| Setting | Current | Wanted | Decision owner | Read |
|---|---|---|---|---|
| Actions permissions | "Allow all actions and reusable workflows" (`allowed_actions: all`) | "Allow AndriiZakopets, and select non-AndriiZakopets, actions and reusable workflows" with "Allow actions created by GitHub" on, "Marketplace verified creators" off, and an explicit allow list that the workflow PRs fill (#37, #28) | #33 → action 2; the list: #37, #28 | `a actions`, `a actions-selected` (`409 Conflict` while `all`) |
| Require actions to be pinned to a full-length commit SHA | `false` | `true` | ADR-0008 says "when the first workflow is added" (#37 adds it); action 2 proposes it now (agent recommendation, owner to confirm) | `a actions` (`.sha_pinning_required`) |
| Workflow permissions (default `GITHUB_TOKEN`) | `read` | `read` | ADR-0008 | `a token` |
| Allow GitHub Actions to create and approve pull requests | `false` | `false` now; `true` when #28 adds release-please, which opens the Release PR with the default token (ADR-0003) | ADR-0003, #28 → owner question in #33 | `a token` (`.can_approve_pull_request_reviews`) |
| Fork pull request workflows (private repositories) | all off | all off | #33 | `a fork-pr-private` |
| Access from other repositories | `none` | `none` | #33 | `a actions-access` |
| Check, workflow run, status, artifact and log retention | 90 days (max 400) | 90 days; short `retention-days` per artifact in the workflows (#37, #28) | #33 → owner question in #33 | `a retention` |
| Workflows, self-hosted runners | 0, 0 | the docs and secrets CI from #37, then `ci.yml` and `release.yml` from #28; no self-hosted runners | ADR-0008 | `a workflows`, `a runners` |

Retention since 2026-10-01 also deletes checks, workflow runs and commit statuses, not only artifacts and logs. Logs do not count against storage; artifacts share the 500 MB Free storage with GitHub Packages. That is why the wanted value keeps run history at 90 days and keeps artifacts small in the workflow instead.

### Security

Click path: repository → **Settings →** sidebar section "Security and quality" (older UI: "Security") **→ Advanced Security**.

| Setting | Current | Wanted | Decision owner | Read |
|---|---|---|---|---|
| Dependency graph | off (SBOM endpoint `404`; GitHub's default for private repositories) | on | #34 → action 3 | `a dependency-graph` |
| Dependabot alerts | off (`404 Vulnerability alerts are disabled`) | on | #34 → action 3 | `a dependabot-alerts` |
| Dependabot security updates | off (`enabled: false`) | decided by #34 | #34 | `a dependabot-fixes` |
| Dependabot version updates | no `.github/dependabot.yml` | decided by #34 | #34 | `git ls-files .github/dependabot.yml` |
| Secret scanning, push protection | not available (`404 Secret scanning is disabled`) | not available; substitute: gitleaks in `.githooks/` (#32) and in CI (#37) | #32 | `a secret-scanning` |
| Code scanning (CodeQL) | not available (`403`) | not available | — | `a code-scanning` |
| Private vulnerability reporting | not available (`404`) | not available; `SECURITY.md` names the private channel (#36) | #36 | `a private-vuln-rep` |

### Access and integrations

| Setting | Current | Wanted | Decision owner | Read |
|---|---|---|---|---|
| Collaborators | `AndriiZakopets: admin` only; 0 pending invitations | owner only | ADR-0008 ("a collaborator joins" trigger) | `a collaborators`, `a invitations` |
| Deploy keys | 0 | 0 | #33 | `a deploy-keys` |
| Webhooks | 0 | 0 | #33 | `a webhooks` |
| Environments | 0 | decided by #28; on private Free there are no environment secrets or branch rules (ADR-0008) | #28 | `a environments` |
| Actions secrets, variables; Dependabot secrets | 0, 0, 0 | no cloud keys ever (workload identity federation, ADR-0008); provider and identity names as variables (#28) | ADR-0008 | `a actions-secrets`, `a actions-variables`, `a dependabot-secret` |
| GitHub Pages | not configured (`404`) | not used (hosting is Firebase, ADR-0007) | ADR-0007 | `a pages` |
| Installed GitHub Apps with access to this repository | not readable with the agent token (needs a GitHub App user token) | only apps the owner knowingly uses, each limited to "Only select repositories" | owner → check B | owner: **Settings** (account) **→ Integrations → Applications → Installed GitHub Apps** |
| Authorized OAuth apps | not readable with the agent token | only apps in use (GitHub CLI for `gh`) | owner → check B | owner: **Settings → Integrations → Applications → Authorized OAuth Apps** |

### Owner account

Agents cannot read these and never read or write token values. Only names, scopes and expiry dates belong here.

| Setting | Current | Wanted | Decision owner | Read |
|---|---|---|---|---|
| Two-factor authentication | not readable with the agent token (`GET /user` returns it only with the `read:user` or `user` scope) | on | owner → check A | owner: avatar → **Settings → Password and authentication** |
| Recovery codes | owner to check | downloaded and stored in a password manager | owner → check A | same page → **Recovery codes → View** |
| Personal access tokens | agents use the owner's `gh` login (scopes above, including `project`, which `backlog/README.md` says agents never need); `GITHUB_MCP_PAT` is not set, so the fine-grained agent token of ADR-0012 does not exist yet | one fine-grained token for agents, this repository only (ADR-0012); every other token named, scoped and with an expiry | ADR-0012 → check C | owner: **Settings → Developer settings → Personal access tokens** (Fine-grained tokens; Tokens (classic)) |
| Payment method / Actions budget | not readable with the agent token (billing usage needs the `user` scope) | no payment method, or a $0 budget that stops usage (ADR-0008) | ADR-0008 → check D | owner: **Settings → Billing and licensing → Payment information** and **Budgets and alerts** |

## Owner actions

Each closes a difference above. Cost: $0/month for all. Apply in the UI, then run the audit and update "Current" in a PR (or ask an agent to). Write commands are for reference; agents never run them.

1. **Squash merging only, PR title and body as the commit** (ADR-0003). **Settings → General → Pull Requests:** uncheck "Allow merge commits" and "Allow rebase merging"; keep "Allow squash merging" with "Default commit message" = "Pull request title and description". Risk closed: a PR merged as a merge commit or rebase puts several commits on `main`, which breaks "one PR = one commit = one revert unit" and the changelog release-please writes from commit subjects.
   ```sh
   gh api -X PATCH repos/AndriiZakopets/pet-game -F allow_merge_commit=false -F allow_rebase_merge=false -F allow_squash_merge=true -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=PR_BODY
   ```
2. **Only GitHub-made and listed actions, pinned by SHA** (#33; SHA pinning ADR-0008). **Settings → Actions → General → Actions permissions:** choose "Allow AndriiZakopets, and select non-AndriiZakopets, actions and reusable workflows"; check "Allow actions created by GitHub"; leave "Allow actions by Marketplace verified creators" unchecked and the allow list empty (#37 and #28 add each third-party action they need, by SHA, in their PRs, and ask the owner to add it here); check "Require actions to be pinned to a full-length commit SHA" (earlier than ADR-0008's "when the first workflow is added", so the first workflow PR, #37, starts under it); **Save**. No workflow exists yet, so nothing breaks today. Risk closed: a workflow, or a PR that edits one, runs an arbitrary third-party action, or an action whose tag was moved to malicious code, with access to the code and the token.
   ```sh
   gh api -X PUT repos/AndriiZakopets/pet-game/actions/permissions -F enabled=true -f allowed_actions=selected -F sha_pinning_required=true
   echo '{"github_owned_allowed":true,"verified_allowed":false,"patterns_allowed":[]}' | gh api -X PUT repos/AndriiZakopets/pet-game/actions/permissions/selected-actions --input -
   ```
3. **Dependency graph and Dependabot alerts on** (#34). **Settings → Security and quality → Advanced Security:** "Dependency graph" → **Enable**; "Dependabot alerts" → **Enable**. Leave "Dependabot security updates" for #34. Risk closed: a dependency with a known vulnerability goes unnoticed. Until #28 adds a lockfile there is nothing to scan; it is still free and harmless.
   ```sh
   gh api -X PUT repos/AndriiZakopets/pet-game/vulnerability-alerts   # Dependabot alerts; switch the dependency graph on in the UI
   ```

## Owner checks

Not readable by agents; the owner looks once and records the result (yes/no, names, dates; never values) in #33's Notes.

- **A. Two-factor authentication and recovery codes.** Avatar → **Settings → Password and authentication**: 2FA shows as enabled; **Recovery codes → View** → download them into a password manager. Risk closed: account takeover with a leaked password, or losing the account with the second factor.
- **B. Integrations.** **Settings → Integrations → Applications:** on "Installed GitHub Apps" → **Configure** each app: remove the ones not in use, set the rest to "Only select repositories"; on "Authorized OAuth Apps" revoke the ones not in use. Risk closed: a forgotten app with write access to every repository.
- **C. Tokens.** **Settings → Developer settings → Personal access tokens:** under "Fine-grained tokens" and "Tokens (classic)", delete unused tokens; give every kept token an expiry date. Then create the agent token of ADR-0012 (this repository only; Contents, Pull requests, Issues read/write; Actions, Metadata read; Workflows off), put it in `GITHUB_MCP_PAT` and run `gh auth login --with-token` with it. Risk closed: an agent session that can write to every repository of the owner.
- **D. Billing.** **Settings → Billing and licensing:** no payment method, or a budget of $0 for Actions that stops usage (ADR-0008). Risk closed: CI creating a bill.

## Plan availability (private repository, personal account, GitHub Free)

Read 2026-12-07 on docs.github.com; "source" is the docs page's own text in the public `github/docs` repository (the "Who can use this feature" box), read the same day.

| Feature | Available here | Source |
|---|---|---|
| Dependency graph | yes; "Not enabled by default" | [About the dependency graph](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/about-the-dependency-graph); source `data/reusables/gated-features/dependency-graph.md` |
| Dependabot alerts | yes: "available for organization-owned and user-owned repositories" | [Configuring Dependabot alerts](https://docs.github.com/en/code-security/dependabot/dependabot-alerts/configuring-dependabot-alerts); source `dependabot-alerts.md` |
| Dependabot security and version updates | yes: "All repositories on GitHub" | [Configuring Dependabot security updates](https://docs.github.com/en/code-security/dependabot/dependabot-security-updates/configuring-dependabot-security-updates), [Configuring Dependabot version updates](https://docs.github.com/en/code-security/dependabot/dependabot-version-updates/configuring-dependabot-version-updates); source `dependabot-security-updates.md`, `dependabot-version-updates.md` |
| Auto-merge | no: "available in public repositories with GitHub Free … and in public and private repositories with GitHub Pro, GitHub Team …" | [Managing auto-merge](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-auto-merge-for-pull-requests-in-your-repository); source `auto-merge.md` |
| Code owners | no: same wording ("public repositories with GitHub Free … public and private repositories with GitHub Pro …"); enforced only through branch protection or rulesets | [About code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners); source `code-owners.md` |
| Protected branches, rulesets | no (Pro or public); the API answers `403 Upgrade to GitHub Pro or make this repository public` | [About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches), [About rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets); source `protected-branches.md`, `repo-rules.md` |
| Secret scanning, push protection | no, and not purchasable for a personal account: user-owned repositories get it only on Enterprise Cloud with Enterprise Managed Users; organisation-owned private repositories need GitHub Secret Protection ($19 per active committer per month) on Team or Enterprise. Push protection for users covers public repositories. | [About secret scanning](https://docs.github.com/en/code-security/secret-scanning/introduction/about-secret-scanning), [About push protection](https://docs.github.com/en/code-security/secret-scanning/introduction/about-push-protection), [GitHub security plans](https://github.com/security/plans); source `secret-scanning.md`, `secret-protection.md`, `push-protection-for-users.md` |
| Code scanning | no: public repositories, or organisation-owned with GitHub Code Security ($30 per active committer per month) | [About GitHub Advanced Security](https://docs.github.com/en/get-started/learning-about-github/about-github-advanced-security); source `code-scanning.md` |
| Private vulnerability reporting | no: "available for public repositories" | [Privately reporting a security vulnerability](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability); source `private-vulnerability-reporting.md` |
| Forking policy ("Allow forking") | no: documented for "a specific private … repository owned by an organization"; for a personal repository, forks are limited to collaborators and "If the repository is private and the person has created a fork, then that fork is also deleted" when the collaborator is removed | [Managing the forking policy for your repository](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/managing-the-forking-policy-for-your-repository), [Permission levels for a personal account repository](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/permission-levels-for-a-personal-account-repository#access-after-removing-a-collaborator); source `content/repositories/…/managing-the-forking-policy-for-your-repository.md`, `permission-levels-for-a-personal-account-repository.md` |
| Environment secrets, deployment branches | no (Pro, Team or Enterprise for private repositories) | [Managing environments for deployment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments); source `environments.md` |
| Actions settings: allowed actions, SHA pinning, `GITHUB_TOKEN` default, PR creation, fork PR workflows, retention 1–400 days for private repositories (from 2026-10-01 also for checks, runs and statuses) | yes | [Managing GitHub Actions settings for a repository](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository); source `data/reusables/actions/about-artifact-log-retention.md`, `actions-use-policy-settings.md` |
| Actions storage | 500 MB shared by artifacts and GitHub Packages; logs do not count | [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) |

Sources in `github/docs` are under `https://github.com/github/docs/blob/main/data/reusables/gated-features/` unless a path says otherwise.
