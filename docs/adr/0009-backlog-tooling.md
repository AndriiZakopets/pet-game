# ADR-0009: Backlog tooling — plain Markdown tasks in the repository, Backlog.md board optional

- **Status:** Proposed
- **Date:** 2026-12-06
- **Research:** [docs/research/005-backlog-tooling.md](../research/005-backlog-tooling.md)

## Context

Tasks live in `backlog/` as one hand-written Markdown file each (`backlog/README.md`). The owner works mostly through AI agents, often several in parallel worktrees, and wants an overview of the backlog. Tasks must stay cheap for agents to read and update, merge cleanly across parallel branches, work offline, cost nothing (VISION budget), and change in the same PR as the docs they affect (`engineering.md` → Documentation stays current). `main` changes only through PRs, and no automation may push to it (ADR-0008).

## Options considered

1. **Backlog.md** — Markdown files in the repo, CLI, terminal and local web board, MCP server; MIT, actively released (in bursts). Our files are readable as-is, but its edit commands rewrite them into its own layout and its views hide our Goal/Context/Deliverables/Notes sections until migrated; MCP tool list ≈5,300 tokens per session. $0.
2. **Task Master** — AI-driven tasks in one JSON file per tag; conflict-prone across parallel branches, no local board, last release March 2026, MIT + Commons Clause. $0 (hosted board from $40/creator/month).
3. **Plain Markdown convention** (current) — no dependency, cheapest for agents, minimal diffs; no board. $0.
4. **GitHub Issues and Projects** — best board and native close-on-merge (default branch only); no offline, tasks leave the PR and the docs sweep, needs a token for agents. $0.

## Decision (proposed)

### 1. Storage stays the plain Markdown convention

`backlog/README.md` stays the format. Tasks are edited with ordinary file tools. No tracker tool is a required dependency, and no task tracker MCP server is enabled by default.

### 2. A task links to its branch and PR

- Branch: `<type>/task-N-short-slug`, `<type>` the Conventional Commits type of the change (`feat`, `fix`, `docs`, `chore`, …), for example `docs/task-5-backlog-tooling`; this is ADR-0003's `<type>/<slug>` topic branch with the slug starting `task-N-`. One task per branch; a task split across PRs uses `-partK`.
- PR title or body names the task (`Task: task-N`); the task's Notes record the PR URL.

### 3. Status changes travel inside the PR

- An agent sets `status: In Progress` on its topic branch when it starts.
- The PR that completes a task checks its criteria with evidence, sets `status: Done`, moves the file to `completed/` and updates its ROADMAP row. Merging that PR is what makes the task Done on `main`; no post-merge automation edits `main`.
- A research task whose ADR awaits the owner stays `In Progress` in the agent's PR; the owner's acceptance PR closes it.
- What is in flight is read from open PRs (`gh pr list`), since `In Progress` exists only on topic branches until merge.

### 4. Task IDs under parallel work

Before creating a task, take the next free N above the highest number on `origin/main` and in every open PR; when one chat orchestrates parallel agents, it hands out task numbers the way ADR numbers are reserved today. task-11 specifies a CI check for duplicate task IDs (implemented in Phase B).

### 5. Board: owner's choice (open question)

Recommended path if the owner wants a board: a follow-up task migrates the backlog to Backlog.md's native layout in one scripted PR, then `backlog board` / `backlog browser` serve the owner and the CLI serves agents, MCP off by default. Until that migration, Backlog.md may be used read-only on the current files (`backlog task list`), never its edit commands.

## Consequences

- Agents keep the cheapest workflow (≈900 tokens for the rules plus a median task, one-line diffs, no tool definitions in context).
- Task, code and docs change atomically in one PR; status on `main` is always what was merged.
- No board for the owner until the Backlog.md migration is chosen; the ROADMAP table and `gh pr list` are the overview meanwhile.
- `In Progress` is invisible on `main` until merge (accepted trade-off; Backlog.md's cross-branch view would close it after migration).
- Parallel ID collisions remain possible until the task-11 check exists; the numbering rule above reduces them.
- Revisit if the backlog grows past roughly 50 open tasks or the owner finds the ROADMAP overview insufficient.

### Follow-ups (copied into the named tasks' Notes when this ADR is accepted)

- **task-5 (acceptance PR) files a new task: migrate the backlog to Backlog.md's native layout** — only if the owner chooses the board. Scope: add `backlog/config.yml` (`task_prefix: task`, statuses as today, `remote_operations` and `auto_commit` per owner, `check_active_branches: true`); map `## Goal` + `## Context` + `## Deliverables` into `## Description`, `## Notes` into implementation notes, wrap acceptance criteria in `<!-- AC:BEGIN/END -->` with `#N` numbering, `created` → `created_date`; move `completed/` to `archive/tasks/` with `backlog doctor --fix`; keep the `phase` key; update `backlog/README.md`, AGENTS.md (do not let `backlog init` overwrite it), the docs-sweep rule's paths, ROADMAP links and every link to `backlog/completed/`. Run when no other branch has open task edits.
- **task-7**: in the final ADR-0003, `<type>` is the Conventional Commits type and topic branches for backlog work use the optional `task-N-` slug prefix (`<type>/task-N-slug`).
- **task-9**: no backlog MCP server is adopted by default; evaluate the Backlog.md MCP server only if the migration task runs.
- **task-11**: specify a CI check (implemented in Phase B) for duplicate task IDs, valid frontmatter, and branch/PR naming that carries the task ID.
- **task-5 (acceptance PR)**: add the linking, status and numbering rules of sections 2–4 to `backlog/README.md`.
