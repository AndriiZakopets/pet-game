# ADR-0012: MCP servers and the automation security model

- **Status:** Accepted (2026-12-06). Amended by [ADR-0021](0021-agent-merges-after-review-loop.md) (Accepted 2026-12-07): agents merge topic PRs after an independent review. Amended by [ADR-0022](0022-agents-use-owner-gh-login.md) (Accepted 2026-12-07): agents use the owner's gh login, no GitHub MCP server. Amended by [ADR-0026](0026-topic-branches-linked-to-issues.md) (Accepted 2026-12-10): gh issue develop creates the topic branch. Note (2026-12-06): ADR-0009 and ADR-0010 are now Accepted, and ADR-0009's revision dropped the Backlog.md migration (GitHub Issues instead), so the "Backlog.md migration" mention in Follow-ups reads as history.
- **Date:** 2026-12-06
- **Research:** [docs/research/009-mcp-automation.md](../research/009-mcp-automation.md)
- **Changes:** none to a decision. It builds on [ADR-0007](0007-runtime-and-deploys.md) (`deploy-preview` / `deploy-release`, two projects) and [ADR-0008](0008-code-hosting-ci.md) (local hooks, release gate). One follow-up of ADR-0007 is answered differently than it was phrased: ADR-0007 asked for a Cloud Run MCP server "within the `deploy-preview` / `deploy-release` identities"; here those identities stay CI-only, and agents reach Cloud Run through Google's managed MCP endpoint as a read-only identity (`agent-reader`), so no MCP server ever holds deploy rights. ADR-0007 also named the "Terraform MCP server (provider docs)"; the IaC docs server here is OpenTofu's, matching ADR-0007's chosen tool, with Terraform MCP as fallback. [ADR-0010](0010-ai-dev-framework.md) (Proposed) says "No MCP server unless task-9 adopts it; prefer CLIs (`gh`, `gcloud`)": this ADR is that adoption, limited to the servers listed below, and CLIs stay preferred where they do the same job (`gh` for PR work, `gcloud` for anything the remote servers do not cover).

## Context

Agents should build, deploy and debug without the owner, while production changes only through the pipeline (AGENTS.md). The forces:

