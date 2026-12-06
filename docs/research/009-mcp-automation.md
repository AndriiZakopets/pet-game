# 009: MCP servers and the automation security model

- Task: task-9
- Date: 2026-12-06
- Outcome: [ADR-0012](../adr/0012-mcp-automation.md) Proposed

## Question

1. Which MCP servers do agents need to build, deploy and debug without the owner? This covers the code host, Google Cloud, IaC, browser testing, docs lookup and the backlog.
2. Which identities do agents act as, and what can each one read or write in local, preview, staging and production?
3. What does a fully automated path from a task to production look like, and which of its gates are automatic checks?

Nothing was installed or configured for this report. No token, service account or IAM binding was created. Those steps are listed for the owner and Phase B (task-12).

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| Production changes ship only through the CI/CD pipeline | AGENTS.md, ADR-0008 | No MCP server may give an agent a write path to production. Deploy tools in MCP servers are turned off or left out. |
| Server authority, least privilege, agents get no production write access | `security-privacy.md` → Secrets and supply chain 2–3 | Agents get read-only cloud identities. Deploys happen only as `deploy-preview` and `deploy-release` (ADR-0007), which only CI can use. |
| No keys | ADR-0007, ADR-0008 | No service-account keys, on CI or on the owner's PC. Tokens that cannot be avoided, such as a GitHub PAT, live in the OS environment or a secret manager and are named by variable in config. |
| GitHub Free, private repository | ADR-0008 | No rulesets, protected branches, required checks or auto-merge [gh-gated-rules], [gh-gated-protected], [gh-gated-automerge]. `main` is guarded only by local hooks plus the CI release gate. |
| Budget ≤ $30 including the AI subscription; infrastructure ≈ $0–10 | VISION | Each server must be free, or its cost must be stated. |
| Personal data (GDPR) | `security-privacy.md` → Personal data | An agent reading production data is processing personal data (nicknames). Keep that to logs, which carry `playerId` only. |
| Solo developer, Windows PC, cloud agent sandboxes | VISION, task-8 | Servers must run on Windows through `npx` or as remote HTTP endpoints, with nothing heavy to install. |

## Facts

All accessed 2026-12-06.

### Claude Code and MCP configuration

- **`.mcp.json` at the repository root** holds project-scoped servers. `${VAR}` and `${VAR:-default}` expand in `command`, `args`, `env`, `url` and `headers`. An unset variable with no default stays as literal text and Claude Code shows a warning [cc-mcp].
- **Interactive sessions ask before using a project server.** Non-interactive runs (`claude -p`), Agent SDK runs, cloud sessions outside a project's threads, and sessions in `bypassPermissions` mode when `skipDangerousModePermissionPrompt` is set in user or managed settings load project servers without asking [cc-mcp], so a merged change to `.mcp.json` takes effect in every such agent session. `--strict-mcp-config` (use only the servers passed with `--mcp-config`) or `disabledMcpjsonServers` opts a session out. `enableAllProjectMcpServers` in a committed `.claude/settings.json` is ignored in an untrusted folder. `disabledMcpjsonServers` in any settings file blocks a server in every mode [cc-mcp].
- **Permission rules:** `mcp__<server>__<tool>` or `mcp__<server>__*`. Allow rules accept globs only after a literal `mcp__<server>__` prefix. Deny rules accept `mcp__*` [cc-permissions]. Managed settings can hold `allowedMcpServers` and `deniedMcpServers`; the denylist always wins [cc-managed-mcp].
- **OAuth to remote servers** works through `/mcp` or `claude mcp login <name>`, with `--client-id` and `--callback-port` for servers without dynamic client registration. Non-interactive runs (`-p`, SDK) cannot do the OAuth flow [cc-mcp].
- **Unverified:** whether stdio servers started with `npx` on Windows need a `cmd /c` wrapper in current Claude Code. The MCP page does not say. Task-12 checks it on the owner's PC.
- **`headersHelper`** ("Use dynamic headers for custom authentication"): for `http`, `sse` and `ws` servers, a command whose output supplies the request headers; Claude Code runs it again after an authentication failure [cc-mcp]. It can mint a short-lived Google access token (for example `gcloud auth print-access-token --impersonate-service-account=…`), so Google's remote servers do not strictly need a pre-registered OAuth client.

### Code host: GitHub

