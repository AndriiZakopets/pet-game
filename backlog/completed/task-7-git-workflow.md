---
id: task-7
title: Finalize the git workflow
status: Done
phase: A
labels: [research, process]
dependencies: [task-4]
created: 2026-12-05
---

## Goal

Review and finalize the proposed git.git-inspired workflow so it supports releases, hotfixes and testing on a product with one live version.

## Context

- `docs/adr/0003-git-workflow.md` (Proposed)
- `docs/standards/live-compatibility.md`
- ADR from task-4 (hosting determines what automation is available)

## Deliverables

- `docs/research/007-git-workflow.md`
- ADR-0003 updated to its final form (owner accepts)
- `docs/git-workflow.md`: a short how-to (commands for start topic, cook, graduate, hotfix, rebuild `next`)

## Acceptance criteria

- [x] Report checks the proposal against `gitworkflows(7)` and against trunk-based development, with the trade-offs for a solo developer working through AI agents.
- [x] Walks through scenarios end to end: normal feature, two features cooking at once, feature abandoned while in `next`, hotfix during a cooking feature, revert of a released feature, protocol-breaking change.
- [x] Defines branch protection, required checks, merge methods, versioning/tagging and changelog generation for the chosen host. — `docs/adr/0003-git-workflow.md` → "Protection and required checks", "Merge method", "Versions, tags, changelog"; research 007 → "Branch protection, checks, merge methods, versions, changelog"; the owner chose option C with squash only on 2026-12-06.
- [x] Owner's verdict recorded in ADR-0003. — `docs/adr/0003-git-workflow.md` → Status `Accepted (2026-12-06)` and "Owner's verdict" (owner, chat 2026-12-06).

## Notes

- From task-4 (ADR-0008, Accepted): GitHub Free has no branch protection for private repositories. `main` is guarded by local hooks in `.githooks/` and, later, a CI-side release gate. If ADR-0003 keeps `next`, add it to the hooks; label-driven merges into `next` must then run in CI, not from a local clone.
- ADR-0008 (Accepted) follow-ups for task-7: choose merge methods (a GitHub repository setting); protect `next` with the same hooks if ADR-0003 keeps it; versioning and tags.

### Work log (2026-12-06, research agent)

#### Evidence

- Criterion 1: `docs/research/007-git-workflow.md` → "Checking the proposal" (against `gitworkflows(7)`, against trunk-based development, trade-offs for a solo developer with AI agents).
- Criterion 2: same report → "Scenarios end to end" (six scenarios, each under options A, B and C).
- Criterion 3 (left unchecked until the owner's verdict, because merge methods and the production gate are the owner's choice): defined in `docs/adr/0003-git-workflow.md` → "Protection and required checks", "Merge method", "Versions, tags, changelog"; report → "Branch protection, checks, merge methods, versions, changelog".
- Criterion 4: pending; `docs/adr/0003-git-workflow.md` → "Owner's verdict" says Pending.
- Deliverables: `docs/research/007-git-workflow.md`, `docs/adr/0003-git-workflow.md` (final draft, Proposed), `docs/git-workflow.md`.
- Repository facts: `gh api repos/AndriiZakopets/pet-game` (2026-12-06): `allow_merge_commit`, `allow_squash_merge`, `allow_rebase_merge` all true; `delete_branch_on_merge: true`; `allow_auto_merge: false`; `squash_merge_commit_title: COMMIT_OR_PR_TITLE`. `git log --first-parent main`: PRs #1–#5 merged with merge commits. Latest releases via `gh api repos/<repo>/releases/latest`: release-please v17.12.0 (2026-12-03), release-please-action v5.0.0 (2026-04-22), semantic-release v26.0.1 (2026-11-16), changesets `@changesets/changelog-github@2.0.1` (2026-12-03), git-cliff v2.14.2 (2026-09-18), commitlint v21.3.0 (2026-11-28).

#### Recommendation in the final draft

Option C: short-lived topic branches from `main`, squash merges, per-PR previews, `main` on staging, release-please Release PR as the production gate; no long-lived `next` (throw-away `try/*` branches instead). Key finding: ADR-0007 (Accepted) already puts staging between `main` and production with build-once promotion, so a `next` on staging would need an ADR-0007 amendment, a token secret, `next` hooks and conflicts resolved twice in CI.

