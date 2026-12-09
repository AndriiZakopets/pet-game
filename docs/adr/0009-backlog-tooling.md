# ADR-0009: Backlog tooling — GitHub Issues and one Project as the single source of truth

- **Status:** Accepted (2026-12-06). Amended by [ADR-0020](0020-dependency-updates.md) (Accepted 2026-12-07): Dependabot's branches and PR bodies are exempt from the branch-name, PR-template and `Closes #N` rules. Amended by [ADR-0022](0022-agents-use-owner-gh-login.md) (Accepted 2026-12-07): no GitHub MCP toolset, agents use gh only. Note (2026-12-08): owner decision, the global refinement (#106) no longer gates the detailed refinements (#107–#109) or Phase B (#28); each detailed refinement still gates its area's work, and §7 says so in place.
- **Date:** 2026-12-06 (revision 1)
- **Research:** [docs/research/005-backlog-tooling.md](../research/005-backlog-tooling.md) (first round, then "Revision 1")
- **Changes:** none accepted. It changed decisions that were still Proposed and cite the backlog: [ADR-0003](0003-git-workflow.md) (topic branch slug `task-N-` → issue number), [ADR-0010](0010-ai-dev-framework.md) (task lint, "task file", Phase B tasks "under task-12"). Both were accepted on the same day with those changes applied (their revision logs). Accepted [ADR-0012](0012-mcp-automation.md) needs no amendment: its Backlog.md lines are conditional on a migration that will not run, and "no backlog server" stays true.

## Context

Tasks live in `backlog/` as one Markdown file each (84 open and 10 completed on `main`, 2026-12-06). The owner works mostly through AI agents, often several in parallel worktrees. With files, a task's state depends on the branch: `In Progress` exists only on a topic branch, parallel chats collide on the next task number, and finding the next task means reading every file's frontmatter (≈6,100 tokens) or the ROADMAP and resolving dependencies by hand. The owner finds it hard to find their way around the tasks.

On 2026-12-06 the owner decided: track tasks purely in GitHub (CLI-friendly, searchable by dependencies, cheaper in tokens, one shared state independent of branches); Backlog.md is not needed; types like feature, bug, epic and sub-tasks; priorities (repository readiness and CI first); one epic per area (site and platform, each game).

Constraints: private repository on a personal account, GitHub Free (ADR-0008); $0 (VISION budget); `main` changes only through PRs and no automation pushes to it (ADR-0008); research reports and ADRs stay as files (ADR-0001).

Verified on 2026-12-06 (research 005 → Revision 1 → Verified capabilities): issue types work on this repository (`Task`, `Bug`, `Feature`; personal accounts since 2026-11-11, up to 25 types, no `Epic` yet); sub-issues (100 per parent, 8 levels) and issue dependencies (50 per relationship type, `is:blocked` search) are documented with no plan restriction; `gh` 2.106.1 sets types, parents and blockers directly; issue fields exist but none are set up on this repository and `gh` cannot set or print them; Projects work on Free and need the `project` token scope through `gh`; `Closes #N` closes issues only on merge into the default branch.

## Options considered

1. **GitHub Issues + one Project** (chosen by the owner) — one shared state, native types, sub-issues, dependencies, search, board; numbers assigned by GitHub. Loses offline work and the atomic task-plus-docs PR. $0.
2. **Plain Markdown convention** (first-round recommendation) — cheapest edits, offline, atomic PRs; state depends on the branch, no board, parallel ID collisions, dependency search by hand. $0.
3. **Backlog.md** — files plus a local board; needs a format migration, its edits rewrite files, still branch-dependent state. $0.
4. **Task Master** — one JSON file per tag, conflict-prone, stale. $0.

## Decision

### 1. GitHub Issues is the only task store

