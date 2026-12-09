---
name: docs-sweep
description: Run the propagation sweep that keeps documentation current. Lists every value, term, status, path or rule the change replaced, greps the repository and open issues for each old value, fixes every hit in living documents and records the searches in the PR body. Use before every pull request and whenever an ADR is accepted or revised.
---

# Docs sweep

Implements `docs/standards/engineering.md` → Documentation stays current, rules 1–6.

## 1. List what changed

From `git diff origin/main...HEAD`, write down every replaced value: numbers, prices, names, terms, statuses (`Proposed` → `Accepted`), paths, commands, task or ADR numbers, rules. Also list new things that other documents should now mention (a new file, a new command, a new standard).

## 2. Search each old value

```sh
git grep -n -i "<old value>" -- . ':!backlog/completed' ':!docs/research'
```

Search spelling variants too (with and without backticks, hyphen, plural). Skip `node_modules`. Open issues are living documents outside the checkout; search them too:

```sh
gh issue list --search "<old value> in:body is:open" --limit 1000
```

## 3. Fix living documents only

Living: `AGENTS.md`, `README.md`, `docs/VISION.md`, `docs/ROADMAP.md`, `docs/GLOSSARY.md`, `docs/standards/`, `docs/runbooks/`, ADR indexes and status lines, prototype READMEs, open issues (`gh issue edit N --body-file`), `backlog/README.md`, `.claude/skills/`, `.claude/agents/`, `.github/pull_request_template.md`.

History, never rewritten: closed issues, `backlog/completed/`, `backlog/MIGRATED.md`, research reports, an ADR's revision log, and an Accepted ADR, except its Decision (and Consequences) when an accepted amending ADR updates them (`docs/adr/README.md`).

## 4. Follow-ups

If an ADR was accepted or revised: copy each of its follow-ups into the issue it names (rule 4).

## 5. Record

In the PR body's "Sweep" section: each search and its result, for example:

```text
git grep -n "exact KB budget" → engineering.md:63 fixed; no other hits.
gh issue list --search "exact KB budget in:body is:open" → #45 fixed.
```

List the documents in "Docs touched", or write "no docs affected" with the reason.
