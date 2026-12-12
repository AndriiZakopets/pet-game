# Infrastructure bootstrap (owner, once)

The owner applies `infra/bootstrap/` once, by hand, with their own Google login (ADR-0007 → IaC). It creates what CI cannot create for itself: the two projects, the billing link, the budgets and the budget alert topic, the CPU quota caps, the IaC state bucket, workload identity federation for GitHub Actions, the deploy identities, the guard function with its identity and the read-only `agent-reader` accounts. Everything else (`infra/envs/nonprod`, `infra/envs/prod`) is applied only by CI, as `deploy-release`, once the pipelines exist ([#141](https://github.com/AndriiZakopets/pet-game/issues/141)). Agents never apply anything.

Layout, checks and conventions: [`infra/README.md`](../../infra/README.md).

## Before you start

- **Tools:** the Google Cloud CLI (`gcloud`), OpenTofu 1.13.11 (`tofu`, README.md → Setup), `gh` on your login.
- **A billing account** you own, with a payment method.
- **A state passphrase:** at least 16 random characters, kept in your password manager. It encrypts every state and plan file (ADR-0007). Losing it means the state can no longer be read; the resources stay, and `tofu import` can rebuild a state.
- **Shell:** the commands below are for Git Bash or another POSIX shell, run from the repository root on an up-to-date `main`.

## Steps

### 1. Project IDs

Project IDs are global and permanent: `snailz3-game-prod` and `snailz3-game-nonprod` (owner, 2026-12-10; in `infra/bootstrap/terraform.tfvars` and `infra/envs/*/terraform.tfvars`). If step 6 says an ID is taken, pick another and change it in those three files through a pull request first.

### 2. Log in

```sh
gcloud auth login
gcloud auth application-default login   # OpenTofu uses these Application Default Credentials
```

### 3. Find the billing account ID

```sh
gcloud billing accounts list
```

The billing account is in USD (owner, 2026-12-10), the currency of the budget amounts.

### 4. Set the inputs for this shell

```sh
export TF_VAR_billing_account=XXXXXX-XXXXXX-XXXXXX
read -rs TF_VAR_state_passphrase && export TF_VAR_state_passphrase   # paste the passphrase, then Enter
export TF_VAR_alert_email=you@example.com   # where "prod site or /health is down" alerts go
export TF_VAR_prod_uptime_checks=true       # only once prod has had its first release
```

None of these values is committed or written to a file. Prod's uptime checks and their alerts exist only with `TF_VAR_prod_uptime_checks=true` (default off): before prod's first release the site and the standard pool are not there, and the alerts would only report that. Leave it unset until then; afterwards set it on every apply, or the next apply removes the checks. Without `TF_VAR_alert_email` the uptime alerts still exist but email nobody; set it on every apply too, or the next apply removes the email channel.

### 5. Start on a local backend

The state bucket does not exist yet, so the first apply keeps its (encrypted) state on your disk.

```sh
cd infra/bootstrap
printf 'terraform {\n  backend "local" {}\n}\n' > backend_override.tf   # git-ignored
tofu init
```

### 6. Plan and apply

```sh
tofu plan -out=bootstrap.tfplan
tofu apply bootstrap.tfplan
```

Read the plan before applying: about 130 resources, all `create`, nothing `destroy`. What it creates and what it costs is under [What the bootstrap creates](#what-the-bootstrap-creates).

If the apply stops part-way, fix the cause and run step 6 again; finished resources are kept. Known causes:

- **A project ID is taken:** go back to step 1.
- **An API was enabled moments ago** (budgets and quotas answer "API not enabled" or "permission denied" for a few minutes): wait 5 minutes and run step 6 again.
- **A CPU quota ID is unknown:** list the real IDs and pass them for this run, then tell the agent so the default in `infra/bootstrap/guards.tf` is fixed:

  ```sh
  gcloud beta quotas info list --service=compute.googleapis.com --project=snailz3-game-prod \
    --filter='quotaId~CPUS-per-project-region' --format='value(quotaId)'
  export TF_VAR_cpu_quota_ids='["CPUS-per-project-region","<T2D quota ID from the list>"]'
  ```

- **`iam.denypolicies.create` denied** (`google_iam_deny_policy`): you set `TF_VAR_mcp_deny_policy=true`. Leave it unset (the default is off): creating a deny policy needs Deny Admin, which can be granted only on an organization, and Project Owner does not include it ([roles overview](https://docs.cloud.google.com/iam/docs/roles-overview), [Deny Admin](https://docs.cloud.google.com/iam/docs/roles-permissions/iam)). These projects have no organization; `agent-reader`'s read-only roles keep agents read-only instead.

### 7. Move the state into the bucket

```sh
rm backend_override.tf
tofu init -migrate-state    # answer "yes"
rm -f terraform.tfstate terraform.tfstate.backup bootstrap.tfplan
tofu plan                   # expect: No changes
```

### 8. Give CI its identities

These are repository variables (not secrets: names, no keys) and one secret, the state passphrase, used by the pipelines in #141.

```sh
gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --body "$(tofu output -raw workload_identity_provider)"
gh variable set GCP_DEPLOY_RELEASE_SA --body "$(tofu output -json deploy_service_accounts | jq -r .release)"
gh variable set GCP_DEPLOY_PREVIEW_SA --body "$(tofu output -json deploy_service_accounts | jq -r .preview)"
gh variable set GCP_PROD_PROJECT_ID --body snailz3-game-prod
gh variable set GCP_NONPROD_PROJECT_ID --body snailz3-game-nonprod
gh secret set TOFU_STATE_PASSPHRASE    # paste the passphrase when asked
```

Without `jq`, read the values from `tofu output` and paste them.

### 9. Remote MCP endpoints (read-only agents, ADR-0012)

The bootstrap enables the service APIs of the six Google-managed MCP servers (`tofu output mcp_services`). Google's documentation says the endpoint is available once the API is enabled; some pages also show a separate switch. Run it for each service in both projects; if `gcloud` does not know the command, the API is enough:

```sh
for p in snailz3-game-prod snailz3-game-nonprod; do
  for s in $(tofu output -json mcp_services | jq -r '.[]'); do
    gcloud beta services mcp enable "$s" --project="$p"
  done
done
```

### 10. The agent Google account (ADR-0012)

1. Create a dedicated Google account for agents (it gets no role except impersonating `agent-reader`).
2. Grant it impersonation by applying the bootstrap again with its address:

   ```sh
   export TF_VAR_agent_google_account=agent-account@example.com
   tofu plan -out=bootstrap.tfplan   # expect: 2 to add, nothing else
   tofu apply bootstrap.tfplan && rm bootstrap.tfplan
   ```

3. Tell the agent the address, so it is committed as the default in `infra/bootstrap/variables.tf` and later applies keep it.

Done on 2026-12-10: the address is the default of `agent_google_account` in `infra/bootstrap/variables.tf`, so a fresh step 6 already creates the grant and step 10.2 then plans no change. To change or remove the account, change that default in a pull request (an empty string removes the grant).

### 11. Log out of the agent machine

If you ran this on the machine agents use, remove your own Google login from it (ADR-0012: the owner's account is not left logged in there):

```sh
gcloud auth application-default revoke
gcloud auth revoke
```

### 12. After the first CI apply of the environments (with #141)

CI applies `infra/envs/prod` first and then `infra/envs/nonprod` (nonprod's Cloud Run pulls release images from prod's repository). Then, at Cloudflare (DNS for `snailz3.com`), with the records set to **DNS only** (grey cloud, not proxied):

1. **Delegate the environment zones:** NS records for `prod.game.snailz3.com` and `nonprod.game.snailz3.com`, one per name server that each zone lists:

   ```sh
   gcloud dns managed-zones describe prod-game --project=snailz3-game-prod --format='value(nameServers)'
   gcloud dns managed-zones describe nonprod-game --project=snailz3-game-nonprod --format='value(nameServers)'
   ```

2. **Web hostnames:** the records Firebase asks for to serve `game.snailz3.com` (prod) and `staging.game.snailz3.com` (nonprod), shown in the Firebase console → Hosting → the custom domain, or in the environment's `tofu output` (`web.required_dns_updates`).
3. **CAA for `game.snailz3.com`** (ADR-0013 → Hardening): `0 issue "letsencrypt.org"` and `0 issue "pki.goog"`.

### 13. The guard function: simulate test, then arm the kill switch

The bootstrap deploys the guard function `budget-guard` (ADR-0013 → Cost guards, items 3–5; source `apps/budget-guard`) with the kill switch armed since 2026-12-12 (`kill_switch_armed = true` in `infra/bootstrap/terraform.tfvars`, after the simulate test below passed; [#143](https://github.com/AndriiZakopets/pet-game/issues/143)); every apply from `main` arms it, and `export TF_VAR_kill_switch_armed=false` simulates again for one apply). It reads every budget update on `budget-alerts`: `prod` or `nonprod` at 100 % actual sets `ops/brake` in that project's Firestore, `prod-cloud-run` or `nonprod-cloud-run` at 100 % sets `ops/cloud-run-cap`, and `infra-total` at 100 % actual detaches billing from nonprod, then prod. Each action logs an `ERROR`, which Error Reporting emails you about the first time (a new error group, or one marked resolved that comes back).

The Functions Framework in `apps/budget-guard/deploy` is updated by hand: Dependabot cannot update an npm project inside the pnpm workspace ([#143](https://github.com/AndriiZakopets/pet-game/issues/143)).

Before arming it, test it with two synthetic messages (they need your login; the agent cannot publish). They go through the Pub/Sub REST API, which works the same in Git Bash on Windows and in a Linux or macOS shell (on macOS, `base64` without `-w0`):

```sh
P=snailz3-game-prod N=snailz3-game-nonprod
publish() { # $1: a budget notification (JSON), sent the way Cloud Billing sends one
  DATA=$(printf '%s' "$1" | base64 -w0)
  curl -fsS -X POST -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "Content-Type: application/json" \
    "https://pubsub.googleapis.com/v1/projects/$P/topics/budget-alerts:publish" \
    -d "{\"messages\":[{\"data\":\"$DATA\",\"attributes\":{\"schemaVersion\":\"1.0\",\"budgetId\":\"test\"}}]}"
}
# 1. Kill switch, simulated: nothing is detached.
publish '{"budgetDisplayName":"infra-total","costAmount":10,"budgetAmount":10,"currencyCode":"USD","costIntervalStart":"2026-12-01T08:00:00Z"}'
# 2. The brake in nonprod: sets the real ops/brake in nonprod's Firestore.
publish '{"budgetDisplayName":"nonprod","costAmount":1.5,"budgetAmount":1.5,"currencyCode":"USD","costIntervalStart":"2026-12-01T08:00:00Z"}'
# Read what it did (about a minute later).
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="budget-guard" AND jsonPayload.component="budget-guard"' \
  --project=$P --freshness=15m --format='value(jsonPayload.message,jsonPayload.holdsDetachPermission,jsonPayload.receivedKeys,jsonPayload.dataKeys)'
# Lift the test brake.
curl -fsS -X DELETE -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "x-goog-user-project: $N" \
  "https://firestore.googleapis.com/v1/projects/$N/databases/(default)/documents/ops/brake"
```

The test passes when the log shows `kill switch (SIMULATE_DEACTIVATION): would detach billing from <nonprod>` and then `<prod>`, each with `holdsDetachPermission` `true`, and `cost brake on in <nonprod>`. If `holdsDetachPermission` is `false`, Project Billing Manager is not enough: tell the agent, which adds a billing-account role here. A line `ignored a message: …` means the guard could not read the notification; its `receivedKeys` and `dataKeys` name what arrived (key names only, never values): give them to the agent. The guard registers itself as a CloudEvent function (`apps/budget-guard/src/main.ts`), because with the signature Cloud Functions chose it got the bare Pub/Sub message and ignored every message (first test, 2026-12-12, [#143](https://github.com/AndriiZakopets/pet-game/issues/143)). Then arm it: set `kill_switch_armed = true` in `infra/bootstrap/terraform.tfvars` through a pull request, and after it merges apply as in [Later changes](#later-changes-to-the-bootstrap). Only for a one-off apply, `export TF_VAR_kill_switch_armed=true` does the same, but a later apply from a fresh shell without it silently disarms the switch; keep the committed value as the source of truth.

Keeping the guard in the bootstrap stops a routine CI apply from changing its code or settings; it is not a privilege boundary. `deploy-release` is an editor in prod (and can grant roles there), and once the switch is armed any prod editor can trip it by publishing a forged `infra-total` message to `budget-alerts`. The brake is lifted only by you: delete `ops/brake` (or `ops/cloud-run-cap`) in the project's Firestore once the cause is fixed, then mark its error group resolved in Error Reporting. Error Reporting emails only for a new error group or one that comes back after being resolved, so an unresolved group stays silent the next time the brake fires. Do the same after the simulate test.

The function's build reads Google's own `gcf-v2-sources-<project number>-<region>` bucket, so `guard-build` has object read on buckets with that prefix only (an IAM condition; the first apply on 2026-12-12 failed without it, [#143](https://github.com/AndriiZakopets/pet-game/issues/143)).

## What the bootstrap creates

| Resource | Where | Monthly cost |
|---|---|---|
| Projects `…-prod`, `…-nonprod`, linked to the billing account, without the default VPC | both | $0 |
| Service APIs (Cloud Run, Compute, Firestore, Hosting, DNS, Artifact Registry, Pub/Sub, IAM, …) | both | $0 |
| Budgets `infra-total` $10 (50/90/100 % actual, 100 % forecast), `prod` $7, `nonprod` $1.50, `prod-cloud-run` $1, `nonprod-cloud-run` $0.50 (50/90/100 % actual); email to you and every update to `budget-alerts` | billing account | $0 |
| Pub/Sub topic `budget-alerts` | prod | $0 (a few KB a day; free tier 10 GiB) |
| CPU quota caps: 4 vCPUs in prod, 2 in nonprod, in `europe-central2` | both | $0 |
| State bucket `<prod>-tofu-state` (versioned, last 30 versions) | prod | < $0.01 (KBs) |
| Workload identity pool `github`, provider `github-actions` | prod | $0 |
| Service accounts `deploy-release`, `deploy-preview`, `budget-guard`, `guard-build`, `agent-reader` ×2 and their roles; custom role `planReader` (configuration reads for pull-request plans) | both | $0 |
| Guard function `budget-guard` (Cloud Run function, Eventarc trigger on `budget-alerts`), its source bucket `<prod>-guard-source` and image in `gcf-artifacts` | prod | ≈ $0–0.02 (a few hundred calls a month, inside the 2 M free; one build per source change, inside Cloud Build's free minutes; the image may add ≈ $0.02 above Artifact Registry's free 0.5 GB) |
| Logging: `_Default` kept 30 days, exclusion `cloud-run-requests` (Cloud Run request logs except status ≥ 500 and failed WebSocket upgrades); log-based metrics `cost_guard_events`, `lobby_busy` and `room_server_*` (rooms, players, messages, reconnects, tick p99 from the room servers' minute line); dashboard "Cost and guards" | both | $0 (inside the free 50 GiB of logs and 150 MiB of metrics; the room-server metrics write a point a minute per field and active game, ≈ 33 MiB a month per game active all month in one project, so ≈ 66 MiB for two such games in both projects) |
| With `TF_VAR_prod_uptime_checks=true` only: uptime checks `prod web` (`game.snailz3.com`) and `prod health` (the standard pool's `/health`), every 5 minutes from 3 regions (Europe, USA, Asia Pacific); alert policies "prod web is down" and "prod health is down" emailing `TF_VAR_alert_email` | prod | $0 until 2027-09-01, then ≈ $0.70 (2 alert metric references at $0.35, ADR-0013); uptime checks 2 × 3 regions × 12 an hour ≈ 53,000 runs a month, inside the free 1 million |
| **Total** | | **≈ $0** (≈ $0.70 from 2027-09) |

The environments CI applies later cost about **$1.4–1.6 a month idle** for both projects: two Cloud DNS zones ($0.40), the two stopped VMs' 10 GB standard boot disks (≈ $0.96, at ≈ $0.048 per GB-month; third-party figure, not confirmed on Google's page), release and preview images above Artifact Registry's free 0.5 GB (≈ $0.10–0.20), bucket objects (< $0.01); Cloud Run, Firestore, Firebase Hosting, Pub/Sub, logging and metrics stay inside their free tiers. Use adds VM hours (≈ $0.056 per hour, capped at 80 h in prod and 12 h in nonprod) and egress; ADR-0013's reference busy month is $5.87, and both caps together stay ≤ $8.01, under the $10 budget (VISION).

## Later changes to the bootstrap

The bootstrap changes rarely (a new API, a new identity, budget amounts). The agent prepares the change in a pull request; after it merges, the owner runs, from `infra/bootstrap` with steps 2 and 4 done:

```sh
tofu init
tofu plan -out=bootstrap.tfplan    # read it
tofu apply bootstrap.tfplan && rm bootstrap.tfplan
```

## Recovery

- **The kill switch fired** (billing detached from both projects, ADR-0013 → item 5): relink after finding the cause, `gcloud billing projects link <project> --billing-account=XXXXXX-XXXXXX-XXXXXX` for each project, then `tofu plan` here (expect no changes).
- **A copy of the state outside Google Cloud** (ADR-0013: the state must be recoverable from elsewhere): after each apply, `tofu state pull > bootstrap-state.json` and keep it next to the passphrase, outside the repository. The file is **decrypted plaintext**: never commit it or leave it in the working tree (`*.tfstate` is git-ignored, `*.json` is not). It holds no secrets, but it lists your billing account and project numbers.
