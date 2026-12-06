---
id: task-107
title: Migrate the backlog to GitHub Issues and freeze backlog/
status: In Progress
phase: A
labels: [process, repo, owner-action]
dependencies: [task-5]
created: 2026-12-06
---

## Goal

Move every open task from `backlog/tasks/` into GitHub Issues with types, epics, milestones, priorities and native dependencies, add one Project as the owner's board, then switch every document and skill to issues and freeze `backlog/`, all in one PR, so the repository has exactly one task store (ADR-0009 revision 1). Top priority: P0 (ADR-0009 Accepted 2026-12-06).

## Context

- `docs/adr/0009-backlog-tooling.md` (revision 1): the target structure, status rules, branch naming, next-task command.
- `docs/research/005-backlog-tooling.md` → "Revision 1": verified capabilities, token costs, open questions, sources.
- `backlog/README.md` (current file format), `docs/ROADMAP.md` (phases, milestones, task rows).
- `docs/standards/engineering.md` → Documentation stays current (rules 2, 4, 5 mention `backlog/tasks/`; rule 7's drift checks, defined in task-102, lint task files) and its enforcement table, whose rows link `backlog/tasks/task-10x` files.
- ADR-0003 and `docs/git-workflow.md` (branch slug), ADR-0010 (task lint, `work-task`), ADR-0012 (`issues` toolset, agent PAT scopes), ADR-0008 (no automation pushes to `main`).
- From task-11 (PR #16, merged): `.claude/skills/*`, `.claude/agents/reviewer.md`, `.github/pull_request_template.md`, `docs/standards/ai-agents.md`, tasks 100–106.

## Deliverables

- On GitHub (created only after the owner approves the dry-run plan):
  - issue type `Epic` (owner), labels, milestones, 6 epics, one issue per open task, extra issues for the refinement sessions, sub-issue links, blocked-by links, priority labels;
  - the Project "pet-game" (created by the migration run with the owner's `project` scope; auto-add turned on by the owner in the UI, step 1.4) and the views from ADR-0009 section 5;
  - issue forms in `.github/ISSUE_TEMPLATE/` (task, bug, epic) and `config.yml` (blank issues per owner).
- In the repository:
  - the migration script (location decided in step 3, e.g. `scripts/backlog-migration/`) with its dry-run output committed for review; removed or kept per owner after the run;
  - `backlog/MIGRATED.md`: `task-N` → `#M` for every migrated task, and the list of completed tasks left as files;
  - `backlog/README.md` rewritten: tasks live in GitHub Issues; conventions (types, epics, milestones, labels, status, branch and PR link) and the `gh` commands (next task, start, create, link, close);
  - open task files removed (owner, 2026-12-06); `backlog/completed/` untouched;
  - updated living docs and skills (list in step 7).

## Plan

### 1. Owner actions (before any API write, except 1.4 after apply)

1. Accept ADR-0009 revision 1 and answer research 005 → "Open questions for the owner (revision 1)". **Done 2026-12-06:** labels, one combined foundation epic, `Epic` only, delete with `backlog/MIGRATED.md`, `project` scope granted, Google Cloud skill evaluated in task-12.
2. Account settings → Planning → Issue types: add `Epic`. **Done by the owner 2026-12-06**; the agent still checks: `gh api graphql -f query='{ repository(owner:"AndriiZakopets", name:"pet-game"){ issueTypes(first:20){ nodes{ name } } } }'` lists it.
3. Not applicable (owner chose labels, 2026-12-06).
4. **Turn on the Project's auto-add workflow for `repo:AndriiZakopets/pet-game is:issue` in the UI once the migration run has created the Project (step 4.5).** The API has no mutation to create or enable a project workflow (only `deleteProjectV2Workflow`), and GitHub Free allows one auto-add workflow per project. Auto-add does not backfill, so the run's `gh project item-add` covers every issue created before auto-add is on. Confirm the default "closed → Done" and "merged → Done" workflows are on. Owner action, after apply.
5. `gh auth refresh -s project` so the run can create the Project (`gh project create`), the views (`createProjectV2View`) and add items (`gh project item-add`). **Done by the owner 2026-12-06**; the agent checks the scope with `gh auth status` before apply.
6. Announce the freeze: no open PR may edit `backlog/tasks/` between the dry run and the merge of this PR (merge or rebase them first).

### 2. Snapshot

`git fetch origin` and work from `origin/main` at the start; record the commit SHA in Notes. The plan is generated from that snapshot only.

### 3. Dry-run script (no API calls)

A script (POSIX `sh` + `gh` + `jq`, or Node if task-12's toolchain exists; decided by the agent) that reads `backlog/tasks/*.md` and prints a reviewable plan (Markdown and JSON):

1. **Labels** to create: `priority:p0`…`priority:p3`, plus the topic labels found in frontmatter minus `epic`, `platform`, `game`, `word-game`, `bootstrap`; colors and one-line descriptions. Reconcile the repository's 10 default labels (decided by agent, confirmed by the owner 2026-12-06): rename `accessibility` → `a11y` and `documentation` → `docs` (rename keeps any existing use), delete `bug` and `enhancement` (the `Bug` and `Feature` types replace them), keep `duplicate`, `invalid`, `wontfix`, `question`, `good first issue`, `help wanted`.
2. **Milestones**: `A`, `A12+`, `B`, `C1`…`C6`, `D1`…`D5`, `F1`…`F5`, each with its ROADMAP "Delivers" text; task → milestone from the ROADMAP tables.
3. **Epics** (type `Epic`): Foundation and repository readiness; Bootstrap (Phase B); Platform and site (C1); Room platform (C2–C6); First game (Phase D); Second game (Phase F). Each body: scope, ROADMAP section link, milestones. task-12 (walking skeleton) is **not** the Bootstrap epic: it becomes a `Task` under it, alongside task-100…106 (decided by agent, confirmed by the owner 2026-12-06).
4. **Issues**, in ascending task number: title; type (`Feature` for player-visible behaviour in phases C, D, F without `research`, `owner-decision` or `design`; `Task` otherwise; agent lists every choice for review); parent epic; milestone; labels; priority; body = the file's sections without frontmatter, with:
   - relative links rewritten to absolute `https://github.com/AndriiZakopets/pet-game/blob/main/...` URLs;
   - mentions of open tasks (`task-M`) rewritten to `#X` after numbers are known (second pass), completed tasks linked to their file in `backlog/completed/`;
   - a footer: `Migrated from backlog/tasks/task-N-slug.md at <sha>; created <date>.`
5. **Dependencies**: every `dependencies` entry → blocked-by edge if the target is open, dropped (listed) if it is completed; fail if a target exists nowhere. Added edges, listed separately in the plan:
   - task-100…106 each blocked by task-12 (they need its pnpm toolchain and `ci.yml`), so task-102 and task-103 keep p1 but do not show as next until task-12 closes;
   - refinement before building (owner's rule): task-40 and task-45 blocked by "Detailed refinement: platform and site", task-62 by "Detailed refinement: first game", task-85 by "Detailed refinement: second game"; each detailed refinement blocked by the global one.
6. **Refinement issues** (type `Task`, label `owner-decision`, P2): "Global refinement: platform, site and both games" (parent: Platform and site, or the owner's choice); then "Detailed refinement: platform and site", "Detailed refinement: first game", "Detailed refinement: second game", each blocked by the global one, each a sub-issue of its epic.
7. **Priorities** (initial; the owner may change any before apply):

   | Priority | Issues |
   |---|---|
   | p0 | this task (create its issue first and close it with this PR) |
   | p1 | task-21…27 (repository readiness); task-102 and task-103 (docs-drift, commit and PR checks; blocked by task-12) (task-5, 6, 7, 8, 9, 10, 11 and 18 are done) |
   | p2 | task-12, task-100, 101, 104, 105, 106 (Phase B); the four refinement issues |
   | p3 | task-40…61 (platform), task-62…84 (first game), task-85…99 (second game), task-108 (Spec Kit trial; Platform and site epic, milestone C1), task-15, task-16 (experiments) |

8. Checks the dry run fails on: two tasks with the same id; a task with no milestone or no epic; an issue body over 65,536 characters; more than 100 children for an epic; more than 50 blockers or blocked issues for one issue.

Commit the script and its dry-run output; the owner reviews the plan in the PR.

### 4. Apply (after the owner approves the plan)

Idempotent and resumable: the script writes each created number to the mapping file as it goes and skips what exists. Throttle to about one write per second (GitHub's secondary limits on content creation; exact figures unverified).

1. Labels, then milestones.
2. Epics, then issues in task-number order (`gh issue create --type --parent --milestone --label --body-file`).
3. Second pass: rewrite `task-M` mentions to `#X` in bodies (`gh issue edit --body-file`).
4. Blocked-by edges (`gh issue edit N --add-blocked-by ...`).
5. Project: create the user-level Project "pet-game" if it does not exist (`gh project create --owner AndriiZakopets --title pet-game`) and link it to the repository; add every created issue with `gh project item-add` (idempotent; auto-add is not on yet); create the views with `createProjectV2View` — board by Status, table grouped by parent issue, roadmap by milestone, and an "in flight" table grouped by assignee showing linked pull requests (the owner's in-progress signal; nothing sets In Progress automatically). Then ask the owner to turn on auto-add (step 1.4) and re-check membership after it.
6. Issue forms and `config.yml`.

### 5. Verification

- Open task files in the snapshot = migrated issues (excluding epics and refinement issues); counts in Notes.
- Every open non-epic issue has exactly one parent epic, one priority label and one milestone (`gh issue list --json number,parent,labels,milestone` + `jq`).
- Every dependency edge of the snapshot is present (`--json blockedBy` per issue) or listed as dropped because its target was completed.
- Each epic's sub-issue count matches the plan.
- `parent-issue:AndriiZakopets/pet-game#<epic>` (undocumented qualifier) returns exactly that epic's children; if not, record it and drop the qualifier from ADR-0009 and the skills.
- Every issue is in the Project (count of project items = count of issues).
- The next-task command from ADR-0009 section 4 returns p1 tasks (repository readiness) first.
- `is:blocked` behaviour: find a blocked issue, confirm it appears with `is:blocked`; after the first blocker closes, confirm the dependent drops out. If it does not, change the next-task command to filter `blockedBy` by state with `jq` and record that.
- Spot-check five bodies: links resolve, acceptance-criteria task lists render, footer present.

### 6. Freeze `backlog/`

- Remove the open task files (owner, 2026-12-06: delete, not freeze).
- Add `backlog/MIGRATED.md`.
- Rewrite `backlog/README.md` as described in Deliverables.

### 7. Switch documents and skills to issues

Each in this PR, followed by a `git grep` sweep (`task-[0-9]`, `backlog/tasks`, `backlog/README`, `task file`, `dependencies:`, `status: In Progress`, `next free N`):

- `AGENTS.md`: Map line for the backlog; "Working a task" steps (read the issue, assign yourself, `Closes #N` / `Refs #N`, new ideas become issues); stage line ("Work moves through backlog tasks").
- `docs/ROADMAP.md`: replace per-task rows with epic and milestone links; keep phases, order and dependencies between milestones.
- `docs/standards/engineering.md` rules 2, 4, 5: the sweep covers open issues (`gh issue list --search "<old value> in:body is:open"`), follow-ups go into issues, completed tasks are closed issues plus `backlog/completed/` history; rule 7 (drift checks, task-102): the task-file lint becomes the issue-structure check; the enforcement table's links to `backlog/tasks/task-10x` become issue links; Testing hygiene "a skipped test names a backlog task" becomes "an issue".
- `docs/research/README.md`: report numbering (keep `NNN` sequential; header `Issue: #N` instead of `Task: task-N`).
- `docs/adr/README.md` and `docs/adr/template.md`: follow-ups name issues.
- `docs/git-workflow.md`: branch `<type>/<N>-slug` (ADR-0003 already says so since its acceptance, 2026-12-06).
- `.claude/skills/work-task`, `open-pr`, `docs-sweep`, `accept-adr`, `write-spec`, `research-report`, `review-change`, `.claude/agents/reviewer.md`, `.github/pull_request_template.md` and `docs/standards/ai-agents.md` (topic branch rule): issue commands instead of file edits; `open-pr` writes `Closes #N` or `Refs #N`.
- Open tasks whose text assumes task files (now issue bodies): task-27 (backlog consistency job becomes the issue-structure check or is dropped), task-102, task-26 (issue templates done here), task-11, task-12.
- ADR-0010: done in its acceptance PR (2026-12-06): "under the Bootstrap epic, blocked by task-12", issue-structure check row.
- ADR follow-ups of ADR-0009 copied into the issues they name.

### 8. PR and close

PR body: `Closes #<this task's issue>`, the dry-run plan link, verification output, sweep, owner questions. After merge: `gh issue list` is the only task list.

## Acceptance criteria

- [ ] The dry-run plan is committed and the owner approved it before any issue was created (approval quoted in Notes).
- [ ] Every open task in the snapshot has exactly one issue, recorded in `backlog/MIGRATED.md` (counts in Notes).
- [ ] Every open non-epic issue has one parent epic, one priority label and one milestone (command and output in Notes).
- [ ] Every dependency of the snapshot is a blocked-by link or listed as dropped because the target was completed (command and output in Notes).
- [ ] The next-task command from ADR-0009 returns the top-priority unblocked tasks (output in Notes); the `is:blocked` behaviour is recorded.
- [ ] The Project exists (created by the run), every issue is an item (added with `gh project item-add`), the owner has turned on auto-add and a test issue created afterwards lands in the Project by itself, the four views exist, and closing an issue moves it to Done (screenshot or `gh project item-list` output in Notes).
- [ ] Issue forms for task, bug and epic exist in `.github/ISSUE_TEMPLATE/` with `config.yml`, and opening a new issue on GitHub offers them (screenshot in Notes).
- [ ] `backlog/tasks/` holds no task file (removed); `backlog/README.md` describes the issue workflow; `git grep` for the old terms finds no living doc that still points to task files (searches in Notes).
- [ ] Skills, PR template, AGENTS.md, ROADMAP and engineering.md describe the issue workflow.

## Notes

- Filed by the task-5 revision (2026-12-06) after the owner chose GitHub Issues. Number taken above task-106 (from PR #16, merged during this work), the highest in `backlog/tasks/` and `backlog/completed/`.
- Issues share the number sequence with PRs: the first new issue is #19 or later (PRs #1…#18 exist), so `task-N` and `#N` never match; always go through `backlog/MIGRATED.md`.
- Do not migrate `backlog/completed/`; dependencies on completed tasks are dropped.
- Agents never need the `project` scope after the migration; only this task's run uses it (create the Project, views, `item-add`).
- Unverified until this task runs: creating issue types through the API with a personal-account token; whether `is:blocked` ignores closed blockers; whether the undocumented `parent-issue:` qualifier works. Verified: GitHub Free allows one auto-add workflow per project, and the API cannot create one.

From ADR-0009 (Accepted 2026-12-06):
- Run the migration as specified here. Owner answers (2026-12-06): priority as labels; one combined "Foundation and repository readiness" epic; only the `Epic` type added (no `Research`); open task files deleted with `backlog/MIGRATED.md`; default-label reconciliation as planned; task-12 a `Task` under the Bootstrap epic with task-100…106 blocked by it; the Google Cloud skill is evaluated in task-12.
- Owner facts (2026-12-06): the `Epic` issue type has been added (step 1.2 done); the owner ran `gh auth refresh -s project`, so the token has the `project` scope (step 1.5 done) and the migration creates the Project and backfills items with `gh project item-add`; the owner turns on the auto-add workflow in the UI afterwards (no API for it). Steps 1.4, 1.5, 4.5 and the Project criterion are adjusted to match.
- Still To Do, P0: no migration was run by the accepting PR.

From ADR-0003 (Accepted 2026-12-06), replacing its task-5 follow-up: task ↔ branch/PR link uses the branch slug `<type>/<N>-<slug>` (issue number) and `Closes #N` / `Refs #N` in the PR body. ADR-0003's branch table already says so; `docs/git-workflow.md` and `docs/standards/ai-agents.md` (branch rule 1) switch in step 7.

From ADR-0010 (Accepted 2026-12-06): its "task file" → "task issue", the issue-structure check instead of task lint, and "under the Bootstrap epic, blocked by task-12" are already applied in ADR-0010 by the accepting PR; step 7's ADR-0010 item is done. New task-108 (Spec Kit trial) is open and migrates with the rest (P3, Phase C).

### Phase 1: checks, snapshot, dry run (2026-12-06)

Scope of this phase: plan steps 1–3 only. No GitHub write except the branch push and a draft PR; apply (step 4) waits for the owner's approval of the plan.

- **Step 1.2 check** (`gh api graphql -f query='{ repository(owner:"AndriiZakopets", name:"pet-game"){ issueTypes(first:20){ nodes{ name } } } }'`): `{"data":{"repository":{"issueTypes":{"nodes":[{"name":"Task"},{"name":"Bug"},{"name":"Feature"},{"name":"Epic"}]}}}}` — `Epic` present.
- **Step 1.5 check** (`gh auth status`, token masked): `Logged in to github.com account AndriiZakopets (keyring)`, `Token scopes: 'gist', 'project', 'read:org', 'repo', 'workflow'` — `project` present.
- Repository state before apply (read-only): `gh label list` shows the 10 defaults (`accessibility`, `bug`, `documentation`, `duplicate`, `enhancement`, `good first issue`, `help wanted`, `invalid`, `question`, `wontfix`); milestones 0; issues 0; pull requests 19 (so the first issue is #20 or later; the dry-run PR takes the next number).
- **Step 2 snapshot:** `origin/main` = `5215e8b46d526b463a4b8a40d760484554d93d52` (2026-12-06): 79 open task files, 17 completed.
- **Step 3 script:** `scripts/backlog-migration/` (Node 24, no dependencies; `jq` is not installed on the owner's machine and task-12's toolchain does not exist yet; decided by agent 2026-12-06, owner to confirm). `node scripts/backlog-migration/migrate.mjs --snapshot 5215e8b46d526b463a4b8a40d760484554d93d52` → `89 issues, 135 edges, 0 warnings` (after review r1), all 9 checks pass; `node --test scripts/backlog-migration/plan.test.mjs scripts/backlog-migration/test/apply.test.mjs` → 11 pass, 0 fail (after review r1). Plan: `scripts/backlog-migration/plan.md` (owner summary on top) and `plan.json` (what `--apply` executes).
- **Plan totals:** 6 epics + 79 tasks + 4 refinement issues = 89 issues; 34 `Feature`, 49 `Task` (plus 6 `Epic`); p0 1, p1 9, p2 10, p3 63; 44 labels created, 2 renamed, 2 deleted, 6 kept; 19 milestones; 135 blocked-by edges (119 from frontmatter, 16 added); 23 frontmatter dependencies dropped (target completed).
- **Decided by agent (2026-12-06), owner to confirm:**
  - `phase-b` (7 tasks) is not migrated as a label: it is a phase label and ADR-0009 §1 has none; milestone B carries it. `accessibility` in task-106 maps to `a11y`.
  - Feature vs Task: rule plus 11 overrides to `Task` for developer-facing work in phases C, D, F (task-45, 51, 59, 61, 66, 67, 71, 76, 83, 93, 98); `content` also forces `Task` (ADR-0009 §1 lists content under `Task`). Full list in `plan.md` → Feature vs Task.
  - Milestones of the refinement issues: global and platform → C1, first game → D1, second game → F1. Global refinement's parent: Platform and site (task default).
  - task-107's issue is created first (right after the epics), then tasks in ascending number, then the refinement issues.
  - Project views: the API cannot set grouping, so the owner sets group-by and roadmap markers in the UI (listed in `plan.md` → Project).
- **Refinement gaps (resolved in review r1, in the plan for the owner's approval):** task-66 (determinism harness, D2) and task-108 (Spec Kit trial) depended only on task-12, so they would have shown as next before their refinement closed, against ADR-0009 §7. Added: task-66 blocked by "Detailed refinement: first game" (this also gates task-67, which depends only on task-66) and task-108 blocked by "Detailed refinement: platform and site".
- **Review r1 (PR #20) fixes:** apply creates issues with title, body, milestone and labels only and sets type, parent, milestone and labels in a tracked metadata step for every issue, new or found again (gh 2.106.1 sets `--type`/`--parent` in a second request, so an interruption could leave an issue without them); pacing counts GitHub writes (≈1 per 1.1 s, ≤ 450 per rolling hour, retry with back-off on secondary rate limits; ≈625 writes, about 70 minutes); `-R owner/repo` on every repository command, owner and repo overridable by environment; apply tests against a fake `gh` (order, resume without duplicates, blocked-by batching, rename target created when the source is missing, rate-limit retry); a missing rename source creates the target label; closed projects are searched, the default "View 1" is renamed, the "In flight" filter is set with `updateProjectV2View`; ranges become explicit issue lists. Not rehearsed against a real repository (creating repositories on the owner's account is not allowed).
- task-107's own issue body is generated from the snapshot (status To Do, no Phase 1 notes); this PR closes that issue, so it is not refreshed.
- Docs sweep for this phase: no value, term or rule changed yet (the plan is a proposal); only this task's status and its ROADMAP row (`In Progress — dry-run plan in review`). The full sweep runs in step 7.