- **Issue = task.** The body keeps the sections Goal, Context, Deliverables, Acceptance criteria (task list), Notes. `backlog/README.md` documents the conventions and commands; it no longer holds tasks.
- **Issue types:** `Epic`, `Feature` (player-visible behaviour), `Task` (research, decisions, process, docs, infrastructure, content), `Bug`. The owner added `Epic` in account settings → Planning (2026-12-06). Research is a label, not a type.
- **Epics:** one parent issue per area, each task a direct sub-issue of exactly one epic:
  1. Foundation and repository readiness
  2. Bootstrap (Phase B): task-12 (walking skeleton) is a `Task` under this epic, not the epic itself; the Phase B tasks task-100…106 are siblings under the same epic, each blocked by task-12 (they need its pnpm toolchain and `ci.yml`)
  3. Platform and site (C1)
  4. Room platform (C2–C6)
  5. First game (Phase D)
  6. Second game (Phase F)
- **Milestones** are the roadmap steps: `A`, `A12+`, `B`, `C1`…`C6`, `D1`…`D5`, `F1`…`F5`.
- **Labels:** `priority:p0`…`priority:p3` (exactly one per open task; p0 highest) and cross-cutting topics (`research`, `owner-decision`, `owner-action`, `a11y`, `i18n`, `security`, `live-compat`, `testing`, `ci`, …). No area or phase labels: the epic and the milestone carry them. GitHub's default labels are reconciled once by the migration: `accessibility` merges into `a11y`, `documentation` into `docs`, `bug` and `enhancement` are deleted (the `Bug` and `Feature` types replace them), `duplicate`, `invalid`, `wontfix`, `question`, `good first issue` and `help wanted` stay (decided by agent, confirmed by the owner 2026-12-06).
- **Dependencies:** native "blocked by" relations. Dependencies on completed work are not recorded.

### 2. Status

- **To Do:** open, no assignee.
- **In Progress:** open and assigned; the agent runs `gh issue edit N --add-assignee @me` when it starts. Its PR links the issue.
- **Done:** closed by merging a PR whose body says `Closes #N` into `main`.
- **Research awaiting the owner:** the agent's PR says `Refs #N`; the owner's acceptance PR says `Closes #N`.

### 3. Branches, PRs and numbers

