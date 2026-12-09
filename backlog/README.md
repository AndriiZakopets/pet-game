# Backlog

Tasks live in **GitHub Issues** of `AndriiZakopets/pet-game`, with one Project ("pet-game") as the owner's board (ADR-0009, Accepted 2026-12-06). This folder holds no open task any more:

- `completed/` — tasks finished before the migration, frozen as history. Never edited.
- `MIGRATED.md` — the map from every migrated `task-N` to its issue `#M` (task-107, 2026-12-06). Old documents, ADRs and research reports still say `task-N`; look the number up there. Issue numbers share a sequence with pull requests, so `task-N` and `#N` never match.

## Conventions

- **Issue = task.** Body sections: Goal, Context, Deliverables, Acceptance criteria (a task list), Notes. A task is small enough for one focused chat; split anything bigger. Acceptance criteria are checkable by someone who did not do the work.
- **Types:** `Epic` (one per area), `Feature` (player-visible behaviour), `Task` (research, decisions, process, docs, infrastructure, content), `Bug`.
- **Epics:** every open non-epic issue is a direct sub-issue of exactly one epic: Foundation and repository readiness; Bootstrap (Phase B); Platform and site (C1); Room platform (C2–C6); First game (Phase D); Second game (Phase F). `gh issue list --type Epic` lists them with their numbers.
- **Milestones** are the ROADMAP steps: `A`, `A12+`, `B`, `C1`…`C6`, `D1`…`D5`, `F1`…`F5`. Every open non-epic issue has one.
- **Labels:** exactly one of `priority:p0`…`priority:p3` (p0 highest) on every open non-epic issue, plus cross-cutting topics (`research`, `owner-decision`, `owner-action`, `a11y`, `i18n`, `security`, `live-compat`, `testing`, `ci`, `docs`, …). No area or phase labels: the epic and the milestone carry them.
- **Dependencies:** native "blocked by" links. Area work is blocked by its refinement issue (the owner's rule "refine before building"), and each refinement issue is blocked by its epic's reference research issue, the first task of the epic; the global refinement (#106) uses all three (#122, #123, #124) (owner, 2026-12-07) but, since 2026-12-08 (owner), gates neither the area refinements nor Phase B.
- **Status:** To Do = open and unassigned; In Progress = open and assigned (the agent assigns itself when it starts); Done = closed by merging a PR that says `Closes #N`. Research awaiting the owner's verdict: the agent's PR says `Refs #N`, the owner's acceptance PR says `Closes #N`.
- **Branch and PR:** branch `<type>/<N>-<slug>` from `main`, made with `gh issue develop N --name <type>/<N>-<slug> --base main --checkout` so it is linked to the issue (ADR-0003, `docs/git-workflow.md`); the PR body says `Closes #N` or `Refs #N`. A task split into several PRs: only the last says `Closes #N`.
- **Links:** the issue shows its work in three places (#168): the linked branch and then its PR in the Development panel; every topic commit on the timeline (the `commit-msg` hook adds `Refs: #N`); every PR that names it on the timeline. A linked PR closes the issue on merge like `Closes #N`, so before opening a `Refs #N` PR the agent removes the branch link (`open-pr`); that PR then shows on the timeline only. If a `Refs #N` merge still closes the issue, the agent reopens it (`review-change` → Merge checklist).
- **Plan, stages and checkpoints:** the agent posts its plan and `Stage:` comments on the issue; a `Checkpoint: plan` or `Checkpoint: merge` line in Notes makes it wait for the owner there (`docs/standards/ai-agents.md` → Task lifecycle).
- **Evidence:** check off the issue's acceptance criteria in its body; the evidence (file, test, command output) and the docs sweep go in the PR body. Decisions that must outlive the PR go into the issue's Notes or a comment.
- **Follow-ups:** an accepted ADR's follow-ups are copied into the issues they name (Notes edit or comment) in the accepting PR. New work found while working becomes a new issue, not scope creep.

## Commands

`gh` 2.106 or later. Agents never need the `project` token scope; the Project adds new issues by itself.

```sh
# Next task: open, unblocked, unassigned, highest priority first
gh issue list --search "is:open -is:blocked no:assignee -type:Epic" --limit 1000 \
  --json number,title,labels \
  --jq 'map({n: .number, t: .title, p: ([.labels[].name | select(startswith("priority:"))][0] // "priority:p9")}) | sort_by(.p, .n) | .[:5][] | "#\(.n) \(.p) \(.t)"'

# One epic's open children
gh issue view <epic> --json subIssues --jq '.subIssues.nodes[] | select(.state == "OPEN") | "#\(.number) \(.title)"'

# Read and start
gh issue view N
gh issue edit N --add-assignee @me

# Create (type, parent epic, milestone, priority, blockers in one command)
gh issue create --title "…" --type Task --parent <epic> --milestone C1 \
  --label "priority:p3,i18n" --blocked-by <M> --body-file body.md

# Link and update
gh issue edit N --add-blocked-by M
gh issue edit N --body-file body.md          # check off criteria, add Notes
gh issue comment N --body "…"

# Search open issues during a docs sweep
gh issue list --search "<old value> in:body is:open" --limit 1000

# Close: merge a PR whose body says "Closes #N" (the agent, after the review loop: docs/standards/ai-agents.md)
```
