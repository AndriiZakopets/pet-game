# Standards

Each standard states its rules, then how each rule is enforced: by a named tool or check (lint, typecheck, test, CI job, git or agent hook), or marked **review-only**. Checks marked with an issue number are specified there and built in Phase B (Bootstrap epic [#22](https://github.com/AndriiZakopets/pet-game/issues/22)). Sections that rest on a Proposed ADR say so.

| File | Covers |
|---|---|
| [ai-agents.md](ai-agents.md) | How agents work here: instruction layers and budgets, skills, subagents, hooks, branch and PR rules, decision policy |
| [live-compatibility.md](live-compatibility.md) | Releasing without breaking sessions: protocol versioning, asset retention, migrations, feature flags, canary and rollback (procedure in `docs/runbooks/`) |
| [i18n.md](i18n.md) | Localization: Ukrainian + English, plurals, formatting, switching |
| [accessibility.md](accessibility.md) | WCAG 2.2 AA for platform UI, game accessibility baseline |
| [security-privacy.md](security-privacy.md) | Server authority, input validation, abuse protection, secrets, personal data |
| [engineering.md](engineering.md) | Functional core / imperative shell, core paths and package boundaries, lint, testing bar with coverage and mutation thresholds, docs-stay-current rule and drift checks, wire-size and KB budgets, browser support |
