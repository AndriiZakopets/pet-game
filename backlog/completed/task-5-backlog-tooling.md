---
id: task-5
title: Choose backlog tooling
status: Done
phase: A
labels: [research, process]
dependencies: []
created: 2026-12-05
---

## Goal

Decide how tasks are stored and managed in the repository so both the owner and AI agents work with them cheaply.

## Context

- `backlog/README.md` (current hand-made convention)
- `docs/adr/0003-git-workflow.md`

## Deliverables

- `docs/research/005-backlog-tooling.md`
- `docs/adr/0009-backlog-tooling.md` (Proposed)
- If a tool is adopted: existing tasks migrated, `backlog/README.md` updated. (Moved to task-107, which runs the migration.)

## Acceptance criteria

- [x] Compares Backlog.md (CLI, board, MCP), Task Master, plain Markdown convention, and GitHub Issues/Projects (as the out-of-repo baseline).
- [x] Evaluates: token cost per agent interaction, board/overview for the owner, works offline, merges cleanly across branches, MCP support, maintenance status.
- [x] Defines how a task links to its branch/PR and how status updates on merge.
- [x] Proposed ADR drafted; owner's verdict recorded. — `docs/adr/0009-backlog-tooling.md` → Status `Accepted (2026-12-06)` and "Owner's verdict" (owner, chat 2026-12-06).

## Notes

Starting hypothesis: Backlog.md; fall back to the plain convention if it adds friction.

### Work log (2026-12-06, research agent)

Evidence for the checked criteria:

- Criterion 1: `docs/research/005-backlog-tooling.md` → Options A–D and the comparison table.
- Criterion 2: same report → per-option "Fit" and the comparison table rows (token cost, owner board, offline, merges, MCP, maintenance). Token figures measured in a local spike: Backlog.md 1.57.4 on a scratch copy of `backlog/` (`task list --plain` 876 bytes; MCP `tools/list` 24 tools, 21.2 KB); current convention 1.1–4.5 KB per task, README 1.6 KB.
- Criterion 3: report → "Linking a task to its branch and PR, and status on merge"; ADR-0009 Decision sections 2–4.
- Criterion 4: `docs/adr/0009-backlog-tooling.md` drafted as Proposed; owner's verdict pending, so the criterion stays unchecked and the task stays In Progress.

No migration done (instructed). The migration is described as a follow-up task in ADR-0009 → Follow-ups; no task file was created for it, so no task number is taken while other agents add task-21 and up in parallel.

Decided by agent (2026-12-06), owner to confirm (first round; superseded by revision 1):

- Recommendation in ADR-0009: keep the plain convention; Backlog.md board only as an owner-chosen follow-up.
- Corrected the claim in `backlog/README.md` that adopting Backlog.md is "a rename at most" (the spike showed it is not); the format itself is unchanged.
- Left the "ADRs 0009–0013 are reserved" lines in `docs/ROADMAP.md` and `docs/adr/README.md` as they are: still true, and other parallel PRs edit the neighbouring rows.

Owner questions (also in the report and ADR): board via Backlog.md migration or not; Backlog.md MCP on or off; who hands out task numbers during parallel work; filename style if migrating.

Docs sweep:

- `git grep -n -i -e "backlog\.md" -e "rename at most" -e "backlog tooling" -e "0009" -e "task-5\b"`: fixed `backlog/README.md` line 3 (tool claim) and the ROADMAP A5 row; added the ADR index row. Other hits need no change: `task-12` dependency list, `task-9` criterion "backlog (if task-5 adopts a tool)" (ADR-0009 follow-up for task-9 says no tool is adopted by default; copy on acceptance), completed task-3 (history), reserved-range lines (see above).

From ADR-0012 (Accepted 2026-12-06, task-9): if the Backlog.md migration task (ADR-0009) runs, it decides between Backlog.md's CLI and its MCP server; ADR-0012 adds no backlog server.

### Revision 1 (2026-12-06, research agent): owner chose GitHub Issues