- **GitHub Free, private repository:** no rulesets, required checks or auto-merge. *(Amended 2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): the repository is public, where Free offers all three; none is turned on yet (owner's call, `docs/runbooks/github-settings.md`), so the rest of this line still holds. Since 2026-12-12 ([#231](https://github.com/AndriiZakopets/pet-game/issues/231)) ruleset `main` refuses direct pushes, force pushes and deletion of `main`, API writes included.)* `main` is guarded by local hooks and by the release gate in `release.yml` (ADR-0008). Any API write skips the hooks.
- **Agents today use the owner's classic `gh` token** (`repo, workflow, read:org, gist`): every repository, and API writes to `main`.
- **Agents run as the owner's OS user.** Any credential the owner keeps logged in on the PC is reachable by an agent, so a read-only identity means something only if no stronger credential is stored there.
- **Prompt injection** reaches agents through web pages, community docs, GitHub content and logs carrying player-controlled strings. MCP servers do not stop it; the agent's permissions limit what it can cause.
- **No keys, least privilege, agents get no production write access** (`security-privacy.md`). Budget ≈ $0 for this.
- ADR-0007's follow-up for task-9 reads: "Terraform MCP server (provider docs) and Cloud Run MCP within these identities"; ADR-0008 asked for the GitHub MCP server and agent token scopes.

## Options considered

Details, versions and sources in research 009 → Options.

1. **Code host access**
   - A. Owner's classic token with `gh` only (status quo). $0. Too broad.
   - B. **Fine-grained PAT for this repository, used by `gh` and the remote GitHub MCP server** with restricted toolsets. $0. Cannot stop pushes to `main` (no branch-level limit), so hooks and release gate stay the guard.
   - C. Machine user (second GitHub account). $0. Separate audit trail; full write access as a collaborator; one more account.
   - D. GitHub App. $0. Short-lived tokens, but a private key on the PC and a token-minting step.
2. **Google Cloud**
   - A. `gcloud` CLI only.
   - B. Local `gcloud-mcp` / `observability-mcp`: preview, "not officially supported", no release since early 2026.
   - C. **Google-managed remote MCP servers plus `gcloud`**: maintained, IAM-controlled, a deny policy can force read-only tool use.
   - D. `cloud-run-mcp`: active, but built around deploying, which belongs to CI.
   - E. Firebase MCP: deploys, no read-only flag.
3. **IaC docs:** none / **OpenTofu MCP hosted endpoint** (no install, dormant since 2025-06) / Terraform MCP `registry` toolset (maintained, needs Docker or a binary).
4. **Browser:** Playwright scripts only / **Playwright MCP** / **Chrome DevTools MCP**. The two servers complement each other.
5. **Docs lookup:** web search only / **Context7** (free tier) / DeepWiki / Google Developer Knowledge (preview, API key).
6. **Merge gate** (the one gate GitHub Free lacks)
   - M1. The owner merges. One manual step per PR.
   - M2. The agent merges after checks pass. Honour system.
   - M3. **Merge-bot workflow** that merges labelled, green PRs and dispatches `release.yml`. $0.
   - M4. GitHub Pro: rulesets, required checks, auto-merge. About $4/month.

## Decision

Accepted by the owner on 2026-12-06 with the recommendations (see Owner's verdict), except the merge bot: it is deferred and not planned. *(Amended by ADR-0021, 2026-12-07: agents merge topic PRs after an independent review loop; the owner merges the Release PR. Amended by ADR-0022, 2026-12-07: agents use the owner's `gh` login, and there is no GitHub MCP server.)*

### MCP servers

`.mcp.json` at the repository root lists the project servers. It never contains a secret; tokens come from environment variables by name.

| Server | Endpoint / package | Settings |
|---|---|---|
| `playwright` | `@playwright/mcp@0.0.86` | `--isolated --headless` |
| `chrome-devtools` | `chrome-devtools-mcp@1.15.0` | `--isolated --headless --no-usage-statistics --no-performance-crux` |
| `context7` | `https://mcp.context7.com/mcp` | no API key (free tier) |
| `opentofu` | `https://mcp.opentofu.org/mcp` | read-only registry docs; if the endpoint disappears, switch to HashiCorp's Terraform MCP with `--toolsets=registry` |

No `github` server: agents use `gh` on the owner's login; re-adding the server needs a new amendment of this ADR. *(Amended by ADR-0022, 2026-12-07: the `github` row, with its `GITHUB_MCP_PAT` and excluded tools, is removed.)*

Added in task-12, once the agent Google identity exists: the Google-managed remote servers for Cloud Logging, Cloud Monitoring, Cloud Trace, Error Reporting, Cloud Run and Compute Engine (`https://<service>.googleapis.com/mcp`), for both projects, authenticated through a pre-registered OAuth client or a `headersHelper` that mints an impersonated access token (Google has no dynamic client registration).

Not used: local `gcloud-mcp` and `observability-mcp`, `cloud-run-mcp`, Firebase MCP. Deploys happen only in CI. No backlog server, consistent with ADR-0009: tasks are GitHub Issues, reached with `gh`.

Rules for every server:

- **Pin exact versions** of local packages; update them like any dependency, in a PR. `npx -y <pkg>@<x.y.z>` pins only the top-level package: its transitive dependencies still float within their semver ranges until the servers move under the pnpm lockfile (follow-up below).
- **`.mcp.json` changes are dependency changes.** Interactive Claude Code sessions ask before using a project server, but non-interactive runs (`claude -p`), Agent SDK runs, cloud sessions outside a project's threads, and `bypassPermissions` sessions when `skipDangerousModePermissionPrompt` is set in user or managed settings load it without approval [research 009 → Claude Code]. Once merged, a change to `.mcp.json` runs in every such agent session, so review it like a new dependency. A session opts out with `--strict-mcp-config` or `disabledMcpjsonServers`.
- **Branch writes go through `git`**, so the hooks run, never through the GitHub API (ADR-0022); the one exception is `gh issue develop` creating the topic branch at `main`'s head *(Amended by ADR-0026 (2026-12-10))*.
- A new server needs an ADR amendment or a task that names it, with publisher, maintenance, auth and permissions.

### Identities

| Identity | Used by | GitHub | nonprod (staging, previews) | prod |
|---|---|---|---|---|
| owner | the owner: bootstrap, emergencies | admin | owner | owner |
| agent | local agents (`git`, `gh`, MCP) | the owner's `gh` login: every repository of the owner, `workflow` scope (ADR-0022) | `agent-reader@…-nonprod`: read-only, no writes | `agent-reader@…-prod`: observability and status only |
| `deploy-preview` | `ci.yml` on PRs (WIF) | — | preview deploys (ADR-0007) | read for `tofu plan` |
| `deploy-release` | `release.yml` on `main` (WIF) | — | deploys, `tofu apply` | deploys, `tofu apply` |
| merge bot (deferred, not planned) | `automerge.yml` (`GITHUB_TOKEN`), only if the owner later asks for it | would merge PRs that pass the checklist and dispatch `release.yml` | — | — |

- **Agent Google principal:** a dedicated Google account whose only permission is `roles/iam.serviceAccountTokenCreator` on the two `agent-reader` service accounts. No keys. The owner's own Google account is not left logged in on the agent machine; it logs in for bootstrap and is revoked afterwards.
- **`agent-reader@…-nonprod` roles:** `roles/mcp.toolUser`, `roles/logging.viewer`, `roles/monitoring.viewer`, `roles/cloudtrace.user`, `roles/errorreporting.viewer`, `roles/run.viewer`, `roles/compute.viewer`, `roles/datastore.viewer`, `roles/storage.objectViewer` on the releases bucket.
- **`agent-reader@…-prod` roles:** the same without `roles/datastore.viewer` (nicknames are personal data), and object read on `manifests/production.json` only.
- **Both projects:** an IAM deny policy on non-read-only MCP tool calls (Google's documented recipe).
- **Never granted to agents:** `roles/viewer`, Secret Manager, IAM changes, the IaC state bucket, Artifact Registry writes, VM start/stop, impersonation of `deploy-*`.
- **Cloud agent sandboxes** get the GitHub identity only, and verify through PR previews and CI.

### What agents may do per environment

- **local:** everything; commits only on topic branches (hooks).
- **preview and staging:** read status, logs, metrics, traces, errors and test data; change them only by pushing to a PR (preview) or through a merge (staging).
- **production:** read observability and status; change nothing. Rollback runs through the pipeline (runbook).

### Path from task to production

1. Agent works on a topic branch, pushes it (hooks run) and opens a PR with `gh` on the owner's login. *(Amended by ADR-0022.)*
2. `ci.yml`: affected, checks, mutation, e2e with axe, preview deploy as `deploy-preview`. Each job blocks on failure.
3. Agent verifies the preview with Playwright MCP and reads nonprod logs and errors through remote MCP, and posts the evidence on the PR.
4. Merge: **the agent merges a topic PR after an independent fresh-context review loop** (M2 with review, ADR-0021; rules in `docs/standards/ai-agents.md` → Review and merge), unless it waits for the owner; the owner merges the Release PR. No merge bot or GitHub merge checks now. *(Amended by ADR-0021, 2026-12-07: replaces M1, "the owner merges every PR".)* **Deferred, not planned: a merge bot (M3)**, kept here only as the design if the owner asks for it: `automerge.yml` would run on `workflow_run` of a successful `ci.yml` for PRs labelled `automerge`, merge only if every job is green, the PR is not a draft, no file under `.github/workflows/` or `infra/bootstrap/` changed, and the AI review job (task-6) approved, then dispatch `release.yml` (a `GITHUB_TOKEN` merge does not trigger push workflows).
5. `release.yml` as `deploy-release`: release gate (the squash commit of a green PR, or a Release PR commit gated on its push run: ADR-0008 as amended by ADR-0003), build once, staging dark, smoke, canary, promote, drain; automatic rollback on SLI breach.
6. Agent watches production through read-only MCP and closes the task or opens a bug task.

Automatic gates: hooks (client-side), CI jobs, preview deploy restricted to PR events, the release gate, smoke, canary SLIs, automatic rollback. The owner's gate is the merge of the Release PR, the one manual step before production, plus the PRs that wait for an owner answer (ADR-0021).

## Consequences

**Easier**

- An agent's Google credential cannot change anything anywhere. *(Amended by ADR-0022: its GitHub access is the owner's `gh` login, so it no longer reaches only one repository.)*
- Agents debug previews, staging and production from logs, metrics and errors without asking the owner.
- Agents can test previews in real browsers and look up current library and provider docs.
- $0 a month: every server is free; Context7 stays on its free tier; Google's MCP layer is believed free (unverified), and the reads fit free quotas.

**Harder**

- **`.mcp.json` has no approval step in unattended sessions.** A merged server addition or URL change takes effect in every such session: non-interactive runs (`claude -p`), Agent SDK runs, cloud sessions outside a project's threads, and `bypassPermissions` sessions when `skipDangerousModePermissionPrompt` is set in user or managed settings. The guard is PR review of `.mcp.json` like a dependency change; `--strict-mcp-config` or `disabledMcpjsonServers` opts a session out.
- **`main` is still guarded client-side.** The owner's `gh` login can push to `main` through the API; the git hooks, the agent's command guard (`.claude/hooks/guard-bash.sh`) and the release gate are what stop it. *(Amended by ADR-0022.)* Platform enforcement needs GitHub Pro (ADR-0008's trigger).
- The owner manages one more credential: the agent Google account. *(Amended by ADR-0022: no agent PAT.)*
- Playwright MCP is pre-1.0 and the OpenTofu endpoint is unmaintained; either may need replacing.
- Prompt injection stays possible. Its reach is what the owner's `gh` login can do (every repository, `workflow` scope; ADR-0022) plus reading observability data.

**Follow-ups**

- **task-12 (Phase B):**
  - In `infra/bootstrap/`: the `agent-reader` service accounts in both projects with the roles above, `roles/iam.serviceAccountTokenCreator` for the agent Google account, the deny policy on non-read-only MCP tools, and enabling the remote MCP endpoints. Applied by the owner.
  - Check: whether enabling a remote MCP server needs more than `gcloud services enable`; the exact name of the MCP tool-call permission in deny policies; how Claude Code authenticates to Google's remote servers: a pre-registered OAuth client (`--client-id`) or a `headersHelper` that mints an impersonated access token for `agent-reader`; then add those servers to `.mcp.json`.
  - Check that `npx` stdio servers start from `.mcp.json` on Windows without a `cmd /c` wrapper.
  - Move the stdio MCP servers (`@playwright/mcp`, `chrome-devtools-mcp`) into root `devDependencies` under the pnpm lockfile and start them from there (e.g. `pnpm exec`), so transitive dependencies are locked too.
  - `release.yml` accepts `workflow_dispatch` on `main`; confirm the `deploy_role = release` mapping holds for a dispatch.
  - Deferred, not planned (owner, 2026-12-06): `automerge.yml` with the checklist above. Written only if the owner later asks for a merge bot.
- **task-11:** Claude Code permission rules that deny the branch-writing GitHub tools (`mcp__github__merge_pull_request` and the rest) and any `gcloud` command that impersonates `deploy-*`; document `disabledMcpjsonServers` for collaborators; a check that `.mcp.json` contains no literal tokens.
- **task-6:** the AI review job that the merge-bot checklist would require; no longer required while the merge bot is deferred (owner, 2026-12-06).
- **task-8:** use Playwright MCP and Chrome DevTools MCP in the "agent tests on a real environment" procedure.
- **Backlog.md migration task (ADR-0009, if it runs):** decide between its CLI and its MCP server.
- **task-10:** watch Google MCP and log-read usage against free quotas (task-10 closed with ADR-0013; this goes to task-12's dashboard).
- **Owner, outside the repository:** create the fine-grained PAT and put it in `GITHUB_MCP_PAT` (and `gh auth login --with-token`); create the agent Google account.
- **task-12 (owner wish, 2026-12-06: "connect more free tools for maximum quality"):** evaluate more free MCP servers and agent skills for development (for example the GitHub server's `projects` toolset, Google Cloud's agent skills). None is added by this ADR; each one adopted needs its own amendment of this ADR (see Rules for every server).

**Revisit when** the owner asks for merge automation (the deferred merge bot), a collaborator joins (GitHub Pro or a public repository, ADR-0008), Google's managed Cloud CLI MCP server leaves preview, the OpenTofu endpoint goes away, or a cloud agent sandbox supports workload identity federation.

## Owner's verdict

- **2026-12-06: accepted** with the recommendations:
  1. Agent GitHub identity: a fine-grained PAT for this repository only.
  2. Workflows permission on the agent PAT: off.
  3. Merge gate: the owner merges (M1). Merge gating stays the local git hooks only; the owner does not want merge bots or merge checks now, so the merge bot (M3) is deferred and not planned.
  4. Agent Google principal: a dedicated agent Google account that can only impersonate the read-only `agent-reader` service accounts.
  5. Production read scope: observability and status only.
  6. Docs lookup: Context7 free tier.
  7. Cloud agent sandboxes: GitHub only for now.
- **Owner wish:** "connect more free tools for maximum quality". No server is added now; task-12 evaluates more free MCP servers and skills (Follow-ups), each needing its own amendment of this ADR.

Questions as put to the owner (research 009 → Open questions):

1. Agent GitHub identity: fine-grained PAT (recommended), machine user, GitHub App, or the classic token.
2. Workflows permission on the agent PAT: off (recommended) or on.
3. Merge gate: M1 now, M3 after task-12 (recommended); M2; or GitHub Pro (M4).
4. Agent Google principal: dedicated account (recommended) or the owner's account impersonating the read-only accounts.
5. Production read scope: observability only (recommended) or also Firestore.
6. Docs lookup: Context7 free tier (recommended) or DeepWiki / Google Developer Knowledge only.
7. Cloud sandboxes: GitHub only for now (recommended).

## Revision log

- 2026-12-06, accepted (see Owner's verdict).
- 2026-12-10, amended in place ([#155](https://github.com/AndriiZakopets/pet-game/issues/155), ADR-0025's rule): Decision intro, MCP servers table and rules, the agent's GitHub identity, Path from task to production steps 1 and 4 and the gates line, Path step 5's release gate (ADR-0003), and Consequences follow ADR-0021 (agents merge topic PRs after the review loop) and ADR-0022 (the owner's `gh` login, no GitHub MCP server); the backlog-server line follows the accepted ADR-0009.
- 2026-12-10, amended by ADR-0026: Decision, rule "Branch writes go through `git`".
- 2026-12-12, [#231](https://github.com/AndriiZakopets/pet-game/issues/231): ruleset `main` created by the owner (note on GitHub Free in Context).
