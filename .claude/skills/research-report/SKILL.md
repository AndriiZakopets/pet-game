---
name: research-report
description: Research a foundation or design question and record it as a report in docs/research plus a Proposed ADR in docs/adr, following the repository's research rules and decision policy. Use for lane R tasks, or when a feature hits a choice that is costly to reverse.
---

# Research report and Proposed ADR

Condenses `docs/research/README.md`, `docs/adr/README.md` and `docs/adr/template.md`. They win on conflict.

## 1. Frame

- Write the question and the constraints that matter: budget (`docs/VISION.md`: ≤ $10/month besides the AI subscription), live compatibility, solo-developer effort, agent friendliness, lock-in, the accepted ADRs it must respect.
- Report number: the next free `NNN` after the highest in `docs/research/` (`docs/research/README.md`); the header says `Issue: #N`. The ADR number is the one reserved in the issue or `docs/adr/README.md`; otherwise the next free one.

## 2. Gather facts

- Delegate fetching to the `source-fetcher` subagent (Claude Code) or fetch yourself in other tools. Primary sources only; URL and access date for every fact that drives the recommendation; check each tool is maintained.
- Mark anything you could not confirm as **unverified**. Never guess a price or a limit.

## 3. Compare

At least three options, including the simplest viable one. Same criteria for each; a comparison table; the monthly cost of each.

## 4. Write the report

Skeleton from `docs/research/README.md`: Question · Constraints · Options (fit, monthly cost, risks, sources) · Comparison table · Recommendation · Open questions for the owner · Sources.

## 5. Draft the ADR

Copy `docs/adr/template.md`, status `Proposed`, link the report. Decision written as the recommendation. A `Changes` line if it alters part of an accepted ADR. Follow-ups name the issue each one lands in. Add the row to `docs/adr/README.md`.

## 6. Decision policy

- Agents decide only light, reversible points and record them as "decided by agent (date), owner to confirm".
- Anything costly to reverse, or touching budget, security, production or the owner's accounts, is an owner question with options and a recommendation.
- Never create cloud resources, spend money, create secrets or change account settings during research. A spike that needs them is its own task.

## 7. Finish

Task stays `In Progress` until the owner's verdict (`accept-adr`). ROADMAP row: "In review — ADR-NNNN Proposed". Then `docs-sweep` and `open-pr`. Summarize the result to the owner in Ukrainian in chat.
