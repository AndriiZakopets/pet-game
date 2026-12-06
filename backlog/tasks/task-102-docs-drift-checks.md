---
id: task-102
title: Check documentation drift, task files, instruction budgets and PR bodies in CI
status: To Do
phase: B
labels: [ci, docs, ai, phase-b]
dependencies: [task-11]
created: 2026-12-06
---

## Goal

Doc drift is the most frequent defect class in this repository. Implement the drift checks in `engineering.md` → Documentation stays current (rule 7) and the instruction and skill checks in `ai-agents.md`, as one set of small scripts that run locally and in CI. Builds on task-27's minimal docs workflow (links, task and ADR consistency, secrets) and folds it into `ci.yml` in Phase B.

## Context

- `docs/standards/engineering.md` → Documentation stays current, Enforcement; `docs/standards/ai-agents.md` → Instruction layers, Branches and pull requests, Enforcement.
- `backlog/README.md` (task format; ADR-0009, Accepted 2026-12-06, moves tasks to GitHub Issues in task-107), `docs/adr/README.md` (index and statuses).
- `.github/pull_request_template.md` (headings the PR body must contain).
- [task-27](task-27-docs-ci.md): its scripts and `.github/workflows/docs.yml` are the starting point if it lands first; do not duplicate them.
- lychee: https://github.com/lycheeverse/lychee; Agent Skills spec: https://agentskills.io/specification

## Deliverables

Scripts under one folder (for example `tools/checks/`), each a Node script with tests, run by `pnpm check:docs` locally and in CI `checks` (only when Markdown, `.claude/`, `.github/` or `package.json` files change):

1. **Links:** relative links and anchors resolve (lychee `--offline --include-fragments`, pinned).
2. **ADR index:** each ADR's status line matches its row in `docs/adr/README.md`.
3. **Stale ADR status:** an open task, standard or AGENTS.md that says "ADR-NNNN (Proposed" or similar when the ADR's status line says otherwise fails.
4. **Commands and paths:** every `pnpm <script>` in a living doc exists in some workspace `package.json`; every repository path in backticks or a link exists (allowlist for paths that docs describe as future, each with a task id).
5. **Task lint:** required front matter, status values, unique ids, dependencies exist, a ROADMAP row for each Phase A task.
6. **Instruction budget:** AGENTS.md ≤ 120 lines and ≤ 8 KB; nested AGENTS.md ≤ 40 lines.
7. **Skill lint:** each `.claude/skills/<name>/SKILL.md` has only Agent Skills spec fields, `name` equals the folder, description ≤ 1,024 characters, body ≤ 500 lines; each subagent file has `name`, `description`, `tools`, `model`.
8. **PR body:** a `pull_request` job fails when the body lacks a heading of the PR template.
9. **`.mcp.json` secrets** (ADR-0012, Accepted 2026-12-06): every credential value is an `${ENV}` reference, never a literal.
10. **Glossary words to avoid** (warning only, not a failure): living docs that use a word the glossary lists under "Avoid" for a term (task-18 suggestion).
11. **Hook tests:** `sh .claude/hooks/guard-bash.test.sh` and any later hook tests.

## Acceptance criteria

- [ ] WHEN a PR adds a broken relative link or anchor, THE check SHALL fail naming the file and link (fixture test + demonstrated run).
- [ ] WHEN an ADR's status changes but its index row or an open task still says the old status, THE check SHALL fail naming each stale line (fixture test).
- [ ] WHEN a living doc names `pnpm <script>` that no `package.json` defines, THE check SHALL fail (fixture test).
- [ ] WHEN AGENTS.md exceeds 120 lines or 8 KB, or a skill's `name` differs from its folder, THE check SHALL fail (fixture tests).
- [ ] WHEN a PR body lacks a template heading, THE `pr-body` job SHALL fail naming it (demonstrated on a throwaway PR).
- [ ] `pnpm check:docs` passes on `main`; minutes per run recorded against ADR-0008's budget.
- [ ] AGENTS.md → Commands lists `pnpm check:docs`; docs sweep recorded.

## Notes

- Specified by task-11 (2026-12-06). Coordinate with task-27: whichever lands first owns links, task and ADR consistency; the other extends it.
- Item 3 excludes history: completed tasks, research reports and ADR revision logs.

From ADR-0009 (Accepted 2026-12-06): the task-lint check (item 5) becomes the issue-structure check: every open non-epic issue has one parent epic, one priority label and a milestone (ADR-0010 section 4 row updated the same day). The skills, the reviewer agent, the PR template and `docs/standards/ai-agents.md` switch to issues in task-107.
