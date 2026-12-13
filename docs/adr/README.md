# Architecture Decision Records

One file per decision: `NNNN-short-title.md`, numbered sequentially, copied from [template.md](template.md).

Statuses: `Proposed` (drafted, awaiting the owner) → `Accepted` or `Rejected`. A later decision that replaces an accepted one marks it `Superseded by ADR-NNNN`. A later decision that changes only part of one names it in its own `Changes` line, and the older ADR's status line gets `Amended by ADR-NNNN (YYYY-MM-DD): <what>`. When the amending ADR is accepted, the same PR also updates the amended ADR's Decision (and its Consequences, if affected) to state the current rule, with a dated `Amended by ADR-NNNN (YYYY-MM-DD)` note where it changed and a revision-log line (owner, 2026-12-10, ADR-0025). This applies to every amendment; amendments accepted before that date are being backfilled in [#155](https://github.com/AndriiZakopets/pet-game/issues/155). Context, Options considered, Changes, Follow-ups, Owner's verdict and the revision log stay as history; otherwise accepted ADRs are not rewritten.

Agents draft ADRs as `Proposed`. Only the owner moves an ADR to `Accepted`.

| ADR | Title | Status |
|---|---|---|
| [0001](0001-record-decisions-as-adrs.md) | Record decisions as ADRs | Accepted |
| [0002](0002-repository-language.md) | Repository language | Accepted |
| [0003](0003-git-workflow.md) | Git workflow: short-lived topic branches, squash merges, Release PR to production | Accepted; amended by 0020, 0021, 0027 |
| [0004](0004-product-baseline.md) | Product baseline: browser, i18n, accessibility | Accepted |
| [0005](0005-netcode-model.md) | Netcode model: authoritative server, input delay, shared present | Accepted |
| [0006](0006-stack.md) | Technology stack | Accepted; amended by 0017, 0024, 0027 |
| [0007](0007-runtime-and-deploys.md) | Google Cloud runtime and session-safe deploys | Accepted; amended by 0003, 0027 |
| [0008](0008-code-hosting-ci.md) | Code hosting and CI/CD: GitHub Free, GitHub Actions, local guard for `main` | Accepted; amended by 0011, 0003, 0007, 0027 |
| [0009](0009-backlog-tooling.md) | Backlog tooling: GitHub Issues and one Project as the single source of truth | Accepted; amended by 0020, 0022 |
| [0010](0010-ai-dev-framework.md) | AI development framework: in-house skills, hooks and subagents on top of AGENTS.md | Accepted; amended by 0021, 0025 |
| [0011](0011-environments-testing.md) | Environments and the testing strategy | Accepted; amended by 0027 |
| [0012](0012-mcp-automation.md) | MCP servers and the automation security model | Accepted; amended by 0021, 0022, 0026 |
| [0013](0013-observability-security-cost.md) | Observability, abuse protection and cost guards | Accepted; amended by 0011, 0010 |
| [0014](0014-functional-core-imperative-shell.md) | Functional core, imperative shell, and the testing bar | Accepted |
| [0015](0015-monorepo.md) | One monorepo | Accepted |
| [0016](0016-google-cloud.md) | Google Cloud is the only hosting platform | Accepted |
| [0017](0017-platform-room-runtime.md) | Platform room runtime with opt-in sync kits and host pools | Accepted; amended by 0007, 0013 |
| [0019](0019-level-authoring.md) | Level authoring: hand-written data now, Tiled with a pure converter later | Proposed |
| [0020](0020-dependency-updates.md) | Dependency updates with Dependabot, vulnerability scanning with `pnpm audit` | Accepted |
| [0021](0021-agent-merges-after-review-loop.md) | Agents merge their own PRs after an independent review loop | Accepted; amended by 0022, 0025 |
| [0022](0022-agents-use-owner-gh-login.md) | Agents use the owner's `gh` login; no GitHub MCP server | Accepted; amended by 0026 |
| [0023](0023-license-policy.md) | License policy: all rights reserved, permissive dependencies only | Accepted |
| [0024](0024-web-router.md) | Router for the platform web shell: React Router in declarative mode | Accepted |
| [0025](0025-one-agent-runs-a-task-end-to-end.md) | One agent runs a task end to end, with owner checkpoints and an optional orchestrator | Accepted |
| [0026](0026-topic-branches-linked-to-issues.md) | Topic branches are created linked to their issue | Accepted |
| [0027](0027-release-pipeline-as-built.md) | The release pipeline as built: departures from ADR-0003, 0006, 0007, 0008 and 0011 | Accepted |

ADR-0018 is reserved for [#62](https://github.com/AndriiZakopets/pet-game/issues/62) (see the issue); ADR-0019 is [#63](https://github.com/AndriiZakopets/pet-game/issues/63), Proposed. Other new ADRs take the next number after the highest existing or reserved one.
