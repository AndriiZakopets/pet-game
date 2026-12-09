---
name: open-pr
description: Open a pull request into main for the current topic branch. Rebases on origin/main, writes the body with every section of the repository's PR template (summary, task, testing, skills used, docs touched, sweep, decided-by-agent items, owner questions, monthly cost, live-compatibility impact, merge order), runs gh pr create and checks which issue it closes. Use before review-change in every lane (run-task stage 7).
---

# Open a pull request

Implements `docs/standards/engineering.md` → Change management and Documentation stays current rule 6, ADR-0008 (PRs only) and ADR-0003 (git workflow).

## 1. Before

- `docs-sweep` is done; its searches go in the PR body.
- Every acceptance criterion you claim is checked off in the issue body (`gh issue edit N --body-file`), with its evidence in the PR body.
- Commits follow Conventional Commits (`type(scope): subject`, imperative, lower case, no period).

## 2. Rebase

```sh
git fetch origin
git rebase origin/main
git push -u origin HEAD            # after a rebase of a pushed branch: git push --force-with-lease
```

Never merge `main` into the branch, never push to `main`, never use `--no-verify`.

## 3. Title

A Conventional Commit, because with squash merges it becomes the commit on `main` (ADR-0003): `docs(standards): finalize agent rules and standards`.

## 4. Body

Use every heading of `.github/pull_request_template.md`, in order. `gh pr create --body` does not apply the template, so write the headings yourself (or `--template .github/pull_request_template.md` interactively). Write "none" with a reason rather than dropping a heading. Required content:

- **Task:** `Closes #N` (merging closes the issue), or `Refs #N` for research whose ADR awaits the owner and for partial work, including every PR but the last of a split task (`run-task` → Several PRs). Anywhere else in the body, write other issue numbers without `close`, `fix` or `resolve` in front of them: GitHub reads those as closing keywords even inside backticks.
- **How it was tested:** commands and results; for behaviour the tests do not cover, where you ran it (local stack or preview URL), the steps and what you saw (`docs/standards/ai-agents.md` → Verifying a change); or "docs only".
- **Skills used:** each skill from `.claude/skills/` followed in this work (ADR-0010 counts them to find unused skills), or "none".
- **Docs touched** and **Sweep:** from `docs-sweep`.
- **Decided by agent:** every such item, each "owner to confirm".
- **Owner questions:** options and a recommendation each.
- **Monthly cost:** each new paid resource with its monthly cost, or "none" (`docs/VISION.md` budget).
- **Live-compatibility impact:** protocol, snapshot or deploy risk, or "none".
- **Merge order:** PRs this one depends on, if any.

End the body with the attribution line your tool requires, if any.

## 5. Create

A `Refs #N` PR from a branch made with `gh issue develop` (`work-task` step 2) first drops the branch's link to the issue: a PR opened from a linked branch is linked too, and merging it would close the issue. The branch itself stays.

```sh
gh api graphql -F n=N -f query='query($n:Int!){repository(owner:"AndriiZakopets",name:"pet-game"){issue(number:$n){linkedBranches(first:20){nodes{id ref{name}}}}}}' \
  --jq '.data.repository.issue.linkedBranches.nodes[] | select(.ref.name == "<branch>") | .id'   # LB_… or nothing
gh api graphql -f query='mutation{deleteLinkedBranch(input:{linkedBranchId:"<LB_…>"}){issue{number}}}'
```

Then open it:

```sh
gh pr create --base main --title "<title>" --body-file <file>
```

A stacked PR uses `--base <lower-branch>` instead (`run-task` → Several PRs).

Check the closing references right away:

```sh
gh pr view <n> --json closingIssuesReferences --jq '[.closingIssuesReferences[].number]'   # [N] with Closes #N, [] with Refs #N
```

Wrong: fix the body (`gh pr edit <n> --body-file <file>`) and check again. Do not merge yet: next come CI and the review loop in `review-change`, which ends with the merge.