- Branch `<type>/<N>-short-slug` (ADR-0003's `<type>/<slug>`, `<type>` the Conventional Commits type), for example `docs/123-backlog-tooling`.
- PR body: `Closes #N` or `Refs #N`.
- **Dependabot** PRs are exempt: their branches are `dependabot/<ecosystem>/...` and their bodies follow neither the PR template nor `Closes #N`/`Refs #N`; their titles are still Conventional Commits (ADR-0020). *(Amended by ADR-0020, 2026-12-07.)*
- Task numbers are issue numbers assigned by GitHub; no reservation or duplicate-ID check is needed.

### 4. How agents work with it

- **Tools:** `gh` (2.106 or later) only, on the owner's login (ADR-0022); there is no GitHub MCP server. *(Amended by ADR-0022, 2026-12-07: the GitHub MCP `issues` toolset is gone.)* No third-party GitHub skill: the project's own skills (`work-task`, `open-pr`, `accept-adr`, `docs-sweep`) carry the commands.
- **Next task, one command:**

  ```sh
  gh issue list --search "is:open -is:blocked no:assignee -type:Epic" --limit 1000 \
    --json number,title,labels \
    --jq 'map({n: .number, t: .title, p: ([.labels[].name | select(startswith("priority:"))][0] // "priority:p9")}) | sort_by(.p, .n) | .[:5][] | "#\(.n) \(.p) \(.t)"'
  ```

  `--limit 1000` fetches every candidate; `jq` trims the output to five rows. To narrow to one epic, list its sub-issues: `gh issue view <epic> --json subIssues --jq '.subIssues.nodes[] | select(.state == "OPEN") | "#\(.number) \(.title)"'`. The undocumented `parent-issue:` search qualifier does not filter (checked by the migration, 2026-12-06: no results in any spelling).
- **New work found while working** becomes a new issue with type, parent epic, priority label, milestone and blockers in one `gh issue create`.
- **Agents never write to the Project** in normal work, so they need no `project` scope.

### 5. One Project as the owner's view

A user-level Project "pet-game". The owner granted the `project` token scope (`gh auth refresh -s project`, 2026-12-06), so **the migration run creates the Project** (`gh project create`), adds every migrated issue with `gh project item-add` and creates the views with `createProjectV2View`. Its one auto-add workflow (the GitHub Free limit is one per project) for this repository's issues is turned on **by the owner in the UI** once the Project exists: the API cannot create or enable a project workflow (only `deleteProjectV2Workflow` exists). Auto-add does not backfill existing issues, so the migration's `item-add` covers every issue created before it is on, and auto-add covers new issues after. Built-in workflows set Done when an item closes or its PR merges. Views: board by Status, table grouped by parent issue, roadmap by milestone, and an "in flight" table grouped by assignee showing linked pull requests — the owner's in-progress signal, because nothing moves a card to In Progress automatically. Agents never write to the Project after the migration.

### 6. What stays in files

- Research reports, ADRs, standards, runbooks, VISION, ROADMAP (phases with their epics and milestones, no per-task rows). They reference issues as `#N`.
- `backlog/completed/` stays as frozen history; completed tasks are not migrated.
- Open task files are removed by the migration; `backlog/MIGRATED.md` maps every `task-N` to its issue (owner, 2026-12-06: delete, not freeze).
- ADR follow-ups are copied into the issues they name (Notes edit or comment) in the accepting PR.

### 7. Migration

task-107 migrates the open backlog in one PR: owner actions, a dry-run plan, apply, verification, then the docs and skills switch to issues and `backlog/` is frozen. Initial priorities: P0 the migration; P1 repository readiness (task-21…27), CI and PR checks, and the foundation tasks that block Phase B; P2 Phase B and the refinement sessions (one global, then one detailed per area); P3 platform and game features and the experiments. The owner's rule "refine before building" becomes blocked-by links: each detailed refinement is blocked by the global one *(no longer: owner, 2026-12-08, the global refinement gates neither the detailed ones nor Phase B; each detailed refinement still gates its area's work)*, and the area root tasks (task-40 and task-45 for the platform, task-62 for the first game, task-85 for the second game) are blocked by their detailed refinement, so no game or site work shows up as next before its refinement closes.

## Consequences

**Easier**

- One state for every branch, agent and device; no task-number collisions.
- Finding the next task costs one command (≈330 tokens for 10 rows) instead of ≈6,100 tokens of frontmatter; status changes are one command.
- The owner gets types, epics with progress, dependencies, a board and a roadmap, also on the phone.
- Task numbers no longer need a CI check or a reservation rule.

**Harder**

- No offline task work; agents need network and a GitHub token (they already need both for PRs).
- A PR cannot change a task and its docs atomically; it links the issue instead. The docs sweep must also search open issues (`gh issue list --search "<old value> in:body is:open"`).
- Issue text is outside `git grep` and the checkout; skills and the sweep call `gh`.
- More GitHub lock-in (already the code host); `gh issue list --json` exports everything.
- Priority labels are not an ordered field on the board (the owner chose labels over the issue field; see Revisit).
- The board's Status is only partly automatic: auto-add sets new items, built-in workflows set Done; nothing sets In Progress. The owner reads in-progress work from the "in flight" view (assignee and linked PR) or drags cards by hand.
- Part of the Project setup stays manual: the owner turns on auto-add in the UI, since the API cannot create workflows. GitHub Free allows one auto-add workflow per project, enough for one repository.
- Unverified until the first blocker closes: whether `is:blocked` drops an issue once every blocker is closed (the migration confirmed that `is:blocked` matches the 72 issues with open blockers and `-is:blocked` the 11 without). Unverified: whether a fine-grained PAT reaches a user-owned project (agents do not need it). Checked by the migration: the `parent-issue:` search qualifier does not work; sub-issues are listed with `gh issue view <epic> --json subIssues`.

