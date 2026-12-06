# 005: Backlog tooling

- Task: task-5
- Date: 2026-12-06
- Outcome: [ADR-0009](../adr/0009-backlog-tooling.md) **Proposed**
- Revised: 2026-12-06, after the owner's decision to track tasks in GitHub Issues (see "Revision 1" at the end; the sections before it are the first round and stay as they were)

## Question

How are tasks stored and managed so that the owner and AI agents can both work with them cheaply? Concretely, for each option:

- token cost per agent interaction (read a task, change its status, see the whole backlog);
- a board or overview for the owner;
- works offline;
- merges cleanly across parallel branches (several agents add and edit tasks at once);
- MCP support;
- maintenance status;

and, whatever the tool: how a task links to its branch and PR, and how its status changes when the PR merges.

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| ≤ $30/month in total, AI subscription included | VISION | The tool must be free. No hosted tracker on a paid seat. |
| Solo developer working mostly through AI agents, often several agents in parallel worktrees | VISION, ROADMAP | Agent token cost and parallel-branch merges matter more than team features. |
| Documentation is always current; a change updates its docs in the same PR | `engineering.md` → Documentation stays current | Tasks are part of the docs sweep (`git grep` over `backlog/tasks/`). Tasks out of the repository fall out of the sweep and out of the PR. |
| Work reaches `main` only through a PR; topic branches; `next` integration branch proposed | AGENTS.md, ADR-0003 (Proposed, task-7), ADR-0008 | Any "status on merge" rule must hold when the PR merges into `main`; nothing may depend on a merge into `next`. |
| GitHub Free, private repository, no branch protection or required checks | ADR-0008 | Automation that edits `main` (for example a bot that moves task files after a merge) would need a token that pushes to `main`, which the local hooks and AGENTS.md forbid for agents. |
| Production changes only through CI/CD; secrets in a secret manager | AGENTS.md | A tracker that needs an AI API key or a GitHub token adds a secret to manage. |
| One monorepo with the docs | ADR-0015 | In-repo tasks live next to the code and docs they describe. |

## The current convention, measured

`backlog/README.md` defines one Markdown file per task with YAML frontmatter (`id`, `title`, `status`, `phase`, `labels`, `dependencies`, `created`) and the sections Goal, Context, Deliverables, Acceptance criteria, Notes. Finished tasks move to `backlog/completed/`.

Measured on `main` at e8154c9 (2026-12-06): 11 open task files, 1.1–4.5 KB each (median 2.0 KB); `backlog/README.md` is 1.6 KB. With the usual estimate of about 4 characters per token, reading the rules plus one task costs about **900 tokens**; a status change is one small file edit.

## Options

### A. Backlog.md (CLI, board, MCP)

**What it is.** A local-first, MIT-licensed task manager that keeps every task as a Markdown file with YAML frontmatter in the repository: "no server, no account, no telemetry" [bl-readme]. Installed from npm, Bun, Homebrew or Nix (`npm i -g backlog.md`) [bl-readme]. Has a terminal Kanban board (`backlog board`), a local web UI (`backlog browser`, bound to 127.0.0.1) and a static board export [bl-readme], plus an MCP server (`backlog mcp start`) [bl-readme].

**Maintenance.** v1.57.4, 22 Nov 2026; six releases (v1.56.0–v1.57.4) on 21–22 Nov after a month without one (previous: v1.55.3, 23 Oct) [bl-releases]. 7.6k stars, 95 open issues [bl-readme]. Free.

