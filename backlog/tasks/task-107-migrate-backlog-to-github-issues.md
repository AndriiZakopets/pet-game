---
id: task-107
title: Migrate the backlog to GitHub Issues and freeze backlog/
status: To Do
phase: A
labels: [process, repo, owner-action]
dependencies: [task-5]
created: 2026-12-06
---

## Goal

Move every open task from `backlog/tasks/` into GitHub Issues with types, epics, milestones, priorities and native dependencies, add one Project as the owner's board, then switch every document and skill to issues and freeze `backlog/`, all in one PR, so the repository has exactly one task store (ADR-0009 revision 1). Top priority (P0) once the owner accepts ADR-0009.

## Context

- `docs/adr/0009-backlog-tooling.md` (revision 1): the target structure, status rules, branch naming, next-task command.
- `docs/research/005-backlog-tooling.md` → "Revision 1": verified capabilities, token costs, open questions, sources.
- `backlog/README.md` (current file format), `docs/ROADMAP.md` (phases, milestones, task rows).
- `docs/standards/engineering.md` → Documentation stays current (rules 2, 4, 5 mention `backlog/tasks/`).
- ADR-0003 and `docs/git-workflow.md` (branch slug), ADR-0010 (task lint, `work-task`), ADR-0012 (`issues` toolset, agent PAT scopes), ADR-0008 (no automation pushes to `main`).
- From task-11 (PR #16, merged): `.claude/skills/*`, `.claude/agents/reviewer.md`, `.github/pull_request_template.md`, `docs/standards/ai-agents.md`, tasks 100–106.

## Deliverables

- On GitHub (created only after the owner approves the dry-run plan):
  - issue type `Epic` (owner), labels, milestones, 6 epics, one issue per open task, extra issues for the refinement sessions, sub-issue links, blocked-by links, priority labels;
  - the Project "pet-game" with auto-add and the views from ADR-0009 section 5;
  - issue forms in `.github/ISSUE_TEMPLATE/` (task, bug, epic) and `config.yml` (blank issues per owner).
- In the repository:
  - the migration script (location decided in step 3, e.g. `scripts/backlog-migration/`) with its dry-run output committed for review; removed or kept per owner after the run;
  - `backlog/MIGRATED.md`: `task-N` → `#M` for every migrated task, and the list of completed tasks left as files;
  - `backlog/README.md` rewritten: tasks live in GitHub Issues; conventions (types, epics, milestones, labels, status, branch and PR link) and the `gh` commands (next task, start, create, link, close);
  - open task files removed (or frozen, per owner question 4); `backlog/completed/` untouched;
  - updated living docs and skills (list in step 7).

## Plan

### 1. Owner actions (before any API write)

1. Accept ADR-0009 revision 1 and answer research 005 → "Open questions for the owner (revision 1)" (priority mechanism, epics, types, delete or freeze, who creates the Project, Google Cloud skill).
2. Account settings → Planning → Issue types: add `Epic` (and `Research` if chosen). Check: `gh api graphql -f query='{ repository(owner:"AndriiZakopets", name:"pet-game"){ issueTypes(first:20){ nodes{ name } } } }'` lists it.
3. If the Priority issue field is chosen instead of labels: create or enable it (options P0–P3 or Urgent/High/Medium/Low) and make it visible on the repository; check `repository { issueFields }` is no longer empty.
4. Either create the Project "pet-game" in the UI and link the repository, or run `gh auth refresh -s project` so the script can create it (the current token has `gist, read:org, repo, workflow`).
5. Announce the freeze: no open PR may edit `backlog/tasks/` between the dry run and the merge of this PR (merge or rebase them first).

### 2. Snapshot

`git fetch origin` and work from `origin/main` at the start; record the commit SHA in Notes. The plan is generated from that snapshot only.

### 3. Dry-run script (no API calls)

A script (POSIX `sh` + `gh` + `jq`, or Node if task-12's toolchain exists; decided by the agent) that reads `backlog/tasks/*.md` and prints a reviewable plan (Markdown and JSON):

1. **Labels** to create: `priority:p0`…`priority:p3`, plus the topic labels found in frontmatter minus `epic`, `platform`, `game`, `word-game`, `bootstrap`; colors and one-line descriptions.
2. **Milestones**: `A`, `A12+`, `B`, `C1`…`C6`, `D1`…`D5`, `F1`…`F5`, each with its ROADMAP "Delivers" text; task → milestone from the ROADMAP tables.
3. **Epics** (type `Epic`): Foundation and repository readiness; Bootstrap (Phase B); Platform and site (C1); Room platform (C2–C6); First game (Phase D); Second game (Phase F). Each body: scope, ROADMAP section link, milestones.
4. **Issues**, in ascending task number: title; type (`Feature` for player-visible behaviour in phases C, D, F without `research`, `owner-decision` or `design`; `Task` otherwise; agent lists every choice for review); parent epic; milestone; labels; priority; body = the file's sections without frontmatter, with:
   - relative links rewritten to absolute `https://github.com/AndriiZakopets/pet-game/blob/main/...` URLs;
   - mentions of open tasks (`task-M`) rewritten to `#X` after numbers are known (second pass), completed tasks linked to their file in `backlog/completed/`;
   - a footer: `Migrated from backlog/tasks/task-N-slug.md at <sha>; created <date>.`
5. **Dependencies**: every `dependencies` entry → blocked-by edge if the target is open, dropped (listed) if it is completed; fail if a target exists nowhere.
6. **Refinement issues** (type `Task`, label `owner-decision`, P2): "Global refinement: platform, site and both games" (parent: Platform and site, or the owner's choice); then "Detailed refinement: platform and site", "Detailed refinement: first game", "Detailed refinement: second game", each blocked by the global one, each a sub-issue of its epic.
7. **Priorities** (initial; the owner may change any before apply):

   | Priority | Issues |
   |---|---|
   | p0 | this task (create its issue first and close it with this PR) |
   | p1 | task-21…27 (repository readiness); task-102 and task-103 (docs-drift, commit and PR checks); task-5…9 and task-11 (they block Phase B; task-10 is done) and task-18 |
   | p2 | task-12, task-100, 101, 104, 105, 106 (Phase B); the four refinement issues |
   | p3 | task-40…61 (platform), task-62…84 (first game), task-85…99 (second game), task-15, task-16 (experiments) |

8. Checks the dry run fails on: two tasks with the same id; a task with no milestone or no epic; an issue body over 65,536 characters; more than 100 children for an epic; more than 50 blockers or blocked issues for one issue.

Commit the script and its dry-run output; the owner reviews the plan in the PR.

### 4. Apply (after the owner approves the plan)

Idempotent and resumable: the script writes each created number to the mapping file as it goes and skips what exists. Throttle to about one write per second (GitHub's secondary limits on content creation; exact figures unverified).

1. Labels, then milestones.
2. Epics, then issues in task-number order (`gh issue create --type --parent --milestone --label --body-file`).
3. Second pass: rewrite `task-M` mentions to `#X` in bodies (`gh issue edit --body-file`).
4. Blocked-by edges (`gh issue edit N --add-blocked-by ...`).
5. Project: create or reuse, add all issues, auto-add workflow for this repository's issues, views (board by Status, table grouped by parent issue, roadmap by milestone); confirm the default "closed → Done" and "merged → Done" workflows are on.
6. Issue forms and `config.yml`.

### 5. Verification

- Open task files in the snapshot = migrated issues (excluding epics and refinement issues); counts in Notes.
- Every open non-epic issue has exactly one parent epic, one priority label and one milestone (`gh issue list --json number,parent,labels,milestone` + `jq`).
- Every dependency edge of the snapshot is present (`--json blockedBy` per issue) or listed as dropped because its target was completed.
- Each epic's sub-issue count matches the plan.
- The next-task command from ADR-0009 section 4 returns p1 tasks (repository readiness) first.
- `is:blocked` behaviour: find a blocked issue, confirm it appears with `is:blocked`; after the first blocker closes, confirm the dependent drops out. If it does not, change the next-task command to filter `blockedBy` by state with `jq` and record that.
- Spot-check five bodies: links resolve, acceptance-criteria task lists render, footer present.

### 6. Freeze `backlog/`

- Remove the open task files (or add a "Frozen — moved to #M" banner, per owner).
- Add `backlog/MIGRATED.md`.
- Rewrite `backlog/README.md` as described in Deliverables.

### 7. Switch documents and skills to issues

Each in this PR, followed by a `git grep` sweep (`task-[0-9]`, `backlog/tasks`, `backlog/README`, `task file`, `dependencies:`, `status: In Progress`, `next free N`):

- `AGENTS.md`: Map line for the backlog; "Working a task" steps (read the issue, assign yourself, `Closes #N` / `Refs #N`, new ideas become issues); stage line ("Work moves through backlog tasks").
- `docs/ROADMAP.md`: replace per-task rows with epic and milestone links; keep phases, order and dependencies between milestones.
- `docs/standards/engineering.md` rules 2, 4, 5: the sweep covers open issues (`gh issue list --search "<old value> in:body is:open"`), follow-ups go into issues, completed tasks are closed issues plus `backlog/completed/` history.
- `docs/research/README.md`: report numbering (keep `NNN` sequential; header `Issue: #N` instead of `Task: task-N`).
- `docs/adr/README.md` and `docs/adr/template.md`: follow-ups name issues.
- `docs/git-workflow.md`, ADR-0003 (via task-7 or its acceptance PR): branch `<type>/<N>-slug`.
- `.claude/skills/work-task`, `open-pr`, `docs-sweep`, `accept-adr`, `write-spec`, `research-report`, `review-change`, `.claude/agents/reviewer.md`, `.github/pull_request_template.md` and `docs/standards/ai-agents.md` (topic branch rule): issue commands instead of file edits; `open-pr` writes `Closes #N` or `Refs #N`.
- Open tasks whose text assumes task files (now issue bodies): task-27 (backlog consistency job becomes the issue-structure check or is dropped), task-102, task-26 (issue templates done here), task-11, task-12.
- ADR follow-ups of ADR-0009 copied into the issues they name.

### 8. PR and close

PR body: `Closes #<this task's issue>`, the dry-run plan link, verification output, sweep, owner questions. After merge: `gh issue list` is the only task list.

## Acceptance criteria

- [ ] The dry-run plan is committed and the owner approved it before any issue was created (approval quoted in Notes).
- [ ] Every open task in the snapshot has exactly one issue, recorded in `backlog/MIGRATED.md` (counts in Notes).
- [ ] Every open non-epic issue has one parent epic, one priority label and one milestone (command and output in Notes).
- [ ] Every dependency of the snapshot is a blocked-by link or listed as dropped because the target was completed (command and output in Notes).
- [ ] The next-task command from ADR-0009 returns the top-priority unblocked tasks (output in Notes); the `is:blocked` behaviour is recorded.
- [ ] The Project exists with auto-add and the three views; closing an issue moves it to Done (screenshot or `gh project item-list` output in Notes).
- [ ] `backlog/tasks/` holds no live task (removed or frozen per owner); `backlog/README.md` describes the issue workflow; `git grep` for the old terms finds no living doc that still points to task files (searches in Notes).
- [ ] Skills, PR template, AGENTS.md, ROADMAP and engineering.md describe the issue workflow.

## Notes

- Filed by the task-5 revision (2026-12-06) after the owner chose GitHub Issues. Number taken above task-106 (from PR #16, merged during this work), the highest in `backlog/tasks/` and `backlog/completed/`.
- Issues share the number sequence with PRs: the first new issue is #17 or later, so `task-N` and `#N` never match; always go through `backlog/MIGRATED.md`.
- Do not migrate `backlog/completed/`; dependencies on completed tasks are dropped.
- Agents never need the `project` scope after the migration; only this task's run may need it.
- Unverified until this task runs: creating issue types through the API with a personal-account token; the auto-add workflow limit on Free; whether `is:blocked` ignores closed blockers.
