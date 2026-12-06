---
name: open-pr
description: Open a pull request into main for the current topic branch. Rebases on origin/main, writes the body with every section of the repository's PR template (summary, task, testing, skills used, docs touched, sweep, decided-by-agent items, owner questions, monthly cost, live-compatibility impact, merge order) and runs gh pr create. Use as the last step of every lane.
---

# Open a pull request

Implements `docs/standards/engineering.md` → Change management and Documentation stays current rule 6, ADR-0008 (PRs only) and ADR-0003 (git workflow).

## 1. Before

- `docs-sweep` is done and recorded in the task Notes.
- Every acceptance criterion you claim is checked with evidence in Notes.
- Commits follow Conventional Commits (`type(scope): subject`, imperative, lower case, no period).

## 2. Rebase

```sh
git fetch origin
git rebase origin/main
git push -u origin HEAD            # after a rebase of a pushed branch: git push --force-with-lease
```

Never merge `main` into the branch, never push to `main`, never use `--no-verify`.

## 3. Title

A Conventional Commit, because with squash merges it becomes the commit on `main` (ADR-0003 final draft): `docs(task-11): finalize agent rules and standards`.

## 4. Body

Use every heading of `.github/pull_request_template.md`, in order. `gh pr create --body` does not apply the template, so write the headings yourself (or `--template .github/pull_request_template.md` interactively). Write "none" with a reason rather than dropping a heading. Required content:

- **Task:** `backlog/tasks/task-N-*.md` link.
- **How it was tested:** commands and results; for behaviour the tests do not cover, where you ran it (local stack or preview URL), the steps and what you saw (`docs/standards/ai-agents.md` → Verifying a change); or "docs only".
- **Skills used:** each skill from `.claude/skills/` followed in this work (ADR-0010 counts them to find unused skills), or "none".
- **Docs touched** and **Sweep:** from the task Notes.
- **Decided by agent:** every such item, each "owner to confirm".
- **Owner questions:** options and a recommendation each.
- **Monthly cost:** each new paid resource with its monthly cost, or "none" (`docs/VISION.md` budget).
- **Live-compatibility impact:** protocol, snapshot or deploy risk, or "none".
- **Merge order:** PRs this one depends on, if any.

End the body with the attribution line your tool requires, if any.

## 5. Create

```sh
gh pr create --base main --title "<title>" --body-file <file>
```

Then add the PR URL to the task Notes in the next commit if the task continues. Do not merge; the owner merges (squash).