The owner rejected the plain-Markdown recommendation and decided to track tasks purely in GitHub Issues (quoted in research 005 → "Revision 1"). Work done, no migration and no issue or project created (instructed):

- `docs/research/005-backlog-tooling.md`: "Revised" header line and a dated "Revision 1" section (verified capability table, target structure, token costs, skill question, migration outline, priorities, open questions, sources); the first round is unchanged.
- `docs/adr/0009-backlog-tooling.md`: rewritten as revision 1, still Proposed, with a revision log; the first draft's decision is summarized there and its reasoning stays in research 005.
- `backlog/tasks/task-107-migrate-backlog-to-github-issues.md`: the migration task (number above task-106, added by PR #16, which merged during this work). The deliverable "If a tool is adopted: existing tasks migrated" moves to task-107.
- Read-only checks (2026-12-06): `gh --version` 2.106.1; `gh issue create/edit/list/view --help`; `gh auth status` (scopes `gist, read:org, repo, workflow`); GraphQL `repository { isPrivate hasIssuesEnabled hasProjectsEnabled owner issueTypes issueFields labels milestones issues issueTemplates }` → private, User-owned, types Task/Bug/Feature, 0 fields, 0 issues, 0 milestones, no templates; user-level `issueTypes`/`issueFields` → FORBIDDEN with this token; schema introspection of `Repository`, `Issue`, `Mutation` (sub-issue, dependency, type and field mutations exist); `gh issue list --search` with `is:blocked`, `type:`, `parent-issue:`, `field.priority:` → accepted, empty (no issues; unknown values are not rejected either). Token-cost stand-in measurements on `cli/cli` public issues.

Decided by agent (2026-12-06), confirmed by the owner 2026-12-06 (also owner questions in research 005 → revision 1):

- Priority as labels `priority:p0…p3` rather than the Priority issue field (cheapest for agents, verified today).
- One epic level; area labels dropped; milestones = roadmap steps; `Epic` the only new issue type.
- Agents never write to the Project; "in progress" = assigned + linked PR.
- Completed tasks stay as files; open task files removed after migration with `backlog/MIGRATED.md` as the map.
- No third-party GitHub skill; Google's `google/skills` passed to task-12 / task-9 as a follow-up.

Docs sweep (revision 1):

- `git grep -n -i -e "plain markdown tasks" -e "board optional" -e "backlog\.md" -e "task-N-" -e "next free N" -e "duplicate task" -e "GitHub Issues" -e "ISSUE_TEMPLATE"` over living docs (completed tasks and other research reports excluded): fixed `docs/adr/README.md` row 0009, `backlog/README.md` line 3, ROADMAP A5 row, new A5a row and the order paragraph.
- Left as they are, with reason: `backlog/README.md` file-name and format rules (stay the rule until task-107 merges); ADR-0003 lines 47 and 123 and `docs/git-workflow.md` branch slug (Proposed ADR, changed through the ADR-0009 follow-up for task-7 on acceptance); ADR-0010 task-lint lines 51, 116, 197 (follow-up for task-6); ADR-0012 lines 61 and 133 (not touched by instruction; follow-up for task-9); task-26 lines 20 and 27 (still true: "task-5 decides"; follow-up for task-26); task-7 Notes (history); research 009 (history).
- After rebasing onto `main` with PRs #12 and #16 merged: the same searches plus `-e "tasks/task-N"` over `.claude/`, `.github/`, `docs/standards/` and tasks 100–106 hit `.claude/agents/reviewer.md:12`, skills `accept-adr`, `open-pr`, `research-report`, `review-change`, `work-task`, `.github/pull_request_template.md:7`, `docs/standards/ai-agents.md:54`, task-102 lines 18 and 31. All describe the file workflow that stays in force until task-107 merges; task-107 step 7 lists each of them. Priority tables updated: task-10 is Done.

### Review r1 of PR #18 (2026-12-06)

Rebased onto `main` at 27e59a4 (PR #17: ADR-0011, ADR-0012, ADR-0014 accepted; task-8, task-9, task-18 completed). Conflicts in `docs/adr/README.md` (kept #17's "Accepted; amended by 0011" for 0008 and this PR's 0009 title) and this file (kept both Notes blocks). Changes:

- Project setup: the API has no mutation to create or enable a project workflow (schema introspection: only `deleteProjectV2Workflow`; `createProjectV2View` exists), GitHub Free allows one auto-add workflow per project, and auto-add does not backfill [research 005 → gh-autoadd]. The owner now creates the Project and turns on auto-add in the UI before the apply step; the `project` scope is optional, for views and `gh project item-add` backfill (ADR-0009 §5, task-107 steps 1.4–1.5 and 4.5, research 005).
- task-12 is a `Task` under the Bootstrap epic, not the epic; task-100…106 are blocked by task-12 (decided by agent, confirmed by the owner 2026-12-06). ADR-0010 line 72 ("under task-12") is listed in task-107 step 7 and the ADR-0009 follow-up for task-6, not edited here.
- Next-task command uses `--limit 1000`.
- Auto-add limit marked verified; `parent-issue:` marked undocumented and added to task-107 verification; first issue number #19 or later; default-label reconciliation; engineering.md rule 7 and its enforcement table added to task-107; "kept current by automation" corrected (nothing sets In Progress; an "in flight" view grouped by assignee with linked PRs); acceptance criterion for issue forms; refinement blocked-by links (task-40, task-45, task-62, task-85 behind their detailed refinement, detailed behind global).
- Priority tables: task-8, task-9, task-18 dropped from P1 (Done).
- ADR-0012 is now Accepted: ADR-0009 no longer asks to change it. Its Backlog.md lines are conditional on a migration that will not run and "no backlog server" stays true, so no amendment is needed; the Google skill follow-up moved to task-12.

Sweep (r1): `git grep -n -e "task-8\b" -e "task-9\b" -e "task-18\b" -e "#17 or" -e "who creates the Project" -e "limit 100\b"` over ADR-0009, research 005, task-107 and ROADMAP: only ROADMAP rows that #17 already marks Done remain. `git grep -n "under task-12"`: ADR-0010 lines 72 and 190 (Proposed, listed in task-107 step 7).

### Closing (2026-12-06, owner's verdict in chat)

Owner: ADR-0009 (revision 1: GitHub Issues + one Project) Accepted, with the agent's recommendations on its open questions: priority as labels; one combined foundation and repository-readiness epic; only the `Epic` type added, no `Research` type; open task files deleted after migration with `backlog/MIGRATED.md`; label reconciliation (`a11y`, `docs`; `bug` and `enhancement` dropped); task-12 a `Task` under the Bootstrap epic with task-100…106 blocked by it; Google's gcloud skill evaluated in task-12. Owner facts: the `Epic` type has been added; the owner ran `gh auth refresh -s project`; the owner turns on the auto-add workflow in the UI after the run creates the Project. The decided-by-agent items of revision 1 are confirmed; the first-round items were superseded by revision 1.

Done in the accepting PR (skill `accept-adr`): ADR-0009 status, section 5 (the run creates the Project and backfills with `gh project item-add`; the owner turns on auto-add afterwards), Owner's verdict and revision-log line; ADR index row; ROADMAP A5 row Done and the A5a order line; `backlog/README.md` line 3; research 005 owner's answers; ADR-0003 and ADR-0010 updated with ADR-0009's changes (their revision logs).

Follow-ups copied (From ADR-0009, Accepted 2026-12-06): task-107 (run the migration; owner facts; steps 1.1, 1.2, 1.4, 1.5, 4.5 and the Project criterion adjusted; still To Do, P0, no migration run); task-7 / ADR-0003 (branch slug: applied in ADR-0003); task-6 / ADR-0010 (task issue, issue-structure check, Bootstrap epic: applied in ADR-0010); task-102 (issue-structure check); task-26 (issue forms by task-107); task-12 (Google skill). From ADR-0010 (Accepted 2026-12-06) for task-5: "task lint follows the backlog format" is now task-102's issue-structure check; `work-task` switches to issues in task-107.

Docs sweep: see task-11 → "Closing".
