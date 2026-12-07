---
name: review-change
description: Review an open pull request in a fresh context, fix the findings in rounds, then merge it. Hands the PR and the task issue to a reviewer with none of the task's history (a fresh thread or the read-only reviewer subagent), triages and fixes, repeats up to 3 rounds, and merges with gh pr merge --squash unless the PR waits for the owner. Use after open-pr in every lane.
---

# Review and merge a change

Restates `docs/standards/ai-agents.md` → Review and merge (ADR-0021). When they disagree, the standard wins; fix this skill.

## 1. Get a fresh review

The reviewer has none of the task's history. Give it only the PR number, the issue number (none for a Dependabot PR) and the base branch name (`main`); never your own conclusions, because a reviewer handed your hypothesis tends to confirm it.

- **Claude Code:** a new `reviewer` subagent call (never a continued one), or a fresh thread when the orchestrator runs one.
- **Other tools:** a fresh chat that reads `.claude/agents/reviewer.md` and follows it.

## 2. Triage and fix

For each finding:

- **Blocker or should-fix:** fix it, or answer it on the PR with evidence.
- **Nit:** fix it if it takes a minute; otherwise leave it.
- **Out of scope:** create an issue (`backlog/README.md` → Commands) and mention it in the PR body.

Re-run the checks the reviewer cited, re-run `docs-sweep` for values the fix changed, push, and record the round in the PR body: "Review round N (date): X findings, Y fixed, Z answered with reason".

## 3. Repeat

Back to step 1 with a new fresh reviewer until a round leaves no blocker or should-fix. After round 3 with one still open: stop, list them in the PR under Owner questions, and ask the owner.

## 4. Merge or hand to the owner

Leave the PR open for the owner, and say why in the PR, when it has an open owner question, an `owner-decision` or `owner-action` item, a Proposed ADR awaiting a verdict, a new paid resource or cost increase, the `do-not-merge` label, or it is a Release PR.

Otherwise:

```sh
git fetch origin && git rebase origin/main && git push --force-with-lease   # only if main moved
# if the rebase had conflicts, run one more review round first
gh pr checks <n>                       # green, when the PR has checks
gh pr merge <n> --squash               # the PR title becomes the commit on main
```

A merge with `Closes #N` closes the issue. The work is done.