- **Official GitHub MCP server** `github/github-mcp-server`, latest **v2.3.0 (2026-11-24)**, releases every one to three weeks (v2.1.0 on 2026-11-03, v2.2.0 on 2026-11-16) [gh-mcp-releases]. Remote endpoint `https://api.githubcopilot.com/mcp/`, generally available since 2025-09-04 [gh-mcp-ga].
- **Auth:** OAuth or a PAT sent as `Authorization: Bearer <PAT>`. The Claude Code install guide documents only the PAT header for the remote server [gh-mcp-claude]. **Unverified:** OAuth from Claude Code to the GitHub remote server, and whether the remote server accepts fine-grained PATs (the README does not say which PAT type).
- **Toolsets:** the default is `context, repos, issues, pull_requests, users`; others include `actions`, `git`, `code_security`, `dependabot`, `projects`. On the remote server the `X-MCP-Toolsets`, `X-MCP-Tools`, `X-MCP-Readonly`, `X-MCP-Lockdown` and `X-MCP-Exclude-Tools` headers restrict it; `X-MCP-Exclude-Tools` wins over the rest. Unknown toolset names are silently ignored; an unknown tool name fails startup [gh-mcp-readme], [gh-mcp-config], [gh-mcp-remote].
- **Tools that write to branches through the API, so local git hooks never run:** `create_branch`, `create_or_update_file`, `push_files`, `delete_file`, `merge_pull_request`, `update_pull_request_branch`. Other risky writes: `create_repository`, `delete_repository`, `fork_repository` [gh-mcp-readme].
- **Lockdown mode** is "a best-effort content filter" and "not an authorization boundary" [gh-mcp-config].
- **Fine-grained PAT:** can be limited to one repository; Contents, Pull requests, Issues and Actions take read or write; Workflows is write only. Expiry 1–366 days, or none unless an owner policy blocks it. No branch-level restriction exists on a token [gh-pat].
- **GITHUB_TOKEN:** "events triggered by the `GITHUB_TOKEN` will not create a new workflow run", except `workflow_dispatch` and `repository_dispatch` [gh-token]. A merge done by a workflow with `GITHUB_TOKEN` does not start `release.yml` on push; the bot would have to dispatch it.
- **Auto-merge** is not available on private repositories on GitHub Free [gh-gated-automerge], and it is offered only when a PR "cannot be merged immediately" because of required checks or reviews, which Free private repositories also lack [gh-automerge].
- **Incident:** the "toxic agent flow" (Invariant Labs, 2025-05-26): a malicious public issue made an agent with a broad token leak private-repository data into a public PR. Invariant's mitigations: one repository per session, least-privilege tokens [invariant].
- Agents here already use the `gh` CLI, authenticated as the owner with the classic scopes `repo, workflow, read:org, gist` (ADR-0008). That token reaches every repository the owner has and can write to `main` through the API.

### Google Cloud

- **Google-managed remote MCP servers** exist for about 70 products. Without a "Preview" label: BigQuery, Compute Engine, GKE, **Cloud Run**, Cloud Storage, Cloud SQL, **Firestore**, **Cloud Logging**, **Cloud Monitoring**, **Cloud Trace**, **Error Reporting**, IAM, Resource Manager, Pub/Sub, Org Policy, Cloud Quotas. In Preview: Cloud Billing, Cloud Asset Inventory, Developer Connect, and a managed Google Cloud CLI server at `https://cloudcli.googleapis.com/mcp` [gcp-mcp-products]. **Unverified:** that the unlabelled ones are GA; the page states no stage for them.
- **Endpoints:** `https://<service>.googleapis.com/mcp`, for example `logging.googleapis.com/mcp`, `run.googleapis.com/mcp`; Cloud Storage is at `storage.googleapis.com/storage/mcp` [gcp-mcp-overview].
- **Enabling:** the current page shows `gcloud services enable <service>` with `roles/serviceusage.serviceUsageAdmin` [gcp-mcp-enable]. Google's Developer Knowledge page still shows `gcloud beta services mcp enable` [gdk-mcp]. **Unverified:** which step a project needs today; task-12 checks it.
- **Auth:** OAuth client ID and secret, ADC, service accounts, impersonation, or a bearer token in the header. Dynamic client registration is **not** supported, so Claude Code needs a pre-registered OAuth client (`--client-id`) or a bearer token [gcp-mcp-auth].
- **IAM:** callers need `roles/mcp.toolUser` plus permissions on the resources. Deny policies on the MCP tool-call permission can attach at project, folder or organization level, with conditions on `tool.isReadOnly`, `tool.name`, `resource.service` and the OAuth client. Google's recipe for "read-only tools only" denies `principalSet://goog/public:all` when the tool is not read-only. `tools/list` still shows every tool: the policy blocks use, not discovery. Resourceless servers such as Resource Manager cannot be controlled with MCP attributes [gcp-mcp-iam], [gcp-mcp-readonly]. The docs spell the permission both `mcp.tools.call` and `mcp.googleapis.com/tools.call`; check before relying on a policy.
- Google's advice: no Owner, Editor or Viewer in production; predefined or custom roles; optional Model Armor screening of tool calls [gcp-mcp-auth], [gcp-mcp-access], [gcp-model-armor].
- **Pricing of the MCP layer:** no official page found. **Unverified;** a third-party blog says no extra charge. The underlying API calls (log reads, metric reads) are billed as usual; at our volume they sit inside free quotas (task-10 confirms).
- **`googleapis/gcloud-mcp`** (local, npm): one tool, `run_gcloud_command`, acting as the active gcloud account; allow or deny lists in a JSON config; a fixed denylist for interactive commands. The same repository ships `observability-mcp` with read-only Logging, Monitoring, Trace and Error Reporting tools. Status: **preview**, "not an officially supported Google product". Latest npm: gcloud-mcp 0.5.3 (2026-01-05), observability-mcp 0.2.3 (2026-02-11); last commits on 2026-07-15 were dependency bumps. Quiet [gcloud-mcp], [gcloud-mcp-deny].
- **`GoogleCloudPlatform/cloud-run-mcp`:** `@google-cloud/cloud-run-mcp` 1.13.0 (2026-11-24), commits in the last week. Tools: `deploy-file-contents`, `list-services`, `get-service`, `get-service-log`, and in local mode `deploy-local-folder`, `list-projects`, `create-project`. ADC auth [cloud-run-mcp]. Its main purpose is deploying, which our pipeline forbids outside CI.
- **Firebase MCP** (`npx firebase-tools mcp`): Firebase CLI credentials; `--only` limits feature groups; no read-only flag; deploys through `firebase_deploy` [firebase-mcp]. Stage not stated.

