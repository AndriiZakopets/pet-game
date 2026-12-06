---
name: docs-sweep
description: Run the propagation sweep that keeps documentation current. Lists every value, term, status, path or rule the change replaced, greps the repository for each old value, fixes every hit in living documents and records the searches in the task Notes. Use before every pull request and whenever an ADR is accepted or revised.
---

# Docs sweep

Implements `docs/standards/engineering.md` → Documentation stays current, rules 1–6.

## 1. List what changed

From `git diff origin/main...HEAD`, write down every replaced value: numbers, prices, names, terms, statuses (`Proposed` → `Accepted`), paths, commands, task or ADR numbers, rules. Also list new things that other documents should now mention (a new file, a new command, a new standard).

## 2. Search each old value

```sh
git grep -n -i "<old value>" -- . ':!backlog/completed' ':!docs/research'
```

Search spelling variants too (with and without backticks, hyphen, plural). Skip `node_modules`.

## 3. Fix living documents only

Living: `AGENTS.md`, `README.md`, `docs/VISION.md`, `docs/ROADMAP.md`, `docs/GLOSSARY.md`, `docs/standards/`, `docs/runbooks/`, ADR indexes and status lines, prototype READMEs, open tasks in `backlog/tasks/`, `.claude/skills/`, `.github/pull_request_template.md`.

History, never rewritten: completed tasks, research reports, an ADR's body and revision log once Accepted (amend through a new ADR or an `Amended by` line, `docs/adr/README.md`).

## 4. Follow-ups

If an ADR was accepted or revised: copy each of its follow-ups into the Notes of the task it names (rule 4).

## 5. Record

In the task Notes, under "Docs sweep": each search and its result, for example:

```text
git grep -n "exact KB budget" → engineering.md:63 fixed; no other hits.
git grep -n "task-11" → ADR-0006/0007/0014/0017 follow-ups (history, left); standards README fixed.
```

Copy the same list into the PR body's "Docs touched" and "Sweep" sections, or write "no docs affected" with the reason.