#### Decided by agent (2026-12-06), confirmed by the owner (2026-12-06)

- Topic branch naming `<type>/<slug>` with Conventional Commit types, optional `task-N-` prefix; throw-away branches `try/<slug>`.
- `rerere` recommended per clone, not relied on in CI.
- `docs/git-workflow.md` maps the task's "rebuild `next`" step to rebuilding `try/*` branches.
- Check names `pr-title` and `do-not-merge` (task-12 may rename).
- `.githooks/` unchanged: the recommendation adds no long-lived branch.

#### Owner questions (in the ADR and report)

1. Keep `next` (option A) or drop it (C/B)? Recommended: drop.
2. Production gate: Release PR (C) or every merge (B)? Recommended: C until launch.
3. Merge methods (repository setting, owner action): squash only / merge commit only / both. Recommended: squash only, title = PR title, message = PR body. Not changed by the agent.
4. Start at `0.1.0`, `1.0.0` at public launch? Recommended: yes.
5. CI on Release PRs: accept no PR CI run (gate checks CI on the push to `main`) or create a GitHub App token (secret)? Recommended: accept.

#### Owner actions (not done by the agent)

- Merge-method settings (squash only, `squash_merge_commit_title: PR_TITLE`, `squash_merge_commit_message: PR_BODY`), after accepting ADR-0003.
- If option A is chosen: a GitHub App or PAT secret for CI merges into `next`.

#### Follow-ups

ADR-0003's follow-ups (owner, task-12, task-8, task-5, task-11, ADR-0007 and ADR-0008 status lines, glossary terms) are copied into those tasks in the PR that accepts it (`docs/standards/engineering.md` rule 4).

#### Docs sweep

- `git grep -n "ADR-0003\|0003-git\|\bnext\b\|task-7\|rerere\|semver\|changelog\|merge method\|squash"` over living docs (excluding completed tasks, research 001–004/013, prototypes): hits in AGENTS.md (branching line, updated), `docs/ROADMAP.md` A7 row (updated to "In review — ADR-0003 final draft (Proposed)"), `docs/adr/README.md` 0003 row (title and status updated), ADR-0008 lines 81/113/139 (Accepted, history; the final draft answers them), task-5/task-8 context links to ADR-0003 (still valid), runbook "ADR-0003 hotfix flow" (still exists: Flow step 5). Other `next` hits are the English word.
- `git grep -n -i "hotfix/\|topic/\*\|\`next\`\|merge commit\|squash\|semver\|rerere\|cook\|release tag\|CHANGELOG"` over AGENTS.md, README, VISION, ROADMAP, standards, runbooks, ADR index, open tasks, prototype READMEs, ADR-0007/0008: no stale hits besides ADR-0008 (Accepted; its "merge commit of a pull request" gate wording is interpreted in ADR-0003 as "the commit a PR merge produced", squash included).
- AGENTS.md Map: added `docs/git-workflow.md`.

#### Review round 1 (2026-12-06)

- Blocker: production promotion moved into the push-to-`main` run of `release.yml`, gated on release-please's `release_created` output (release-please-action README, accessed 2026-12-06); no `release` event, which the default token would not trigger and which would run on a tag ref outside ADR-0008's identity binding. ADR-0003 Changes/Flow/follow-ups, research 007 option C and the release-please fact row, `docs/git-workflow.md` Release.
- ADR-0003 Changes names ADR-0008 (release gate narrowed) with a status-line follow-up.
- task-12 follow-up: release-please files do not mark anything affected; the release commit skips build and staging; promotion uses the previous commit's staging manifest.
- "Production runs the latest tag, except for deployables rolled back by digest until the next release."
- Runbook scenario D: "as a new build". How-to: `revert` branch type; one topic per merge into `try/*`. Work log moved under Notes.
- Sweep: `git grep -n "release created\|as a new version\|exactly the latest tag"` → no hits left in living docs.

#### Review round 2 (2026-12-06)

