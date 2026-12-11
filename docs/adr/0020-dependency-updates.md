# ADR-0020: Dependency updates with Dependabot, vulnerability scanning with `pnpm audit`

- **Status:** Accepted (2026-12-07), with the owner's changes (see Owner's verdict)
- **Date:** 2026-12-07
- **Research:** [docs/research/014-dependency-updates.md](../research/014-dependency-updates.md)
- **Changes:** [ADR-0003](0003-git-workflow.md) and [ADR-0009](0009-backlog-tooling.md) → branch and PR naming. Dependabot's branches (`dependabot/<ecosystem>/...`) and PR bodies are exempt from `<type>/<N>-<slug>`, the PR template and `Closes #N`/`Refs #N`. Their titles are still Conventional Commits.

## Context

`security-privacy.md` → "Secrets and supply chain" rule 4 says dependencies are "pinned via lockfile, scanned and updated automatically". #28 creates the first `package.json`, so the tools are chosen first.

The forces:

- **Budget:** $0 for this.
- **Plan:** GitHub Free, private repository. No required checks; auto-merge is not offered. *(Amended 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): public since then; required checks and auto-merge are offered but off (owner's call), and the Actions allowance no longer limits standard runners.)* The Actions allowance is ≈ 2,000 minutes, and 1,450–1,700 are already planned in an active month (ADR-0008). CI is never cut for budget (ADR-0011).
- **Stack:** pnpm 12 workspaces and catalogs, with `minimumReleaseAge` on (ADR-0006). Actions are pinned by SHA. Docker base images and OpenTofu providers (ADR-0007).
- **Least privilege** for automation (ADR-0012).

Facts (research 014, primary sources 2026-12-06):

- **Dependabot coverage:** it covers pnpm v7–v12 with catalogs, SHA-pinned actions with their version comments, `docker`, and `opentofu` (including `.terraform.lock.hcl`).
- **Dependabot features:** it groups and delays updates (`groups`, `cooldown`). Its jobs are free and use no Actions minutes. It needs no app and no token.
- **The pnpm 12 lockfile:** pnpm 12 writes a two-document `pnpm-lock.yaml` that GitHub's dependency graph cannot read. So Dependabot alerts and security updates would not see our npm dependencies.
- **`pnpm audit`** reads that lockfile and checks it against GitHub's advisory database, at no cost.
- **Renovate** needs a third-party app with write access, or a write-scoped token in Actions secrets.
- **The dependency review action** needs paid GitHub Code Security on private repositories.

## Options considered

1. **Dependabot version updates** (chosen). $0, no app, no token. Release age is set with `cooldown` instead of being read from pnpm.
2. **Renovate, Mend GitHub App.** Best pnpm fit, but a third party gets write access to the repository. $0.
3. **Renovate self-hosted in Actions.** Same features, but a write-scoped token in secrets and our own upkeep. $0 plus minutes.
4. **Manual updates.** An AI session per run; not "automatic". $0.

Scanning options were Dependabot alerts (blind to pnpm 12's npm dependencies), `pnpm audit` (chosen), OSV-Scanner (later, for container images), and dependency review (paid, rejected).

## Decision

### How updates work

1. **`.github/dependabot.yml` drives everything.** There is no settings toggle; committing the file turns version updates on. The draft is in research 014 → "Draft `.github/dependabot.yml`".
2. **Once a month, Dependabot opens one grouped PR per ecosystem:**
   - npm, through pnpm, covering workspaces and catalogs;
   - GitHub Actions, bumping the SHA pins and their `# vX.Y.Z` comments;
   - Docker base images;
   - OpenTofu providers and their lock file.
3. **Major versions get their own PR**, with a 7-day `cooldown`. npm minor and patch wait 3 days; npm majors and the other ecosystems wait 7. npm's cooldown is never shorter than pnpm's `minimumReleaseAge`.
4. **CI runs on every bot PR**, the full pipeline, like any PR.
5. **Green:** the PR is reviewed and merged like any other PR (see Merging). Auto-merge is not available on a private Free repository. *(2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): offered since the repository is public, and left off: agents merge after the review loop, ADR-0021.)*
6. **Red** (for example, a breaking change):
   - the PR is not merged;
   - an agent either fixes the code, in that PR or a follow-up, or closes the PR with `@dependabot ignore this major version`.
7. **Nothing reaches `main` without green CI.** A merged update goes to staging with its `release.yml` run, and to production with the next Release PR (ADR-0003).

Titles are Conventional Commits: `chore(deps)` and `chore(deps-dev)` for npm, Docker and OpenTofu, and `ci(deps)` for Actions.

### Vulnerability scanning

- **`pnpm audit --audit-level=high` is the scanner.** It runs:
  - in CI `checks` when `pnpm-lock.yaml` changed;
  - weekly, in its own one-job `audit.yml`.
- **A failure is fixed by an agent:** bump the catalog entry, or add a pnpm `overrides` entry for a transitive dependency.
- **Dependabot alerts and Dependabot security updates stay off** (owner, 2026-12-07). They would be email notifications only, and they cannot read the pnpm 12 lockfile anyway. The dependency graph is on, which is harmless.
- **Not used:**
  - the dependency review action (paid);
  - OSV-Scanner, until container images exist.

### Merging

- Bot PRs follow the same rule as every PR: an agent merges after an independent fresh-context review, unless the owner has open questions. That rule is ADR-0021 (Accepted 2026-12-07, [#117](https://github.com/AndriiZakopets/pet-game/issues/117)), which amends ADR-0012.
- Bot PRs are exempt from the branch-name, PR-template and `Closes #N` rules (see Changes).
- **Preview fallback:** if Dependabot-triggered runs cannot authenticate to Google Cloud, the `preview` job is skipped for `dependabot[bot]`. A skipped job leaves the run green, so ADR-0008's release gate still holds.

## Consequences

**Easier**

- One file covers all four ecosystems. $0, with no secret and no third party.
- About one "everything affected" redeploy a month from updates.

**Harder**

- **CI minutes:** ≈ 245 minutes a month (about 5 update PRs plus the weekly audit). An active month totals ≈ 1,695–1,945 minutes, 85–97 % of the allowance. If it runs out, ADR-0011 applies: a public repository or GitHub Pro. *(2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): the repository is public, so standard GitHub-hosted runners cost no minutes; no workflow here uses a larger runner.)*
- **No GitHub-side vulnerability notices:** only the weekly and PR `pnpm audit` runs report them.
- **Release age lives in two places,** Dependabot's `cooldown` and pnpm's `minimumReleaseAge`, and they are kept consistent by hand.

**Follow-ups**

- **#28:**
  - commit `.github/dependabot.yml` from research 014's draft, with the paths checked against the real layout;
  - add the `pnpm audit` step to `checks` and add `audit.yml`; make sure a failing weekly run reaches the owner (an issue if the email does not);
  - check whether Dependabot-triggered runs can deploy previews; if not, apply the fallback;
  - check whether `opentofu` resolves providers from `registry.opentofu.org`.
- **#37:** optionally commit only the `github-actions` block, once its workflow exists.
- **#100:** the `pr-body` job skips PRs authored by `dependabot[bot]`.
- **#101:** the `pr-title` check accepts Dependabot titles, for example `chore(deps): bump the npm-minor-patch group across 1 directory with 5 updates`.
- **#33:** the settings runbook records:
  - dependency graph on;
  - Dependabot alerts and security updates off (ADR-0020);
  - "Allow auto-merge" off (not offered on private Free; off on the public repository too, [#216](https://github.com/AndriiZakopets/pet-game/issues/216)).

**Revisit if** GitHub's dependency graph learns to read pnpm 12's lockfile, Actions usage nears the allowance, the repository becomes public (dependency review becomes free), or container images exist (add an image scanner). *(2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): the repository is public; whether to add dependency review is on the owner's list in [#216](https://github.com/AndriiZakopets/pet-game/issues/216).)*

## Owner's verdict

**Accepted (2026-12-07), with changes.** The answers to the owner questions:

1. **Tool:** Dependabot version updates, yes.
2. **Cadence:** everything **monthly** (option b, ≈ 245 minutes a month), not weekly: "not that often".
3. **`pnpm audit` severity:** fails CI from `high`.
4. **Dependabot alerts and security updates:** declined. They are only email notifications ("spam"), and GitHub cannot read the pnpm 12 lockfile anyway. `pnpm audit` in CI is the vulnerability scanner. The dependency graph is enabled.
5. **Merging:** agents merge PRs after an independent review unless the owner has open questions (new process: ADR-0021, issue #117, PR #119, amending ADR-0012). Bot PRs follow the same rule.
6. **#28's dependency on #34:** added by the orchestrator.

The owner also asked for the "How updates work" section, and for the process to stay proportionate.

Revision log: 2026-12-07, the Proposed draft (weekly npm, Dependabot alerts on, owner merges) was revised to the verdict above before acceptance.