**Revisit when** `gh` can set and print issue fields (then consider the Priority field instead of labels), a collaborator joins, or GitHub changes what Free personal accounts get for issues or projects.

### Follow-ups (copied into the named tasks' Notes when this ADR is accepted)

- **task-107:** run the migration as specified there.
- **task-7 / ADR-0003:** topic branch slug carries the issue number (`<type>/<N>-slug`) instead of `task-N-`; replace ADR-0003's task-5 follow-up line.
- **task-6 / ADR-0010:** "task file" becomes "task issue"; the Phase B "task lint" row becomes an issue-structure check (every open non-epic issue has one parent epic, one priority label and a milestone) or is dropped; Phase B tasks sit "under the Bootstrap epic, blocked by task-12" instead of "under task-12".
- **task-102:** its task-lint check (item 5) becomes the issue-structure check above. The skills, the reviewer agent, the PR template and `docs/standards/ai-agents.md` that task-11 added switch to issues in task-107.
- **task-26:** issue forms and `.github/ISSUE_TEMPLATE/config.yml` are done by task-107; the contributing guide points to `backlog/README.md` for issue conventions.
- **task-12:** decide whether to install Google's official `google/skills` (gcloud skill) when the Google Cloud agent setup from ADR-0012 lands; ADR-0012's `issues` toolset already covers sub-issues, types and fields, and `projects` stays off for agents.

## Owner's verdict

- **2026-12-06, first round:** the owner rejected the plain-Markdown recommendation and chose GitHub Issues (quoted in research 005 → Revision 1).
- **2026-12-06, revision 1 accepted** (owner, in chat), with the recommended answers to research 005 → "Open questions for the owner (revision 1)":
  1. **Priority:** labels `priority:p0`…`priority:p3`, not the issue field.
  2. **Epics:** one combined "Foundation and repository readiness" epic.
  3. **Types:** only `Epic` is added; no `Research` type (research stays a label). The owner has added `Epic`.
  4. **Open task files:** deleted after the migration, with `backlog/MIGRATED.md` as the map.
  5. **`project` scope:** granted (`gh auth refresh -s project`); the migration creates the Project and backfills items with `gh project item-add`; the owner turns on the auto-add workflow in the UI afterwards (no API for it).
  6. **Google Cloud skill:** Google's `google/skills` (gcloud skill) is evaluated in task-12.
  7. The agent's light choices: default-label reconciliation (`accessibility` → `a11y`, `documentation` → `docs`, `bug` and `enhancement` dropped); task-12 a `Task` under the Bootstrap epic with task-100…106 blocked by it; agents never write to the Project: confirmed.

## Revision log

- 2026-12-06, first draft (task-5): keep the plain Markdown convention as the source of truth, link tasks to branches and PRs, numbering rule for parallel work, Backlog.md board as an optional owner-chosen migration.
- 2026-12-06, revision 1 (owner's decision): GitHub Issues and one Project become the single source of truth; Backlog.md dropped; issue types, one epic per area, milestones per roadmap step, priority labels, native dependencies; migration filed as task-107. The first draft's reasoning stays in research 005 above "Revision 1".
- 2026-12-06, accepted: owner facts applied — `Epic` type added by the owner; `project` scope granted, so the migration creates the Project and backfills items, and the owner turns on auto-add afterwards (section 5).
- 2026-12-06, migration findings (task-107, #27): the `parent-issue:` qualifier does not filter, so section 4 lists an epic's children with `gh issue view --json subIssues`; `is:blocked` matches issues with open blockers (its behaviour once blockers close is still to be observed). No decision changed.
- 2026-12-10, amended in place ([#155](https://github.com/AndriiZakopets/pet-game/issues/155), ADR-0025's rule): section 3 gets the Dependabot exemption (ADR-0020); section 4 says `gh` only (ADR-0022); section 7 notes the owner's 2026-12-08 change to the refinement gates.