### IaC

- **HashiCorp Terraform MCP** `hashicorp/terraform-mcp-server`: official; latest release **v1.4.1 (2026-10-23)** (the README already shows a 1.5.0 Docker tag that has no release yet). Runs from Docker or a signed Go binary. The default `registry` toolset (provider and module docs, nine read-only tools) needs no token; the `terraform` and `registry-private` toolsets need an HCP Terraform token. Destructive tools sit behind `ENABLE_TF_OPERATIONS=false` [tf-mcp], [tf-mcp-releases], [tf-mcp-registry].
- **OpenTofu MCP** `opentofu/opentofu-mcp-server`: official; v1.0.0 (2025-06-06), npm 0.1.5 (2025-05-22): no release in 18 months. A hosted endpoint `https://mcp.opentofu.org/mcp` needs no auth; five read-only registry tools (provider, module, resource and data-source docs) [tofu-mcp], [tofu-mcp-npm].
- Both serve docs for the same `hashicorp/google` provider. Neither needs cloud credentials in docs-only mode.

### Browser testing

- **Playwright MCP** `microsoft/playwright-mcp`: official; `@playwright/mcp` **0.0.86 (2026-11-18)**, still pre-1.0. Chrome, Firefox, WebKit, Edge. `--isolated` keeps the profile in memory; `--headless`; `--allowed-origins` / `--blocked-origins`, which the README says are **not** a security boundary and do not affect redirects; `--caps` adds vision, pdf, devtools [playwright-mcp], [playwright-mcp-npm].
- **Chrome DevTools MCP** `ChromeDevTools/chrome-devtools-mcp`: official (Google's Chrome DevTools team); **1.15.0 (2026-12-02)**. Performance traces, network requests, console, Lighthouse, heap snapshots. `--isolated`, `--headless`, `--allowedUrlPattern` / `--blockedUrlPattern` (apply to redirects and subresources too). **Usage statistics are on by default** (`--no-usage-statistics`), and performance tools send trace URLs to Google's CrUX API unless `--no-performance-crux` is passed [cdt-mcp], [cdt-mcp-config], [cdt-mcp-npm].
- The test framework is Playwright (ADR-0006), so Playwright MCP drives the same engines as the e2e suite.

### Docs lookup

- **Context7** (Upstash): `@upstash/context7-mcp` 4.9.5 (2026-12-05); remote `https://mcp.context7.com/mcp`; API key optional. Free: 1,000 calls a month, then 20 bonus calls a day, public libraries only; Pro $10 per seat a month. The query and library name go to Upstash, not code. The indexed docs are community-contributed, without accuracy or safety guarantees [context7], [context7-plans].
- **DeepWiki MCP** (Cognition): `https://mcp.deepwiki.com/mcp`, no auth, free, public GitHub repositories only [deepwiki].
- **Google Developer Knowledge MCP**: `https://developerknowledge.googleapis.com/mcp`, public preview since 2026-02-04, API key or OAuth; covers Google's developer docs (Firebase, Google Cloud). **Unverified:** pricing and the full tool list [gdk-mcp], [gdk-blog].
- **Microsoft Learn MCP**: free, no auth, Microsoft docs only [mslearn-mcp]. Not relevant to this stack.

### Backlog

- **Backlog.md** v1.57.4 (2026-11-22) ships an MCP server (`backlog mcp start`, stdio), but its README now makes the CLI the default agent setup and keeps MCP as "supported" [backlog-md]. [ADR-0009](../adr/0009-backlog-tooling.md) (Proposed) keeps plain Markdown tasks and enables no task-tracker MCP server by default; the Backlog.md server is evaluated only if its migration task runs. So no backlog server is configured.

### MCP security guidance

- The MCP specification's security practices: servers must not accept tokens not issued for them (no token passthrough); clients must show the full command of a local server and get consent; servers should prefer stdio and be sandboxed [mcp-security].
- CVE-2025-6514: OS command injection in `mcp-remote` (CVSS 9.6, worst on Windows), fixed in 0.1.16 [cve-2025-6514]. Lesson: pin versions of local MCP packages instead of `@latest`.
- **Prompt injection is the main risk** for this project: agents will read web pages (browser servers), community docs (Context7), GitHub content, and logs that contain player-controlled strings such as nicknames. The defence is not the MCP server but what the agent's identity can do: least privilege, read-only cloud access, and no write path to `main` or production.

## Options

### 1. Code host access

| Option | What it is | Fit |
|---|---|---|
| A. `gh` only, owner's classic token (status quo) | `repo, workflow, read:org, gist` | Works today. Every repository of the owner, full Actions and workflow access, API writes to `main`. Too broad for unattended agents. |
| B. GitHub MCP remote + `gh`, both on a **fine-grained PAT for this one repository** | Contents, Pull requests, Issues read/write; Actions, Metadata read; Workflows by owner's choice. MCP restricted by headers, branch-writing tools excluded. | Limits the blast radius to one repository. Still able to push to `main` through git or the API (no branch-level limit), so the hooks and the release gate stay the guard. $0. |
| C. A machine user (second free GitHub account, collaborator) | Its own PAT; commits and merges show as the bot | Release gate and audit can tell agent from owner. On a personal repository a collaborator gets full write access, with no finer role. One more account to secure. $0. |
| D. A GitHub App installed on the repository | Fine-grained permissions, one-hour installation tokens | Strongest token hygiene, but the App's private key becomes a secret on the PC, and an App needs a small token-minting step. More setup than a solo project needs now. $0. |

### 2. Google Cloud access for agents

| Option | Fit |
|---|---|
| A. `gcloud` CLI only, through the shell | Simplest; IAM is the only control; no MCP. Agents know `gcloud` well. |
| B. Local `gcloud-mcp` and `observability-mcp` (npm) | Allowlist config, impersonation through gcloud. Preview, not officially supported, no release since early 2026. |
| C. **Google-managed remote MCP servers** (Logging, Monitoring, Trace, Error Reporting, Cloud Run, Compute Engine) **plus `gcloud`** | Maintained by Google, controlled by IAM, and a deny policy can force read-only tool use per project. Needs a pre-registered OAuth client, or a bearer token minted by a `headersHelper`, because there is no dynamic client registration. |
| D. `cloud-run-mcp` (open source) | Active, but built around deploying; deploy tools would bypass the pipeline. Read tools duplicate option C. |
| E. Firebase MCP | Deploys through `firebase_deploy`, no read-only flag. Nothing needed from it that CI does not do. |

### 3. IaC docs

| Option | Fit |
|---|---|
| A. No server; agents read the registry website | Works, costs tokens on HTML. |
| B. **OpenTofu MCP hosted endpoint** | Zero install, no auth, read-only, matches OpenTofu (ADR-0007). Unmaintained for 18 months; the hosted endpoint could disappear. |
| C. Terraform MCP, `registry` toolset | Maintained, read-only without a token. Needs Docker or a downloaded binary on the PC and in sandboxes. |

### 4. Browser testing

| Option | Fit |
|---|---|
| A. Playwright scripts only (`pnpm test:e2e`), no MCP | Deterministic; fine for CI. Agents cannot explore a preview interactively. |
| B. **Playwright MCP** | Same engines as e2e, three browsers, accessibility tree snapshots. Pre-1.0. |
| C. **Chrome DevTools MCP** | Performance traces, network, console, Lighthouse. Chrome only; telemetry on by default. |

B and C complement each other: B for flows ("join a room in two browsers"), C for debugging ("why is the first frame slow").

### 5. Docs lookup

| Option | Fit |
|---|---|
| A. Web search and fetch only | Built into the agent; noisy. |
| B. **Context7** | Version-specific library docs; free tier fits; community-sourced content. |
| C. DeepWiki | Free, no key, per-repository Q&A; weaker on exact API versions. |
| D. Google Developer Knowledge | Official Google docs; preview; needs an API key (owner provisioning). |

## Identities and permissions per environment

Environments and projects come from ADR-0007: `…-nonprod` holds staging and `pr-<n>` previews, `…-prod` holds production, the workload identity pool, the release image repository and the IaC state.

### Identities

| Identity | Kind | Used by | How it authenticates |
|---|---|---|---|
| **owner** | human Google and GitHub accounts | the owner, for bootstrap and emergencies | interactive login; not left logged in for agents (see below) |
| **agent (GitHub)** | fine-grained PAT, one repository (option 1B) | local agents: `git push` of topic branches, `gh`, GitHub MCP | environment variable `GITHUB_MCP_PAT` (name decided by agent), also given to `gh` |
| **agent (Google)** | read-only service accounts `agent-reader@…-nonprod` and `agent-reader@…-prod` | local agents: `gcloud`, remote MCP servers | impersonation from a dedicated agent Google account that has only `roles/iam.serviceAccountTokenCreator` on those two accounts; no keys |
| **`deploy-preview`** | service account, WIF | `ci.yml` on pull requests | GitHub OIDC (ADR-0007) |
| **`deploy-release`** | service account, WIF | `release.yml` on `main` | GitHub OIDC, only `release.yml@refs/heads/main` (ADR-0007) |
| **merge bot** (later stage, option M3 below) | `GITHUB_TOKEN` of an `automerge.yml` workflow | merges green PRs | workflow permissions `contents: write`, `pull-requests: write`, `actions: write` |

**Why a dedicated agent Google account.** Agents run as the owner's OS user. Any credential the owner keeps on the PC (a `gcloud auth login` refresh token, ADC) is reachable by an agent, whatever the configuration says. If the owner's own account stays logged in, the read-only service accounts are only a convention. With a separate Google account (free) whose only permission is to impersonate the two read-only accounts, the strongest credential on the PC is read-only. The owner logs in with their own account only for bootstrap and revokes it afterwards (`gcloud auth revoke`).

### What agents can do, per environment

| Environment | Read | Write | How changes reach it |
|---|---|---|---|
| **local** | everything in the repository; emulators | everything local; commits on topic branches (hooks block `main`) | the agent itself |
| **preview** (`pr-<n>`, nonprod) | Cloud Run services and revisions, the realtime VM's status, logs, metrics, traces, errors, the nonprod release manifests, nonprod Firestore (test data only) | **nothing directly** | push to the PR branch → `ci.yml` → `deploy-preview` |
| **staging** (nonprod) | same as preview | nothing directly | merge to `main` → `release.yml` → `deploy-release` |
| **production** (prod) | logs, metrics, traces, errors, Cloud Run and VM status, the production manifest | **nothing** | `release.yml` only; rollback through the same pipeline (runbook) |
| **IaC state** | none (state can hold secrets); agents see `tofu plan` output in the PR | none | `tofu plan` as `deploy-preview`, `tofu apply` as `deploy-release` |

Roles for `agent-reader@…-nonprod` (proposal; task-12 writes them in `infra/bootstrap`): `roles/mcp.toolUser`, `roles/logging.viewer`, `roles/monitoring.viewer`, `roles/cloudtrace.user`, `roles/errorreporting.viewer`, `roles/run.viewer`, `roles/compute.viewer`, `roles/datastore.viewer`, `roles/storage.objectViewer` on the releases bucket.

Roles for `agent-reader@…-prod`: the same **without** `roles/datastore.viewer` (production rooms hold nicknames: personal data) and with `roles/storage.objectViewer` on `manifests/production.json` only. `roles/logging.viewer` does not include data-access audit logs (`privateLogViewer`), which is intended.

Both projects get Google's deny policy for non-read-only MCP tools [gcp-mcp-readonly], as a second line behind the read-only roles. It does not affect CI, which does not use MCP.

Not granted to agents anywhere: `roles/viewer` (too broad, Google advises against it), Secret Manager access, IAM changes, the state bucket, Artifact Registry writes, starting or stopping the VM, and any `iam.serviceAccountTokenCreator` on `deploy-*`.

### Cloud agent sandboxes

Cloud sandboxes (Claude Code on the web, GitHub-hosted agents) get only the GitHub identity, if any, and no Google credentials. They verify changes through the PR's preview and CI results. Giving them read-only Google access would need workload identity federation from the sandbox provider; **unverified** whether one supports it. Left open.

## The automated path from task to production

Steps, with the gate at each one. "Automatic" means a check the pipeline runs and that blocks on failure.

| # | Step | Who acts | Gate | Kind |
|---|---|---|---|---|
| 1 | Agent picks a task, sets `In Progress`, creates a topic branch | agent | — | — |
| 2 | Agent implements, runs unit, property and local e2e tests | agent | git hooks: no commits or pushes on `main` | automatic, client-side |
| 3 | `git push` of the topic branch, `gh pr create` | agent (agent PAT) | hooks again on push | automatic, client-side |
| 4 | `ci.yml`: affected → checks (lint, typecheck, unit, property, `formatjs verify`) → mutation (if core changed) → e2e in three browsers with axe → preview deploy | CI as `deploy-preview` | each job must pass; preview deploy only for `pull_request` events (CEL `deploy_role`) | automatic |
| 5 | Agent verifies on the preview: Playwright MCP plays the flow on the preview channel and tag URL, nonprod logs and errors read through remote MCP; evidence posted on the PR | agent (agent PAT, `agent-reader@nonprod`) | the agent's own acceptance check; not trusted as a gate | evidence |
| 6 | Review | an AI review job (task-6 decides) and/or the owner | stage 1: the owner; later: see "Merge" | owner or automatic |
| 7 | **Merge** to `main` | stage 1: the owner; stage 2: merge bot | see below | — |
| 8 | `release.yml` starts | CI as `deploy-release` | release gate: the commit on `main` is the merge commit of a PR whose CI run passed; otherwise fail loudly and open an issue (ADR-0008) | automatic |
| 9 | Build each affected image once; deploy staging dark; smoke (bots play, reconnect, switch locale); canary | CI as `deploy-release` | smoke and canary SLIs (runbook) | automatic |
| 10 | Promote the same digests to production: deploy dark → write the manifest → move traffic; drain old builds | CI as `deploy-release` | canary SLIs; automatic rollback on any SLI breach (runbook stages 2–5) | automatic |
| 11 | Agent watches production health through read-only MCP and closes the task, or opens a bug task with the evidence | agent (`agent-reader@prod`) | — | — |

With step 7 automated, the path has no manual step. The only gate GitHub Free cannot provide is a **merge gate**: no required checks, no auto-merge.

### Merge options

| Option | How | Manual steps | Risk | Cost |
|---|---|---|---|---|
| M1. The owner merges | the owner reads the PR and clicks merge | one per PR | none new | $0 |
| M2. The agent merges itself | `gh pr merge` after `gh pr checks` is green | none | honour system: nothing stops a red merge except the release gate, which then blocks the deploy | $0 |
| M3. **Merge-bot workflow** | `automerge.yml` runs on `workflow_run` of `ci.yml` (success) for PRs that carry an `automerge` label and pass a fixed checklist (all jobs green, not a draft, no changes under `.github/workflows/` or `infra/bootstrap/`, the AI review job approved). It merges with `GITHUB_TOKEN` and dispatches `release.yml` with `workflow_dispatch`, because a `GITHUB_TOKEN` merge does not start push-triggered workflows [gh-token]. | none | the checklist is code in the repository, so it is reviewed like code; a PR that edits workflows always waits for the owner | $0 |
| M4. GitHub Pro | rulesets, required checks, native auto-merge | none | the platform enforces it | about $4/month (ADR-0008) |

`release.yml` must accept `workflow_dispatch` on `main` for M3. The `deploy_role = release` mapping keys on `job_workflow_ref == …/release.yml@refs/heads/main`, which a dispatch on `main` also produces, so the federation setup does not change. **Unverified** until task-12 runs it.

Recommendation: **M1 now, M3 after task-12** has proven the release gate, smoke, canary and automatic rollback in the deploy-during-game test and the rollback drill. M4 only if the owner wants platform-enforced protection for other reasons (a collaborator joins: ADR-0008 already names that trigger).

## Comparison table

| Area | Server | Publisher | Maintenance (2026-12-06) | Auth | Permissions it needs | Cost | Verdict |
|---|---|---|---|---|---|---|---|
| Code host | GitHub MCP (remote) | GitHub, official | v2.3.0, 2026-11-24; frequent | PAT header (OAuth unverified for Claude Code) | fine-grained PAT, one repo: Contents, PRs, Issues RW; Actions read | $0 | **Use**, restricted toolsets, branch-writing tools excluded |
| Google Cloud | Remote MCP: Logging, Monitoring, Trace, Error Reporting, Cloud Run, Compute Engine | Google, official, managed | managed service; stage not stated for most | OAuth client or bearer token (no DCR) | `roles/mcp.toolUser` + the viewer roles above; deny non-read-only tools | unverified, likely $0 | **Use** after Phase B provisions the agent identity |
| Google Cloud | `gcloud-mcp`, `observability-mcp` (local) | Google org, "not officially supported", preview | last npm release 2026-02-11 | active gcloud account | whatever that account has | $0 | Skip; remote servers cover it |
| Google Cloud | `cloud-run-mcp` | Google Cloud org | 1.13.0, 2026-11-24; active | ADC | deploy rights to be useful | $0 | Skip; deploys belong to CI |
| Google Cloud | Firebase MCP | Firebase, official | stage not stated | Firebase CLI login | deploy rights | $0 | Skip |
| Google Cloud | managed Cloud CLI server | Google | Preview | as above | as above | unverified | Revisit when GA |
| IaC | OpenTofu MCP (hosted) | OpenTofu, official | v1.0.0, 2025-06-06; dormant | none | none | $0 | **Use** for provider docs; fall back to Terraform MCP |
| IaC | Terraform MCP, `registry` toolset | HashiCorp, official | v1.4.1, 2026-10-23 | none for registry tools | none | $0 | Fallback |
| Browser | Playwright MCP | Microsoft, official | 0.0.86, 2026-11-18; pre-1.0 | none | network access to previews | $0 | **Use**, `--isolated --headless` |
| Browser | Chrome DevTools MCP | Google Chrome DevTools, official | 1.15.0, 2026-12-02 | none | as above | $0 | **Use**, `--isolated --headless --no-usage-statistics --no-performance-crux` |
| Docs | Context7 | Upstash, official | 4.9.5, 2026-12-05 | none (key optional) | none | $0 (free tier) | **Use**, no key |
| Docs | DeepWiki | Cognition | managed | none | none | $0 | Alternative |
| Docs | Google Developer Knowledge | Google, preview | managed | API key or OAuth | none | unverified | Later, with the Google identity |
| Backlog | Backlog.md MCP | community (MrLesk) | v1.57.4, 2026-11-22 | none | repository files | $0 | Only if the Backlog.md migration task runs (ADR-0009) |

## Recommendation

1. **`.mcp.json` now** with the servers that need no cloud provisioning: `github` (remote, PAT from `${GITHUB_MCP_PAT}`, toolsets `context,repos,issues,pull_requests,actions`, branch-writing and repository-level tools excluded), `playwright`, `chrome-devtools`, `context7`, `opentofu`. Local packages are pinned to exact versions.
2. **Agent GitHub identity: a fine-grained PAT for this repository only** (option 1B), used by both `gh` and the GitHub MCP server, replacing the owner's classic token for agent work. Workflows permission off by default: agents propose workflow changes, and the owner pushes or temporarily grants it (owner's call).
3. **Agent Google identity: read-only service accounts per project, reached by impersonation from a dedicated agent Google account**; no keys; no write in any environment. Production read limited to observability and status. Deny policy for non-read-only MCP tools in both projects.
4. **Google Cloud MCP: the Google-managed remote servers** for Logging, Monitoring, Trace, Error Reporting, Cloud Run and Compute Engine, added to `.mcp.json` in task-12 once the identity and an OAuth client (or a `headersHelper` minting an impersonated access token) exist. Not the local `gcloud-mcp`, not `cloud-run-mcp`, not Firebase MCP.
5. **Merge: M1 (owner) now, M3 (merge-bot workflow) after task-12** proves the release gate and automatic rollback.
6. **Claude Code settings** (task-11): deny `mcp__github__merge_pull_request` and the other branch-writing tools as a second guard, and add `disabledMcpjsonServers` guidance for collaborators who do not want a server.

