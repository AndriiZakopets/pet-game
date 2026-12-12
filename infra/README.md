# Infrastructure (OpenTofu)

Google Cloud infrastructure as code (ADR-0007 → IaC, ADR-0013 → Cost guards, ADR-0012 → agent-reader). OpenTofu 1.13 with the `hashicorp/google` and `hashicorp/google-beta` providers 8.x, state in a GCS bucket and encrypted client-side.

| Directory | What | Applied by |
|---|---|---|
| `bootstrap/` | projects, billing link, APIs, budgets and `budget-alerts`, CPU quota caps, log retention and exclusion, the cost dashboard, prod uptime checks and alerts once `prod_uptime_checks` is on (`observability.tf`), state bucket, workload identity federation, `deploy-release` / `deploy-preview`, the guard function `budget-guard` (`apps/budget-guard`), `agent-reader` (the MCP deny policy only with an organization, `mcp_deny_policy`) | the owner, by hand, once ([runbook](../docs/runbooks/infra-bootstrap.md)) |
| `envs/prod/`, `envs/nonprod/` | one `modules/environment` each: everything inside a project | CI only: `release.yml` as `deploy-release` ([#141](https://github.com/AndriiZakopets/pet-game/issues/141)); pull requests plan read-only as `deploy-preview` |
| `modules/environment/` | composes the modules below and the grants on their resources | |
| `modules/room-store/` | Firestore `(default)` and the TTL policy on `rooms.expireAt` | |
| `modules/releases/` | `<project>-releases` bucket (manifests, web archives) and the Docker repository (`releases` in prod, `previews` in nonprod) | |
| `modules/standard-pool/` | Cloud Run `room-standard` and its runtime account | |
| `modules/realtime-pool/` | VM `room-realtime`, its network, firewall, account and start/stop roles | |
| `modules/dns-zone/` | the delegated `<env>.game.snailz3.com` zone with CAA and the realtime VM's `rt.` A record (placeholder address, set by the VM at boot) | |
| `modules/web-hosting/` | Firebase on the project, the default Hosting site, the custom domain | |

Agents never run `tofu apply`, `gcloud` write commands or anything against a real Google Cloud account.

## Checks

```sh
sh infra/check.sh
```

Runs `tofu fmt -check`, then for every root and module `tofu init -backend=false`, `tofu validate` and `tofu test`. The tests (`*/tests/*.tftest.hcl`) plan against mocked providers: no credentials, no network calls to Google, only the provider download. CI runs the same script in `ci.yml` → `infra` when `infra/` changes.

## Conventions

- **Who owns what at runtime.** OpenTofu creates the Cloud Run service with its first revision and the VM stopped; afterwards the pipelines own revisions and traffic (`ignore_changes` on the template and traffic) and the app owns the VM's running state (`ignore_changes` on `desired_status`, `allow_stopping_for_update = false`). An apply therefore never moves traffic, starts or stops the VM, or restarts it under live rooms (`docs/standards/live-compatibility.md`). Revision settings (1 vCPU, 512 MiB, concurrency 1,000, timeout 3,600 s, 1 instance per revision, session affinity, `HOST=0.0.0.0`) are passed again by every `gcloud run deploy` in #141.
- **Apply order of the environments:** prod first, then nonprod: nonprod's Cloud Run and VM pull release images from prod's `releases` repository.
- **Pull-request plans** (`ci.yml` → `plan`, when `infra/` or `ci.yml` changes) run with `-lock=false`: `deploy-preview` may only read the state bucket.
- **Applies** (`release.yml` → `infra`, every push to `main` after the release gate): `tofu plan -detailed-exitcode` per root, and `tofu apply` of that plan only when it has changes.
- **State encryption:** PBKDF2 passphrase → AES-GCM, enforced for state and plans. The passphrase is `TF_VAR_state_passphrase`: the owner's password manager and the CI secret `TOFU_STATE_PASSPHRASE`.
- **Values that are not secret are committed:** project IDs in `terraform.tfvars`, repository IDs and budget amounts as variable defaults. The billing account ID is passed at apply time.
- **Versions:** providers are pinned by the roots' `.terraform.lock.hcl` (modules use their root's; their own lock files are git-ignored) and bumped monthly by Dependabot (`.github/dependabot.yml` → `opentofu`). The OpenTofu binary is pinned in `ci.yml` and `release.yml` (`TOFU_VERSION`, `TOFU_SHA256`) and in each root's `required_version`, and bumped by hand.
- **The realtime VM's software** is metadata: `modules/realtime-pool/startup.sh` and the supervisor's sources (`apps/realtime-supervisor/src`), so a change there plans as an in-place metadata update that the VM picks up at its next boot (`ci.yml` → `infra` runs for those paths too).
- **Observability lives in the bootstrap** (`bootstrap/observability.tf`, #143): logs, the guard metric, dashboards, uptime checks and alerts change rarely, and outside the environments pull-request plans need no logging or monitoring reads.
- **The guard function's source** (`apps/budget-guard`) is zipped by `bootstrap/guard-function.tf`; a change there redeploys the function at the owner's next bootstrap apply (runbook → step 13).
- **Not here yet:** the room servers' own metrics (#143).
