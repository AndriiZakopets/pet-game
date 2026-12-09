---
name: write-spec
description: Turn a task issue's goal into a checkable spec before implementing a feature (lane F). Writes EARS acceptance criteria, clarify questions, an analyze pass against the standards, and the test level for each criterion into the issue body. Use after work-task picks lane F, or when a task's criteria are vague.
---

# Write a spec

Default role (`docs/standards/ai-agents.md` → Model and session 2). The spec goes into the issue body before any code is written; the PR links the issue.

## 1. Clarify

List what the goal leaves open: inputs, limits, error cases, who sees what, which locale and device, what happens on reconnect or during a release. For each gap, decide it yourself if it is light and reversible (record "decided by agent"), otherwise write an owner question with options and a recommendation. Do not stop work to ask; the owner answers on the PR.

## 2. Write acceptance criteria in EARS

One behaviour per criterion, each checkable by someone who did not write it:

| Pattern | Template |
|---|---|
| Ubiquitous | THE <system> SHALL <response> |
| Event | WHEN <trigger> THE <system> SHALL <response> |
| State | WHILE <state> THE <system> SHALL <response> |
| Unwanted | IF <condition> THEN THE <system> SHALL <response> |
| Optional | WHERE <feature is enabled> THE <system> SHALL <response> |

Use glossary terms (`docs/GLOSSARY.md`): room, member, player, seat, host, safe point.

## 3. Analyze against the standards

For each criterion, check and add criteria for what applies:

- **Localization** (`docs/standards/i18n.md`): every new user-facing string is a message in `uk` and `en`; plurals with all `uk` categories.
- **Accessibility** (`accessibility.md`): keyboard path, accessible names, announcements; game baseline for game features.
- **Security** (`security-privacy.md`): inputs validated at the boundary, rate limits, no tokens in logs or URLs.
- **Live compatibility** (`live-compatibility.md`): protocol N-1, snapshot expand/contract, feature flag for unfinished work.
- **Performance and wire size** (`engineering.md`): shell KB budget, bytes per tick.
- **Functional core** (`engineering.md`): which part is pure core and which is shell.

## 4. Test level per criterion

Pick the lowest level that can catch the failure (`engineering.md` → Testing): unit or property (core), deterministic simulation, contract, integration, release simulation, bots, end-to-end. Write it next to the criterion, for example `— unit + property (room-core)`.

## 5. Record

Write the criteria into the issue's "Acceptance criteria" (a task list) and the decisions and questions into its Notes: `gh issue view N --json body --jq .body > body.md`, edit, `gh issue edit N --body-file body.md`.