- ADR-0003 Changes → ADR-0008 entry now states the exemption of release-please's files from the root-file "everything affected" rule; status-line follow-up widened; research 007 option C matches.
- (Refined in round 3, below.) task-12 follow-up: the promote job checks the parent commit's staging jobs succeeded and promotes exactly that run's staging manifest generation, else fails loudly; one non-cancelling concurrency group on `main`; dropped pending runs caught up by the next run (affected against the staging manifest's commit); failed promotion retried with `workflow_dispatch` on `main`. Flow step 4 says promotion needs the parent's staging to pass.
- ADR-0007 status-line text in Changes now matches the follow-up.
- Rebase onto `origin/main` (d7ae4f6, PRs #7–#9): ROADMAP conflict resolved keeping A5/A6 "In review" rows and the A7 row. Sweep `git grep -n -i "ADR-0003\|`next`\|merge commit\|squash\|release-please\|changelog"` over AGENTS.md, ROADMAP, ADR index, ADR-0009/0010, open tasks, standards, glossary: ADR-0009 branch naming (`<type>/task-N-slug`) matches ADR-0003; task-24 and task-26 point to task-7/ADR-0003 for merge methods, changelog and update-PR flow, still valid.

#### Review round 3 (2026-12-06)

- Promote check (Release PR push run and `workflow_dispatch` retry): passes only when the staging manifest's commit is the tag commit or the tag's parent and the staging jobs (deploy, smoke, canary) of the run that wrote it succeeded; if staging moved past the tag, the old tag is not promoted and the next Release PR (patch) releases. ADR-0003 task-12 follow-up and Flow step 4, research 007 option C.
- Research 007: `release-please-config.json` added to the exempt files.
- ADR-0003 task-12 follow-up: `queue: max` (up to 100 pending, with `cancel-in-progress: false`) as an option that makes catch-up a fallback.

- From ADR-0011 (Accepted 2026-12-06, task-8): ADR-0003's flow must match ADR-0011 (staging on every merge to `main`, production at the release tag); previews for draft PRs only with the `preview` or `do-not-merge` label; if `next` stays, give it its own lineage `next` in nonprod.

### Closing (2026-12-06, owner's verdict in chat)

Owner: "ADR-0003 Accepted with the recommended options: no long-lived `next`; production gate = Release PR via release-please (option C); merge method squash only." Owner questions 4 (`0.1.0`, `1.0.0` at launch) and 5 (no GitHub App token for Release PR CI) take the recommended options; the decided-by-agent items above are confirmed.

Done in the accepting PR (skill `accept-adr`):
- ADR-0003: status `Accepted (2026-12-06)`, Decision without "(proposed)", Owner's verdict, revision-log line; branch slug carries the issue number (ADR-0009, accepted the same day; `task-N-` until task-107); the task-5 follow-up moved to task-107.
- ADR-0007 status line: `Amended by ADR-0003 (Accepted 2026-12-06): production promotion on release`. ADR-0008 status line: `Amended by ADR-0003 (Accepted 2026-12-06): release gate for squash and Release PR commits; release-please files exempt from root-file rule`. ADR index rows 0003, 0007, 0008.
- AGENTS.md Conventions: "ADR-0003 (Accepted)". `docs/git-workflow.md`: "(Accepted 2026-12-06)". `docs/standards/ai-agents.md`: "Rests on Proposed ADRs" note rewritten; rule 4 cites ADR-0003. `open-pr` skill. ROADMAP A7 row Done.
- Glossary: topic branch, Release PR, product version added (ADR-0003 follow-up).
- Research 007: owner's answers appended under its open questions.

Follow-ups copied (From ADR-0003, Accepted 2026-12-06): task-12 (release-please, `release.yml` promote job and checks; plus the task-8 follow-up, since task-8 is Done); task-107 (branch slug and `Closes #N`, replacing the task-5 line); task-11 (agent rules: already in `docs/standards/ai-agents.md` → Branches and pull requests, rules 3, 4, 6, 7); task-23 and task-26 (merge-method setting, squash, changelog).

**Owner action (agents must not do it):** GitHub → Settings → General → Pull Requests: allow squash merging only (disable merge commits and rebase merging), squash commit title = PR title, message = PR body; keep delete-branch-on-merge on and auto-merge off. Also listed in task-23 and the PR body.

Docs sweep: see task-11 → "Closing" (one sweep for the PR that accepted ADR-0003, ADR-0009 and ADR-0010).