Monthly cost: **$0**. Context7 stays on the free tier; remote Google MCP pricing is unverified but the underlying reads fit free quotas (task-10 watches them).

## Open questions for the owner

1. **Agent GitHub identity:** fine-grained PAT for this repo (recommended), machine user, GitHub App, or keep the classic token?
2. **Workflows permission for the agent PAT:** off (recommended; workflow changes need the owner) or on (agents can edit CI, which the release gate and federation bindings still constrain)?
3. **Merge gate:** M1 now and M3 after task-12 (recommended), M2, or GitHub Pro (M4, about $4/month)?
4. **Agent Google principal:** a dedicated free Google account that can only impersonate the read-only service accounts (recommended), or the owner's own account impersonating them (simpler, but the owner's full credentials stay reachable by agents)?
5. **Production read scope:** observability and status only (recommended), or also Firestore read for debugging rooms (personal data)?
6. **Docs lookup:** Context7 free tier (queries go to Upstash), or DeepWiki / Google Developer Knowledge only?
7. **Cloud sandboxes:** GitHub-only access (recommended for now), or invest in federation for read-only Google access later?

## Sources

All accessed 2026-12-06.

- [cc-mcp]: Claude Code, MCP: https://code.claude.com/docs/en/mcp
- [cc-permissions]: Claude Code, permissions: https://code.claude.com/docs/en/permissions
- [cc-managed-mcp]: Claude Code, managed MCP: https://code.claude.com/docs/en/managed-mcp
- [gh-mcp-releases]: github-mcp-server releases: https://github.com/github/github-mcp-server/releases (and https://api.github.com/repos/github/github-mcp-server/releases?per_page=3)
- [gh-mcp-ga]: Remote GitHub MCP server GA (2025-09-04): https://github.blog/changelog/2025-09-04-remote-github-mcp-server-is-now-generally-available/
- [gh-mcp-readme]: github-mcp-server README: https://github.com/github/github-mcp-server
- [gh-mcp-config]: server configuration: https://github.com/github/github-mcp-server/blob/main/docs/server-configuration.md
- [gh-mcp-remote]: remote server: https://github.com/github/github-mcp-server/blob/main/docs/remote-server.md
- [gh-mcp-claude]: install guide for Claude: https://github.com/github/github-mcp-server/blob/main/docs/installation-guides/install-claude.md
- [gh-pat]: managing personal access tokens: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- [gh-token]: GITHUB_TOKEN: https://docs.github.com/en/actions/concepts/security/github_token
- [gh-gated-rules]: rulesets availability: https://raw.githubusercontent.com/github/docs/main/data/reusables/gated-features/repo-rules.md
- [gh-gated-protected]: protected branches availability: https://raw.githubusercontent.com/github/docs/main/data/reusables/gated-features/protected-branches.md
- [gh-gated-automerge]: auto-merge availability: https://raw.githubusercontent.com/github/docs/main/data/reusables/gated-features/auto-merge.md
- [gh-automerge]: automatically merging a PR: https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request
- [invariant]: Invariant Labs, GitHub MCP toxic agent flow: https://invariantlabs.ai/blog/mcp-github-vulnerability
- [gcp-mcp-products]: Google Cloud MCP supported products: https://docs.cloud.google.com/mcp/supported-products
- [gcp-mcp-overview]: Google Cloud MCP overview: https://docs.cloud.google.com/mcp/overview
- [gcp-mcp-enable]: enable and disable MCP servers: https://docs.cloud.google.com/mcp/enable-disable-mcp-servers
- [gcp-mcp-auth]: authenticate to MCP servers: https://docs.cloud.google.com/mcp/authenticate-mcp
- [gcp-mcp-access]: access control: https://docs.cloud.google.com/mcp/access-control
- [gcp-mcp-iam]: control MCP use with IAM: https://docs.cloud.google.com/mcp/control-mcp-use-iam
- [gcp-mcp-readonly]: prevent read-write tool use: https://docs.cloud.google.com/mcp/prevent-read-write-tool-use
- [gcp-model-armor]: Model Armor for MCP: https://docs.cloud.google.com/mcp/model-armor-supported-products
- [gcloud-mcp]: googleapis/gcloud-mcp: https://github.com/googleapis/gcloud-mcp and https://github.com/googleapis/gcloud-mcp/blob/main/packages/gcloud-mcp/README.md
- [gcloud-mcp-deny]: gcloud-mcp allow and deny lists: https://github.com/googleapis/gcloud-mcp/blob/main/doc/denylist.md
- [cloud-run-mcp]: GoogleCloudPlatform/cloud-run-mcp: https://github.com/GoogleCloudPlatform/cloud-run-mcp
- [firebase-mcp]: Firebase MCP server: https://firebase.google.com/docs/ai-assistance/mcp-server
- [tf-mcp]: hashicorp/terraform-mcp-server: https://github.com/hashicorp/terraform-mcp-server
- [tf-mcp-releases]: releases: https://releases.hashicorp.com/terraform-mcp-server/ and https://api.github.com/repos/hashicorp/terraform-mcp-server/releases
- [tf-mcp-registry]: registry toolset source: https://github.com/hashicorp/terraform-mcp-server/blob/main/pkg/toolsets/registry.go
- [tofu-mcp]: opentofu/opentofu-mcp-server: https://github.com/opentofu/opentofu-mcp-server
- [tofu-mcp-npm]: npm package: https://registry.npmjs.org/@opentofu/opentofu-mcp-server
- [playwright-mcp]: microsoft/playwright-mcp: https://github.com/microsoft/playwright-mcp
- [playwright-mcp-npm]: https://registry.npmjs.org/@playwright/mcp
- [cdt-mcp]: ChromeDevTools/chrome-devtools-mcp: https://github.com/ChromeDevTools/chrome-devtools-mcp and https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md
- [cdt-mcp-config]: configuration: https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/configuration.md
- [cdt-mcp-npm]: https://registry.npmjs.org/chrome-devtools-mcp
- [context7]: upstash/context7: https://github.com/upstash/context7 (npm: https://registry.npmjs.org/@upstash/context7-mcp)
- [context7-plans]: Context7 plans: https://context7.com/plans
- [deepwiki]: DeepWiki MCP: https://docs.devin.ai/work-with-devin/deepwiki-mcp
- [gdk-mcp]: Google Developer Knowledge MCP: https://developers.google.com/knowledge/mcp
- [gdk-blog]: announcement (2026-02-04): https://developers.googleblog.com/en/introducing-the-developer-knowledge-api-and-mcp-server
- [mslearn-mcp]: Microsoft Learn MCP: https://github.com/MicrosoftDocs/mcp
- [backlog-md]: MrLesk/Backlog.md: https://github.com/MrLesk/Backlog.md
- [mcp-security]: MCP security best practices: https://modelcontextprotocol.io/specification/draft/basic/security_best_practices
- [cve-2025-6514]: CVE-2025-6514: https://nvd.nist.gov/vuln/detail/CVE-2025-6514 and https://jfrog.com/blog/2025-6514-critical-mcp-remote-rce-vulnerability/
