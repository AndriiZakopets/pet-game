# Research reports

One report per foundation question: `NNN-short-title.md`. Reports up to 013 match their old task number (task-3 → `003-…`); since the backlog moved to GitHub Issues (ADR-0009), a new report takes the next free `NNN` after the highest in this folder, and its header names the issue.

## Writing a report

1. Gather facts from **primary sources**: official docs, pricing pages, release notes, source repositories. Record the URL and access date for every fact that drives the recommendation. Check that each tool is maintained (recent release, active issues).
2. Compare **at least three options**, including the simplest viable one.
3. Evaluate every option against the project constraints: monthly cost within the budget in `docs/VISION.md`, live compatibility, solo-developer effort, AI-agent friendliness (docs quality, MCP support, popularity), lock-in.
4. Mark anything uncertain as **unverified** instead of guessing.
5. End with a recommendation and the open questions only the owner can answer.

Then draft the ADR (`docs/adr/template.md`) as `Proposed`, linking the report, and summarize the result to the owner in Ukrainian in chat.

## Report skeleton

```markdown
# NNN: Title

- Issue: #N
- Date: YYYY-MM-DD

## Question
## Constraints that matter here
## Options
### Option A
What it is · fit · monthly cost · risks · sources
## Comparison table
## Recommendation
## Open questions for the owner
## Sources
```