**On-disk format** (read from the project's own dogfooded backlog and source [bl-task-example], [bl-parser], [bl-ops], [bl-constants]):

- filename `<id> - <Title-With-Hyphens>.md` (spaces around the dash); tasks are found by the glob `<prefix>-*.md`, and the ID comes from frontmatter `id`, not the filename;
- frontmatter `id`, `title`, `status`, `assignee`, `created_date`, `updated_date`, `labels`, `dependencies`, `priority`, plus optional keys (`milestone`, `references`, `parent_task_id`, …);
- sections `## Description`, `## Acceptance Criteria` wrapped in `<!-- AC:BEGIN -->` / `<!-- AC:END -->` with numbered items `- [ ] #1 …`, implementation plan and notes sections;
- finished tasks go to `archive/tasks/`; `completed/` is read as a legacy archive location until `backlog doctor --fix` moves it.
- Config is optional; defaults include `statuses: [To Do, In Progress, Done]`, `remoteOperations: true` (git fetch), `checkActiveBranches: true` (reads task state from branches active in the last 30 days), `autoCommit: false`, and an `onStatusChange` shell hook [bl-config].

**Spike on our backlog (2026-12-06, local only, in a scratch copy).** Backlog.md 1.57.4 installed into a scratch folder with npm; `backlog/` copied into a throwaway git repository with a minimal `config.yml` (`task_prefix: task`, `remote_operations: false`, `check_active_branches: false`). Results:

| Check | Result |
|---|---|
| `backlog task list --plain` | Lists all 11 open tasks with acceptance-criteria counts (e.g. `TASK-18 … (ac: 1/3)`); `completed/` tasks are treated as archived. Output 876 bytes (≈220 tokens) for the whole backlog. |
| `backlog task view task-5 --plain` | Shows title, status, labels, dependency graph (`TASK-12` depends on it) and our acceptance criteria numbered `#1…#4`. **Goal, Context, Deliverables and Notes are not shown** ("Description: No description provided"); `Created` is empty because we use `created`, not `created_date`. |
| `backlog task edit task-5 -s "In Progress" --check-ac 1` | Works, but rewrites the file: adds `assignee: []`, `created_date: ''`, `updated_date`, turns `labels: [a, b]` into a block list, moves `phase` below the known keys (unknown keys are kept), and **moves the acceptance criteria to the end of the file inside `AC:BEGIN/END` markers**. A one-line status change became a 26-line diff. |
| `backlog task create "Probe new task"` | Takes the next free ID across `tasks/` and `completed/` (task-21, same rule as ours) and names the file `task-21 - Probe-new-task.md`. |
| `backlog board export` | Markdown Kanban table, To Do / In Progress / Done columns. |
| `backlog mcp start`, `tools/list` | **24 tools, 21.2 KB of tool definitions (≈5,300 tokens)** loaded per session unless the client defers MCP tool loading; tools cover tasks, milestones, documents and definition-of-done defaults. Also 5 workflow-guide resources. |

**Fit.**

- Token cost: the CLI is cheap (a whole-backlog list ≈220 tokens; an edit is one short command). The MCP server costs ≈5,300 tokens of tool definitions per session before any work, more than reading the README and two task files by hand.
- Board: yes, terminal and local web, offline. The best owner overview of the in-repo options.
- Offline: yes with `remoteOperations: false` [bl-config].
- Merges: same per-file model as today, so different tasks never conflict. Two risks: tool edits rewrite whole frontmatter blocks, so two branches touching the same task conflict more often than with hand edits; and two branches creating a task in parallel still pick the same next ID. Backlog.md detects this (cross-branch ID check, `backlog doctor --fix` renumbers) [bl-cli]; it does not prevent it.
- Cross-branch status: `checkActiveBranches` shows what other branches say about a task, which addresses "In Progress lives only on the topic branch" (see Linking below). It needs `git fetch` (`remoteOperations: true`) [bl-config].
- Our format is **not** "a rename at most" away (as `backlog/README.md` claimed): Goal/Context/Deliverables/Notes must move into Backlog.md's sections to be visible through the tool, acceptance criteria need the markers, `created` becomes `created_date`, `completed/` becomes `archive/tasks/`. Agents that read files directly see everything either way.
- Risks: a new tool dependency that ships in bursts (six releases in two days in November, after a month without one), so pin the version and expect format or CLI changes between bursts [bl-releases]; filenames with spaces (quoting in shell commands); `backlog init` offers to write its own instructions into AGENTS.md, which would collide with our rules [bl-cli].

### B. Task Master (`task-master-ai`)

**What it is.** An AI-driven task manager: parses a PRD into tasks, expands tasks into subtasks, analyses complexity [tm-readme]. Storage is JSON: `tasks.json` for the default tag, `tasks_<tag>.json` for each named tag [tm-tags]; per-task text files are a generated export [tm-structure].

**Maintenance.** Latest release 0.43.1, 31 Mar 2026; no release in the eight months since (inferred from the releases page, which omits the year) [tm-releases]. 28.6k stars, 163 open issues [tm-readme]. **License: MIT with the Commons Clause** (no selling, no hosting as a service) [tm-license].

**Fit.**

- Token cost: MCP default is 36 tools ≈21,000 tokens; `standard` 15 tools ≈10,000; `core`/`lean` 7 tools ≈5,000 (the project's own figures) [tm-readme].
- AI features need a model: "Taskmaster utilizes AI across several commands, and those require a separate API key" [tm-readme]; Claude Code can be the provider without a key, using the subscription [tm-readme], [tm-providers]. Which plain commands work without any model is **unverified**.
- Board: none locally (`task-master list --watch` in the terminal) [tm-releases]; the board lives in the hosted Hamster product: Free tier with 1 repository and 10 briefs/month, Team $40 per creator per month [hamster-pricing].
- Offline: the CLI's list/show/status commands run locally (**unverified** in detail); AI commands do not.
- Merges: one JSON file holds all tasks of a tag, so every parallel branch that adds or edits any task touches the same file. Release 0.42.0 added file locking against several local processes writing at once [tm-releases]; nothing addresses git merges between branches (none found in the docs read).
- Our tasks are long-form documents (goal, context links, evidence-heavy notes); a JSON record per task fits them poorly, and they would leave the docs sweep's Markdown.

### C. Plain Markdown convention (current, with rules added)

**What it is.** What we have: one Markdown file per task, the format in `backlog/README.md`, edited with ordinary file tools. No dependency, nothing to maintain but the README.

**Fit.**

- Token cost: ≈900 tokens to read the rules and a median task; a status change is a one-line edit with a one-line diff. Overview: `git grep -h "^status:" backlog/tasks` or the ROADMAP table, both a few hundred tokens.
- Board: none beyond `docs/ROADMAP.md`'s table (Phase A only) and GitHub's file view. This is the main gap.
- Offline: yes.
- Merges: per-file, hand-edited, minimal diffs. Parallel task creation collides on the next ID exactly as in option A, with no detector.
- MCP: not needed; any agent with file tools works. Maintenance: none.
- Can be made Backlog.md-compatible later by one scripted migration (option A's format list).

### D. GitHub Issues and Projects (out-of-repo baseline)

**What it is.** Issues in the repository, a Project for board, table and roadmap views [gh-projects]. The repository already has Issues and Projects enabled, with zero issues (`gh api repos/AndriiZakopets/pet-game`, read-only, 2026-12-06: `has_issues: true`, `has_projects: true`, `open_issues_count: 0`). Whether Projects has any limit on a Free private repository is **unverified**; the plans page does not list Issues or Projects by name [gh-plans].

**Fit.**

- Linking and status on merge: native. `Closes #N` in a PR closes the issue on merge, **but only when the PR targets the default branch** [gh-closing]; a new Project ships with workflows that set Status to Done when an item is closed or a PR is merged [gh-automation].
- Board: the best of all options (board, table, roadmap) and visible on the phone.
- Token cost: `gh issue view` output is comparable to a task file; the official GitHub MCP server is configurable by toolsets to cut context ("Enabling only the toolsets that you need can help the LLM with tool choice and reduce the context size"); `projects` is not in the default toolsets [gh-mcp]. Its tool count and size were not measured (**unverified**).
- Offline: no.
- Merges: no git merges at all, so no conflicts; but also no atomicity: a PR cannot change the task text together with the docs it touches, and tasks drop out of the `git grep` docs sweep and out of the agents' local context.
- Needs a GitHub token for agents (PAT or OAuth); API limits 5,000 requests/hour per user [gh-ratelimits]. Lock-in: GitHub (already our code host, ADR-0008).

## Comparison table

| | A. Backlog.md | B. Task Master | C. Plain convention | D. GitHub Issues/Projects |
|---|---|---|---|---|
| Monthly cost | $0 | $0 (board in Hamster: Free tier limited, $40/creator Team) | $0 | $0 |
| Agent token cost | CLI: ≈220 tokens for the whole backlog; MCP: ≈5,300 tokens of tool definitions per session (measured) | MCP 5,000–21,000 tokens of tool definitions (vendor figures) | ≈900 tokens for rules + one task; no tool definitions | `gh` CLI output ≈ a task file; MCP size unverified |
| Owner board | Terminal + local web + export | None locally | ROADMAP table only | Board, table, roadmap, mobile |
| Offline | Yes | Partly (AI commands no) | Yes | No |
| Merges across branches | Per file; tool rewrites inflate diffs; detects duplicate IDs | One JSON file per tag: conflict-prone | Per file, minimal diffs; no duplicate-ID check | No git merges; no atomic PRs |
| MCP | Yes, 24 tools | Yes, 7–36 tools | Not needed | Yes (official, toolsets) |
| Maintenance | Active, releases in bursts (v1.57.4, 22 Nov 2026) | Last release Mar 2026 | Ours | GitHub |
| Fits docs-in-PR rule | Yes | Weakly (JSON) | Yes | No |
| Migration from today | Scripted, ~20 files | Full rewrite to JSON | None | Full move out of repo |
| License / lock-in | MIT, files stay Markdown | MIT + Commons Clause, JSON | None | GitHub |

## Linking a task to its branch and PR, and status on merge

Whatever the tool, the PR is the unit that changes `main` (AGENTS.md, ADR-0008), so the task file changes in the same PR as the work:

1. **Branch name carries the task ID**: `<type>/task-N-short-slug` (for example `docs/task-5-backlog-tooling`), with `<type>` the Conventional Commits type of the change (`feat`, `fix`, `docs`, `chore`, …), consistent with the `<type>/<slug>` topic branches proposed for ADR-0003 in task-7. One task per branch; a task split across PRs gets `-partK`.
2. **PR title or body names the task** (`Task: task-N`), and the task's Notes record the PR URL once it exists.
3. **Status on merge is the file content of the PR.** The PR that completes a task sets `status: Done`, checks its criteria, and moves the file to `completed/` (or Backlog.md's archive folder). Merging the PR is what makes it Done on `main`; nothing runs after the merge, so no bot needs to push to `main`.
4. **Research tasks** whose ADR awaits the owner: the agent's PR leaves the task `In Progress`; the owner's acceptance PR checks the last criterion, sets `Done` and moves the file.
5. **`In Progress` is visible only on the topic branch until merge.** Overview of what is in flight comes from open PRs (`gh pr list`), or, with Backlog.md, from `checkActiveBranches`. Optional: set `In Progress` in a tiny PR to `main` at start; not recommended (doubles PRs).
6. **Task IDs in parallel work**: before creating a task, take the next free N above the highest number on `origin/main` **and** in every open PR (`git fetch` + `gh pr list`), or have the orchestrating chat hand out numbers (as ADR numbers are reserved today). A duplicate-ID check in CI is proposed for task-11.

## Recommendation

**C now, A as an optional second step decided by the owner.** Keep the plain Markdown convention as the source of truth and add the linking and status rules above. It is the cheapest for agents (no tool definitions, one-line diffs), already merges well, needs no dependency, and keeps tasks inside the docs-in-the-same-PR rule.

The owner's real gap is a board. If the owner wants one, migrate the format to Backlog.md's native layout in one scripted PR when no other branch has open task edits (follow-up task described in ADR-0009), then use `backlog board` / `backlog browser` as the owner's view and the CLI for agents, with MCP left off by default (its ≈5,300-token tool list buys nothing the CLI and file tools don't already give). Until then, `backlog task list` already works read-only on the current files for a quick status count (spike above), as long as nobody runs edit commands on unmigrated files.

Reject Task Master (JSON storage conflicts across parallel branches, AI-first workflow we don't need, stale releases, Commons Clause) and GitHub Issues/Projects as the primary store (offline loss, tasks leave the PR and the docs sweep). GitHub stays useful for what it is good at: the open-PR list is the "in flight" view.

## Open questions for the owner

1. **Board: is a Backlog.md board worth the format migration?** (a) No, plain convention only; (b) yes, file the migration task and do it after tonight's parallel work merges (recommended if you want a board); (c) a GitHub Project as a read-only board over PRs only, without moving tasks.
2. **Backlog.md MCP for agents:** off by default (recommended, CLI is cheaper) or on?
3. **Task IDs during parallel nights:** orchestrator hands out numbers (recommended) or agents compute from `origin/main` + open PRs?
4. **Filenames:** if migrating, accept Backlog.md's `task-N - Title.md` (spaces) or keep `task-N-slug.md`? Backlog.md finds both by glob and reads the ID from frontmatter (spike confirmed reading); it names *new* files with spaces. Recommendation: accept the tool's naming for new files, leave old ones.

## Sources

All accessed 2026-12-06.

- [bl-readme] Backlog.md README: https://github.com/MrLesk/Backlog.md
- [bl-releases] Backlog.md releases: https://github.com/MrLesk/Backlog.md/releases
- [bl-config] Backlog.md advanced config: https://github.com/MrLesk/Backlog.md/blob/main/ADVANCED-CONFIG.md
- [bl-cli] Backlog.md CLI instructions: https://github.com/MrLesk/Backlog.md/blob/main/CLI-INSTRUCTIONS.md
- [bl-task-example] Dogfooded task file: https://raw.githubusercontent.com/MrLesk/Backlog.md/main/backlog/tasks/back-200%20-%20Add-Claude-Code-integration-with-workflow-commands-during-init.md
- [bl-parser] https://raw.githubusercontent.com/MrLesk/Backlog.md/main/src/markdown/parser.ts
- [bl-ops] https://raw.githubusercontent.com/MrLesk/Backlog.md/main/src/file-system/operations.ts
- [bl-constants] https://raw.githubusercontent.com/MrLesk/Backlog.md/main/src/constants/index.ts
- Spike: Backlog.md 1.57.4 from npm, run locally on a scratch copy of `backlog/` (commands and results in the table above); nothing committed.
- [tm-readme] Task Master README: https://github.com/eyaltoledano/claude-task-master
- [tm-releases] Task Master releases: https://github.com/eyaltoledano/claude-task-master/releases
- [tm-license] https://github.com/eyaltoledano/claude-task-master/blob/main/LICENSE
- [tm-structure] https://tryhamster.com/docs/taskmaster/capabilities/task-structure
- [tm-tags] https://tryhamster.com/docs/taskmaster/task-workflow/tags
- [tm-providers] https://tryhamster.com/docs/taskmaster/ai-providers/overview
- [hamster-pricing] https://tryhamster.com/pricing
- [gh-closing] https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue
- [gh-automation] https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-built-in-automations
- [gh-projects] https://docs.github.com/en/issues/planning-and-tracking-with-projects/learning-about-projects/about-projects
- [gh-plans] https://docs.github.com/en/get-started/learning-about-github/githubs-plans
- [gh-mcp] https://github.com/github/github-mcp-server
- [gh-ratelimits] https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api

---

## Revision 1 (2026-12-06): GitHub Issues as the single source of truth

### Owner's decision

On 2026-12-06 the owner chose option D over the first round's recommendation (translated): "I want tasks tracked purely in GitHub: convenient through the CLI, searchable by dependencies, saves tokens, and it's one shared source of truth that doesn't depend on the branch like now. Backlog.md isn't needed then. Maybe install a skill for GitHub (migration is top priority) and maybe a skill for GCP. This also closes the task-number question since everything is always in sync. Ideally GitHub has issue types like feature/bug/epic/sub-tasks, because right now it's hard to find your way around the tasks. Tasks need priorities (e.g. repo-readiness and CI tasks higher). Group all tasks of one area (site / platform / each game) into an epic."

This revision answers: what of that works on a **private repository owned by a personal account on GitHub Free**, what structure fits, what it costs agents in tokens, and how to migrate. Nothing was created on GitHub: every repository check below is read-only.

### What changed since the first round

The first round rejected option D for three reasons: no offline work, tasks leave the PR (no atomic task + docs change), and tasks leave the `git grep` docs sweep. The owner weighs the other side higher: one state that every branch and every parallel agent sees at once, no task-number collisions (issue numbers are assigned by GitHub), dependency search, and an overview. Two facts also moved:

- **Issue types and issue fields became available for personal accounts on 2026-11-11** [gh-cl-types-personal]. The first round assumed types were organization-only.
- **`gh` 2.106.1** (installed here, released 2026-12-04) creates and edits sub-issues, dependencies and types directly (`gh issue create --type --parent --blocked-by --blocking`; `gh issue edit --add-sub-issue --add-blocked-by --type`; `gh issue list --type`; JSON fields `issueType`, `parent`, `subIssues`, `blockedBy`, `blocking`) — read from `gh issue create --help`, `gh issue edit --help`, `gh issue list --help` on 2026-12-06 [gh-cli-create].

### Verified capabilities (private personal repository, GitHub Free)

Read-only checks were run on 2026-12-06 with the owner's `gh` token (scopes `gist, read:org, repo, workflow`).

| Capability | Status | Evidence |
|---|---|---|
| Issues and Projects enabled | **Works** | GraphQL `repository { isPrivate hasIssuesEnabled hasProjectsEnabled owner { __typename } }` → `true, true, true, User`; 0 issues, 0 milestones. |
| Issue types | **Works**; defaults only so far | Repository `issueTypes` → `Task`, `Bug`, `Feature` (all enabled). Changelog: available for personal accounts, up to 25 types, managed in account settings → Planning [gh-cl-types-personal]; docs cover "user-owned repositories" [gh-types]. **No `Epic` type yet**: the owner adds it. Reading the user-level type list through the API returned `FORBIDDEN` with this token, so creating a type by API is **unverified**; the settings page is the documented way. |
| Sub-issues (parent / child) | **Works** (documented and in `gh`) | Up to 100 sub-issues per parent, 8 levels of nesting [gh-subissues]. GraphQL has `Issue.subIssues`, `addSubIssue`, `reprioritizeSubIssue`. Plan restriction: none stated [gh-subissues]. |
| Issue dependencies (blocked by / blocking) | **Works** (documented and in `gh`) | GA 2025-08-21; up to 50 issues per relationship type; filters `is:blocked`, `is:blocking`, `blocked-by:`, `blocking:` [gh-cl-deps]. GraphQL `Issue.blockedBy`, `blocking`, `addBlockedBy`. |
| Issue fields (e.g. Priority) | **Exists, not set up here** | Defaults per docs: Priority (Urgent, High, Medium, Low), Effort, Start date, Target date; search `field.priority:high`; shown in any project of the owner [gh-fields]. But this repository's `issueFields` returns **0 fields** (`viewerCanSeeIssueFields: true`), so the owner must create or enable them. `gh` has **no flag** to set a field and `gh issue list --json` has **no field-value output**; setting needs GraphQL `setIssueFieldValue` with field and option IDs. |
| Search: type, parent, blocked, boolean | **Documented**; semantics on real data **unverified** | `type:"Bug"`, `field.priority:high`, `AND`/`OR` with parentheses up to five levels, `linked:pr` [gh-search]; `is:blocked`, `blocked-by:` [gh-cl-deps]. `parent-issue:` and `has:sub-issues` are **not documented** on these pages; they are accepted by `gh issue list --search` without error, but so is `type:Epic`, which does not exist yet: the API does not reject unknown values, so acceptance proves nothing. Whether `is:blocked` drops an issue once all its blockers are closed is **unverified**; the migration task checks it. |
| Milestones | **Works** | Standard repository feature; `gh issue create -m`. |
| Issue forms / templates | **Available**, none present | Repository `issueTemplates` → `[]`. task-26 had planned `.github/ISSUE_TEMPLATE/`; it now belongs to the migration. |
| Projects (v2) | **Works** on Free (no plan restriction stated) | User-level projects; up to 50 fields; field types text, number, date, single select, iteration [gh-projects]. Default workflows on a new project: item closed → Done, PR merged → Done; auto-add from a repository is optional and configured per project [gh-automation]. GitHub Free allows **one auto-add workflow per project** (Pro and Team 5) [gh-autoadd]; auto-add picks up issues created or updated after it is enabled, not existing ones [gh-autoadd]. The GraphQL API has `createProjectV2View` but **no mutation to create or enable a workflow** (only `deleteProjectV2Workflow`; schema introspection 2026-12-06), so auto-add is turned on in the UI. User projects: `projectsV2.totalCount` = 0. |
| Projects through `gh` | **Needs the `project` scope** | "The minimum required scope for the token is: `project`" [gh-cli-project]; the current token lacks it (owner: `gh auth refresh -s project`). Fine-grained PATs (ADR-0012) and user-owned projects: **unverified**; the design below keeps agents away from the project, so it does not matter. |
| Closing on merge | **Works**, default branch only | `Closes #N` closes on merge into the default branch; keywords are ignored for other base branches; up to 10 issues per PR [gh-closing]. |
| GitHub MCP server | **Covers issues fully** | `issues` toolset (in ADR-0012's set): `issue_read` (with `get_sub_issues`, `get_parent`), `issue_write` (takes `type` and `issue_fields`), `sub_issue_write`, `list_issue_types`, `list_issue_fields`, `list_issues` (with `field_filters`), `search_issues`; dependency tools `issue_dependency_read` / `issue_dependency_write` exist, toolset **unverified**. `projects` (`projects_get`, `projects_list`, `projects_write`) is not a default toolset [gh-mcp]. The README was read partly in summary (page truncated). |
| Google Cloud agent skill | **Exists** (official) | `google/skills`, Apache-2.0, includes a gcloud CLI skill (`skills/cloud/gcloud`); install `npx skills add google/skills` or in Claude Code `claude plugin marketplace add google/skills` then `claude plugin install <plugin>@google-plugins` [google-skills]; Google's docs page lists CI/CD skills, last updated 2026-12-03 [google-skills-docs]. Release cadence **unverified**. |

### Target structure

**Issue = task.** The body keeps today's sections: Goal, Context, Deliverables, Acceptance criteria (task list `- [ ]`), Notes. Frontmatter becomes native metadata:

| Today (frontmatter) | In GitHub |
|---|---|
| `id: task-N` | the issue number `#N` (assigned by GitHub; issues share the number sequence with PRs, so the first issue is #19 or later: PRs #1…#18 exist) |
| `title` | issue title |
| `status` | open / closed, plus assignee for "in progress" (below) |
| `phase` | milestone (roadmap step: `A`, `A12+`, `B`, `C1`…`C6`, `D1`…`D5`, `F1`…`F5`) |
| `labels` | labels for cross-cutting topics (`research`, `owner-decision`, `owner-action`, `a11y`, `i18n`, `security`, `live-compat`, `testing`, `ci`, …); area labels (`platform`, `game`, `word-game`, `bootstrap`, `epic`) are dropped because the epic carries the area. The repository's 10 default labels are reconciled: `accessibility` → `a11y`, `documentation` → `docs`; `bug` and `enhancement` deleted (types `Bug`, `Feature` replace them); `duplicate`, `invalid`, `wontfix`, `question`, `good first issue`, `help wanted` kept (decided by agent, owner to confirm) |
| `dependencies` | native "blocked by" relations; dependencies on completed tasks are dropped (already satisfied) |
| `created` | issue creation date (original date kept in the migration footer) |
| — (new) | issue type, parent epic, priority |

**Issue types:** `Epic` (added by the owner), `Feature` (player-visible behaviour), `Task` (research, decisions, process, docs, infrastructure, content), `Bug`. Research stays a label, not a type, to keep owner setup to one type.

**Epics** (type `Epic`, one level: each task is a direct sub-issue of exactly one epic):

1. Foundation and repository readiness — open Phase A tasks (task-5…11, 15, 16, 18) and A12+ (task-21…27).
2. Bootstrap (Phase B) — task-12 (walking skeleton) as a `Task` under the epic, not the epic itself; the Phase B tasks task-100…106 as siblings, each blocked by task-12 because they need its pnpm toolchain and `ci.yml`. task-102 and task-103 keep p1 but do not show as next until task-12 closes (decided by agent, owner to confirm).
3. Platform and site — C1 (task-40…45).
4. Room platform — C2…C6 (task-46…61).
5. First game — Phase D (task-62…84).
6. Second game — Phase F (task-85…99).

One level would make `parent-issue:` (undocumented, unverified) a complete area filter; milestones give the roadmap steps inside an epic. A large task may get its own sub-issues later.

**Priority: labels `priority:p0` … `priority:p3`.** Compared with the Priority issue field:

| | Labels `priority:pN` | Issue field Priority |
|---|---|---|
| Set by an agent | `gh issue edit N --add-label priority:p1` | `gh api graphql` with `setIssueFieldValue`, issue ID, field ID, option ID (or MCP `issue_write`) |
| Read in the "next task" list | shown in `gh issue list` output; one search | not in `gh issue list --json`; needs one search per value or a GraphQL query |
| Verified here | labels work today | 0 fields on this repository; needs owner setup |
| Owner's board | label column and filters; no ordered sort | native field, sortable and groupable in the project |

Labels are cheaper for agents and verified today; the field is nicer on the board. Recommended: labels now; revisit when `gh` can set and print issue fields (a one-script relabel).

**Status:**

- *To Do*: open, no assignee.
- *In Progress*: open and assigned (`gh issue edit N --add-assignee @me` when an agent starts); a draft or open PR that says `Closes #N` (or `Refs #N` for research awaiting the owner) shows up on the issue.
- *Done*: closed as completed by merging a PR with `Closes #N` into `main` (default-branch rule [gh-closing]). A research task's PR says `Refs #N`; the owner's acceptance PR says `Closes #N`.

**One Project** ("pet-game", user level) as the owner's view. The owner creates it in the UI and turns on its one auto-add workflow for this repository **before** the migration creates issues, because the API cannot enable workflows and auto-add does not backfill [gh-autoadd]. Built-in workflows set Done on close and merge [gh-automation]; nothing sets In Progress, so the board's Status is only partly automatic. Views (owner in the UI, or `createProjectV2View` with the `project` scope): board by Status, table grouped by parent issue (epics), roadmap by milestone, and an "in flight" table grouped by assignee with linked pull requests as the owner's in-progress signal. **Agents never write to the project** in normal work, so they need no `project` scope and no project IDs. If the owner grants the scope to the migration run, `gh project item-add` backfills or verifies membership.

**Next task in one command:**

```sh
gh issue list --search "is:open -is:blocked no:assignee -type:Epic" --limit 1000 \
  --json number,title,labels \
  --jq 'map({n: .number, t: .title, p: ([.labels[].name | select(startswith("priority:"))][0] // "priority:p9")}) | sort_by(.p, .n) | .[:5][] | "#\(.n) \(.p) \(.t)"'
```

`--limit 1000` fetches every candidate and `jq` trims to five rows, so the output is the five highest-priority open, unblocked, unclaimed tasks. Narrowing to one epic with `parent-issue:AndriiZakopets/pet-game#<epic>` is expected to work but the qualifier is undocumented (unverified).

**Branch and PR link:** branch `<type>/<N>-short-slug` (ADR-0003's `<type>/<slug>` with the issue number as prefix), PR body `Closes #N` or `Refs #N`. Task numbers come from GitHub, so the numbering rule and the duplicate-ID CI check of the first round are no longer needed.

**What stays in files:** research reports, ADRs, standards, runbooks, ROADMAP (phases and their epics and milestones, without per-task rows). ADRs and reports reference issues as `#N`. ADR follow-ups are copied into the named issue (as a comment or a Notes edit) in the accepting PR.

**Completed tasks** (`backlog/completed/`, 10 files after PR #12): stay as frozen history files, not migrated. They are referenced by research reports and accepted ADRs, they have no open dependencies, and closed issues would add API calls and a second copy for no gain.

**Open task files after migration:** removed in the migration PR (git history keeps them; `backlog/MIGRATED.md` maps each `task-N` to its issue). Keeping frozen copies in place would keep old links working but leaves two texts that look current; owner question 4.

### Token cost, files vs issues

Measured 2026-12-06 on `main` before PRs #12 and #16 merged (≈4 characters per token). Issue outputs measured on public issues of `cli/cli` as a stand-in, since this repository has no issues.

| Interaction | Files today | Issues |
|---|---|---|
| Find the next task | 78 open task files; frontmatter grep for id, title, status, dependencies = 24.6 KB (≈6,100 tokens), or ROADMAP 14.5 KB (≈3,600), plus the agent resolving dependencies itself | one `gh issue list` search: ≈130 bytes per row in table form, ≈1.3 KB for 10 rows (≈330 tokens); GitHub resolves blocked status |
| Read one task | median 2.2 KB (≈540 tokens) | same body + ≈300 bytes of header (`gh issue view`: 8,810 bytes for an 8,512-byte body) |
| Change status | file edit (old and new text in the call) + a diff line in the PR | `gh issue edit N --add-assignee @me` or merge with `Closes #N`; ≈30 tokens |
| Rules to load | `backlog/README.md` 1.8 KB | a similar-size README with the commands |
| Tool definitions | none | none with `gh`; the GitHub MCP `issues` toolset is already loaded under ADR-0012 when enabled |

Avoid `--json labels` without a `--jq` filter: label objects carry id, color and description (10 issues with labels = 4 KB vs 1 KB without).

### Do we need a GitHub skill?

No third-party skill. `gh` 2.106.1 covers every operation the structure needs, and the GitHub MCP `issues` toolset (already in ADR-0012) covers the same for MCP clients. What agents need is the handful of project-specific commands (next task, start, link, close, create with type, parent, priority and blockers); they belong in our own `work-task`, `open-pr` and `accept-adr` skills (from task-11) and in `backlog/README.md`. A generic GitHub skill would load its description every session for nothing these do not already say.

The official Google Cloud skills (`google/skills`, including a gcloud skill) exist and install as a Claude Code plugin [google-skills]. Adopting them belongs to the Google Cloud agent setup (ADR-0012 and task-12), not to backlog tooling; it is passed on as a follow-up.

### Migration outline

Filed as task-107 (step-by-step plan there). In order: owner actions (add the `Epic` type; create the project in the UI and turn on auto-add for this repository; optionally `gh auth refresh -s project` for view creation and backfill; answer the open questions); a dry-run script that reads `backlog/tasks/` and prints the full plan without API calls; owner review; apply (labels, milestones, epics, issues in task-number order with rewritten links, sub-issue links, blockers, priorities, project); verification (counts, every dependency mapped, every epic's children); then switch the docs and skills to issues and freeze `backlog/` in the same PR. Run it when no open PR edits task files.

Suggested initial priorities:

| Priority | Issues |
|---|---|
| P0 | the migration (task-107) |
| P1 | repository readiness task-21…27; CI and PR checks (task-103 commit and PR checks, task-102 docs-drift checks; both blocked by task-12, so they come up right after it); open foundation tasks task-5, 6, 7 and 11 (they block Phase B; task-8, 9, 10 and 18 are done) |
| P2 | Phase B: task-12 and its remaining Phase B tasks (task-100, 101, 104, 105, 106); refinement sessions: one global refinement across the platform and both games first, then a detailed one each for platform and site (C1…C6), the first game and the second game, blocked by the global one; the area root tasks (task-40 and task-45, task-62, task-85) are blocked by their detailed refinement, so game and site work waits for it (owner's rule: refine before building) |
| P3 | platform features (task-40…61), first game (task-62…84), second game (task-85…99), experiments task-15 and task-16 |

### Trade-offs accepted

- No offline task work; agents need network and a token (they already need them for PRs).
- A PR no longer changes a task and its docs atomically. The PR links the issue (`Closes #N`), and the docs sweep searches open issues too (`gh issue list --search "<old value> in:body is:open"`).
- Issue text is out of `git grep` and out of the agents' checkout; the sweep and the skills must call `gh`.
- Lock-in to GitHub grows (already the code host, ADR-0008); `gh issue list --json` can export everything.

### Open questions for the owner (revision 1)

1. **Priority:** labels `priority:p0…p3` (recommended, cheapest for agents) or the Priority issue field (better board, needs owner setup and GraphQL for agents)?
2. **Epics:** one combined "Foundation and repository readiness" epic as you listed (recommended), or two?
3. **Issue types:** add only `Epic` (recommended), or also `Research`?
4. **Open task files after migration:** delete, with `backlog/MIGRATED.md` as the map (recommended), or keep frozen copies with a banner so old links keep working?
5. **Project:** you create it and turn on auto-add in the UI in any case (the API cannot). Also grant the `project` scope to the migration run so it can create the views and backfill or verify membership with `gh project item-add` (recommended for one run), or set the views up yourself in the UI?
6. **Google Cloud skill:** file a task to evaluate `google/skills` (gcloud) for the agent setup in task-12?

**Owner's answers (2026-12-06):** 1 — labels; 2 — one combined epic; 3 — only `Epic` (added by the owner); 4 — delete, with `backlog/MIGRATED.md`; 5 — the owner granted the `project` scope (`gh auth refresh -s project`): the migration creates the Project and backfills with `gh project item-add`, and the owner turns on auto-add in the UI afterwards; 6 — evaluate it in task-12. ADR-0009 Accepted.

### Sources (revision 1)

All accessed 2026-12-06.

- [gh-cl-types-personal] Issue types and fields are available for personal accounts (2026-11-11): https://github.blog/changelog/2026-11-11-issue-types-and-fields-are-available-for-personal-accounts/
- [gh-types] Managing issue types: https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/managing-issue-types-in-an-organization
- [gh-fields] Managing issue fields: https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/managing-issue-fields
- [gh-subissues] Adding sub-issues: https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/adding-sub-issues
- [gh-cl-deps] Dependencies on issues (2025-08-21): https://github.blog/changelog/2025-08-21-dependencies-on-issues/ ; Creating issue dependencies: https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-issue-dependencies
- [gh-search] Filtering and searching issues and pull requests: https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/filtering-and-searching-issues-and-pull-requests
- [gh-projects] About Projects: https://docs.github.com/en/issues/planning-and-tracking-with-projects/learning-about-projects/about-projects
- [gh-automation] Using the built-in automations: https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-built-in-automations
- [gh-autoadd] Adding items automatically (auto-add limits per plan): https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/adding-items-automatically
- [gh-closing] Linking a pull request to an issue: https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue
- [gh-cli-project] `gh project`: https://cli.github.com/manual/gh_project
- [gh-cli-create] `gh issue create`: https://cli.github.com/manual/gh_issue_create ; local `gh --version` → 2.106.1 (2026-12-04) and `--help` of `gh issue create`, `edit`, `list`, `view`
- [gh-mcp] GitHub MCP server README: https://github.com/github/github-mcp-server
- [google-skills] Google's official Agent Skills: https://github.com/google/skills
- [google-skills-docs] Cross-product agent skills (last updated 2026-12-03): https://docs.cloud.google.com/docs/devtools/cross-product-agent-skills
- Read-only checks on `AndriiZakopets/pet-game` with `gh api graphql` and `gh issue list --search` (queries quoted in the table above).
