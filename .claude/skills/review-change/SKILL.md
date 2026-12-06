---
name: review-change
description: Review a change in a fresh context before opening or finishing a pull request. Hands the diff and the task file to the read-only reviewer subagent (or runs the same checklist inline in tools without subagents), then triages and fixes the findings. Use at step 7 of every lane.
---

# Review a change

## 1. Get a fresh review

- **Claude Code:** run the `reviewer` subagent with only this prompt: the base (`origin/main`) and the task file path. Do not pass your own conclusions; a reviewer handed your hypothesis tends to confirm it.
- **Other tools, or lane S self-check:** read `.claude/agents/reviewer.md` and follow its procedure yourself, after re-reading the diff from scratch with `git diff origin/main...HEAD`.

## 2. Triage the findings

For each finding:

- **Blocker or should-fix:** fix it, or explain in the PR body why it is wrong (with the evidence).
- **Nit:** fix it if it takes a minute; otherwise leave it.
- **Out of scope:** create a backlog task (next free number per `backlog/README.md`) and mention it in Notes.

## 3. Re-check

After fixes, re-run the checks the reviewer cited (tests, lint, `git grep`). A second reviewer pass is only needed if the fixes changed behaviour.

## 4. Record

In the task Notes: "Reviewed by the reviewer subagent (date): N findings, M fixed, K rejected with reason" plus any new tasks.
