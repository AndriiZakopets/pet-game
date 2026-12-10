# 003: Google Cloud runtime and session-safe deploys

- Task: task-3 (research and decision). The live spike is [task-20](../../backlog/completed/task-20-deploy-spike.md).
- Date: 2026-12-05
- Outcome: [ADR-0007](../adr/0007-runtime-and-deploys.md) **Accepted** (2026-12-06), after task-20's spike results.

## Question

Which Google Cloud services run each part of the platform? How does a release reach production without interrupting rooms in progress? The parts are:

- the **static site** (`apps/web`);
- the **API and lobbies**: the standard pool of ADR-0017;
- the **realtime game rooms**: the realtime pool of ADR-0017.

The task also asks for:

- the **room record store** that ADR-0017 needs from the start, and its TTL;
- three answers: how players of one room reach the same process, what happens to open connections during a deploy, and how a joiner reaches a room on an old build;
- the **monthly cost** at three usage levels, and the **latency** from Ukraine;
- **per-PR preview environments** and the **IaC tool**;
- the ADR-0008 follow-ups: the **image split** for "deploy only what changed", where the **per-environment release manifest** lives, and the **IaC for workload identity federation**.

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| Infrastructure ≈ $0–10/month; free tiers first; every paid resource justified | VISION | Scale to zero everywhere. No hourly-billed load balancer, cluster or managed cache. |
| Google Cloud only | ADR-0016 | Every option is a Google Cloud service. Firebase counts: it is part of Google Cloud. |
| Region closest to Ukraine, unless a cheaper one has acceptable latency | VISION | `europe-central2` (Warsaw) against `europe-west1` (Belgium). |
| Releases never drop a game in progress | `live-compatibility.md` | Rooms are pinned to a build. Old builds drain. Rooms migrate at safe points through the room record. |
| Two host pools: standard on Cloud Run, realtime on an on-demand VM | ADR-0017 | Cloud Run has no UDP, so the platformer needs WebRTC on a VM. The VM starts when a realtime game starts. |
| UDP first, 256 Hz tick, a snapshot every tick, delta-encoded | ADR-0005 | Egress is the realtime pool's main cost. |
| GitHub Actions is the only CI/CD; build once and promote the digest; deploy only what changed | ADR-0008 | No Cloud Build, no Cloud Deploy. A release manifest per environment; rollback per service. |
| Production changes only through CI/CD; secrets in a secret manager | AGENTS.md | The release identity applies IaC. No keys in GitHub. |
| Node 26; `pnpm deploy` into a container image; glibc base for `node-datachannel` | ADR-0006 | One container image per server deployable. |
| Solo developer working through AI agents | VISION | Few moving parts, well-documented services, good CLI and MCP support. |

## Facts

All accessed 2026-12-05. Source keys refer to "Sources".

**Prices.** Google's pricing tables render through JavaScript. The figures below were read in two ways:

- from the region tables embedded in the pricing pages' HTML;
- from the Cloud Billing Catalog API, which holds the same data as `cloud.google.com/skus`.

The SKU IDs are in the task-3 Notes. Prices are list prices in USD.

### Cloud Run

- **Price tiers.** `europe-west1` is **Tier 1**; `europe-central2` is **Tier 2** [run-pricing].
- **Instance-based billing**, per second:

  | Region | vCPU | GiB |
  |---|---|---|
  | Warsaw | $0.0000216 | $0.0000024 |
  | Belgium | $0.000018 | $0.000002 |

  A 1 vCPU / 0.5 GiB instance costs **$0.0821 per hour in Warsaw** and **$0.0684 in Belgium**.
- **Request-based billing**, while requests are handled: $0.0000336 per vCPU-second in Warsaw, $0.000024 in Belgium. Requests cost $0.40 per million [run-pricing].
- **Free tier**, per billing account [run-pricing]:
  - instance-based: 240,000 vCPU-seconds and 450,000 GiB-seconds a month;
  - request-based: 180,000 vCPU-seconds, 360,000 GiB-seconds and 2 million requests.

  It is "applied as a spending based discount using Tier 1 pricing". The instance-based tier is worth about **$5.22 a month**, which is about 63 instance-hours in Warsaw and about 76 in Belgium.
- **WebSockets** [websockets], [timeout], [concurrency]:
  - A socket is a request. It is cut at the request timeout: 5 minutes by default, 60 at most. The client sees HTTP 504.
  - "A Cloud Run instance that has any open WebSocket connection is considered active, so CPU is allocated and the service is billed as instance-based billing."
  - Concurrency is up to 1,000 requests per instance.
- **Idle time** [billing-settings], [autoscaling]:
  - Request-based billing charges only while an instance starts, stops or handles a request.
  - Instance-based billing charges for the whole life of the instance, with a 1-minute minimum.
  - "An instance will never stay idle for more than 15 minutes after processing a request", unless it is a minimum instance.
  - So an instance may stay billed for up to about 15 minutes after its last socket closes. That is an inference; task-20 measures it.
- **Session affinity** is "best effort", through a cookie with a 30-day lifetime [affinity].
- **Maximum instances** [max-instances]:
  - The cap can be set per revision (`--max-instances`) and per service (`--max`); the lower one wins. A cap of **1** is allowed.
  - The cap is soft: "this maximum setting can be exceeded for a brief period due to circumstances such as traffic spikes".
  - Manual scaling (`--scaling=N`) keeps a fixed number of instances [manual-scaling]. It does not scale to zero, so it is not used here.
- **Revision tags** [rollouts], [run-deploy]:
  - `gcloud run deploy --no-traffic --tag T` gives the revision a URL `https://T---SERVICE-HASH.a.run.app`.
  - The revision is reachable at that URL "without serving traffic" from the main URL.
  - `gcloud run services update-traffic --remove-tags T` removes a tag.
  - Limits: 1,000 revisions per service. At the limit, revisions without traffic or a tag are deleted, oldest first. 2,000 tags per project and region [run-quotas].
- **Traffic changes** [rollouts]:
  - "When you change traffic for revisions, all requests being processed will continue to completion."
  - "In flight requests won't be dropped."

  Google does not say how long an old revision's instance lives after its last request. A community answer says about 15 minutes idle [old-revision]. A third-party article claims deploys close sockets. Task-20 tests it.
- **Shutdown and the container contract** [contract], [ambient]:
  - Shutdown is SIGTERM, then SIGKILL 10 seconds later.
  - The container listens on `PORT`, 8080 by default.
  - Inbound UDP is not supported.
- **Egress from Cloud Run** uses the Premium tier: $0.12/GiB to Europe, with no free allowance in Warsaw or Belgium [vpc-pricing].
- **Minimum instances.** Keeping one 1 vCPU / 0.5 GiB instance warm all month costs about $13.61 in Warsaw and $9.72 in Belgium [run-pricing]. Over budget for what it buys.

### Compute Engine

- **On-demand prices**, $/hour [gce-skus]:

  | Machine | Warsaw | Belgium |
  |---|---|---|
  | e2-micro | 0.0101 | 0.0092 |
  | e2-small | 0.0203 | 0.0184 |
  | e2-medium | 0.0405 | 0.0369 |
  | e2-standard-2 | 0.0811 | 0.0737 |
  | t2d-standard-1 (one full core) | 0.0511 | 0.0465 |
  | c4a-standard-1 (one Arm vCPU) | 0.0543 | 0.0494 |

  Spot VMs cost about half (Warsaw t2d-standard-1: $0.0306), but can be preempted at any time [spot].
- **Shared-core machines** [general-purpose]:
  - e2-micro, e2-small and e2-medium sustain 0.25, 0.5 and 1 vCPU.
  - At 100% CPU they burst for only 30, 60 and 120 seconds before throttling.
  - That is why task-14's busy-wait loop throttled the e2-small.
- **External IPv4** [vpc-pricing], [gce-skus]:
  - In use: $0.005/hour.
  - Reserved but unused (also while its VM is stopped): $0.012/hour in Warsaw, about $8.76 a month.
  - An ephemeral address costs nothing while the VM is stopped and changes on every start.
- **Disks** cost $0.048/GB-month (standard) or $0.13 (balanced) in Warsaw. They are billed while the VM is stopped [stop-start], [gce-skus].
- **Always-free e2-micro** exists only in three US regions [free].
- **Internet egress** [vpc-pricing], [network-tiers]:
  - **Premium tier**, the default: $0.12/GiB to Europe, with no free allowance.
  - **Standard tier**: "First 200 GiB per month free (per account, across all regions)", then $0.085/GiB.
  - Standard tier "is available to resources that use regional external IP addresses in all regions", Warsaw and Belgium included.
  - Its trade-off: traffic crosses the public internet from a peering point near the region, and "the selection of the closest peering PoPs doesn't optimize for performance".
- **Boot time** from a stopped VM: no official figure. Task-14's `gcp.sh setup` + `up` took 2 min 19 s from no project to a working server, including project creation.
- **Suspend and resume**: a suspended VM keeps its memory, and the memory is billed while suspended. No official resume time [suspend].
- **Containers on VMs** [containers-deprecated], [cos]:
  - The "deploy a container on a VM" feature is deprecated: konlet, `create-with-container` and the console option.
  - Google recommends `docker run` from a startup script, or cloud-init.
  - Container-Optimized OS is supported until November 2028 for its newest LTS. Its `docker-credential-gcr` pulls from Artifact Registry.
- **Managed instance groups** cost nothing extra [mig]. A rolling update replaces VMs without knowing about live rooms (inference).
- **VPC firewall rules** are free, UDP ranges included [firewall-pricing].

### GKE Autopilot and Agones (for the record)

- **Cluster fee and Autopilot pods** [gke-pricing], [autopilot-requests]:
  - $0.10 per cluster-hour. One Autopilot or zonal cluster per billing account is covered by a $74.40 monthly credit.
  - Autopilot pods cost $0.0573 per vCPU-hour and $0.0063 per GB-hour in Warsaw.
  - A pod without requests gets 0.5 vCPU / 2 GB.
- **Agones on Autopilot** [agones-autopilot], [agones-fleet]:
  - Agones 1.62 is supported, with limits: dynamic host ports only, Packed scheduling only, no `eviction.safe: OnUpgrade`, and automatic node upgrades.
  - Fleet rolling updates skip Allocated game servers. That is exactly rule 1 of `live-compatibility.md`.
- **Cost** of an always-on Agones install (estimate from the chart's defaults and Autopilot's minimums; no official figure):
  - about $270–330 a month as installed;
  - about $7–10 a month plus game-server pods if trimmed to minimum requests (unverified that it runs reliably that small);
  - plus load balancers for its ping and allocator services.
- **Google Cloud Game Servers** (managed Agones) is shut down; the Cloud Gaming API is "officially deprecated" [gaming-api]. The exact shutdown date is unverified.

### Static hosting

- **Firebase Hosting** [fb-pricing], [fb-preview], [fb-manage], [fb-domain]:
  - **Free:** 10 GB storage and 360 MB/day transfer. Above that, on the pay-as-you-go plan: $0.026/GB stored and $0.15/GB transferred.
  - **Custom domains** with SSL are free.
  - **Preview channels:** `firebase hosting:channel:deploy CHANNEL` gives a URL `PROJECT--CHANNEL-HASH.web.app`. It expires after 7 days by default, 30 at most. The maximum number of channels per site is not stated (50 is commonly cited, unverified).
  - **Rollback** of the live channel is one command. The number of releases kept per channel is configurable.
  - **Promotion:** `firebase hosting:clone SOURCE_SITE:CHANNEL TARGET_SITE:live` promotes a release.
  - A release serves **only its own files**, so hashed chunks of earlier releases disappear unless they are deployed again (inference from the release model).
  - **Rewrites to Cloud Run** have a 60-second timeout [fb-run]. WebSockets through a rewrite are not documented, and the timeout rules them out for game sockets.
  - Firebase Hosting is current; App Hosting "is not a drop-in replacement" [fb-apphosting].
  - CI uses Application Default Credentials; `login:ci` tokens are deprecated [fb-cli].
- **Cloud Storage + Cloud CDN** [cdn-overview], [lb-pricing], [cdn-pricing], [gcs-static]:
  - Cloud CDN needs an external Application Load Balancer. Its forwarding rule costs $0.025/hour, about $18/month (US example; Europe not confirmed).
  - CDN cache egress costs $0.08/GiB in Europe.
  - A bucket alone cannot serve HTTPS on a custom domain.
- **Cloud Run serving static files** has normal request billing and cold starts, and no CDN without Firebase Hosting or a load balancer in front [fb-run].

### Room record store

- **Firestore Standard edition** [fs-pricing], [fs-quotas], [fs-locations]:
  - **Free tier:** 1 GiB stored, 50,000 reads, 20,000 writes and 20,000 deletes a day, 10 GiB egress a month.
  - **Scope:** "exactly one free database per project". Named databases get no free quota, so the free tier is in practice the `(default)` database.
  - **Location:** `europe-central2` is supported.
  - **Prices above the free tier** (Warsaw): $0.039 per 100k reads, $0.117 per 100k writes, $0.013 per 100k deletes; $0.195/GiB-month stored.
- **TTL** [fs-ttl]:
  - Set with `gcloud firestore fields ttls update FIELD --collection-group=GROUP --enable-ttl`.
  - Documents are "typically deleted within 24 hours after its expiration date".
  - One TTL field per collection group.
  - **TTL deletes are not covered by the free tier** and need billing enabled: $0.013 per 100k in Warsaw.
- **Conditional writes** [fs-precondition], [fs-transactions]:
  - Preconditions (`exists`, `updateTime`) make a single conditional write: compare-and-set for a hand-off lease.
  - Transactions lock pessimistically: 20-second lock deadline, 270-second maximum.
- **Listeners** bill one read per changed document; a listener reconnecting after 30+ minutes is billed like a new query [fs-pricing].
- **Alternatives**, Warsaw, monthly [memorystore-redis], [memorystore-valkey], [sql-pricing], [bigtable-pricing]:

  | Store | Cost |
  |---|---|
  | Memorystore for Redis, Basic 1 GiB | $38.69 |
  | Memorystore for Valkey, smallest node | $29.93 |
  | Cloud SQL `db-f1-micro`, no SLA, plus storage | $9.20 |
  | Bigtable, 1 node | $569.40 |

### Artifacts, manifests, identity

- **Artifact Registry** [ar-pricing], [ar-cleanup], [ar-create]:
  - 0.5 GB free per billing account, then $0.10/GB-month. Transfer within the same location is free.
  - Cleanup policies can delete by tag state, prefix and age, and keep the N most recent versions; a keep policy wins.
  - Immutable tags are optional.
- **Cloud Storage** [gcs-versioning], [gcs-preconditions], [gcs-pricing]:
  - Object versioning keeps earlier generations.
  - `--if-generation-match` makes a write conditional: HTTP 412 on mismatch; generation 0 means "only if absent".
  - Standard storage costs $0.023/GiB-month in Warsaw; Class A operations $0.005 per 1,000, Class B $0.0004 per 1,000.
  - No free tier outside three US regions.
- **Direct workload identity federation** (no service account) [wif-supported], [gha-auth]:
  - supported for Artifact Registry, Cloud Storage (uniform bucket-level access only) and Firestore;
  - **not for Cloud Run**: "Cloud Run doesn't support Workload Identity Federation direct resource access. To allow access, use service account impersonation";
  - not documented for Firebase Hosting; the auth action warns it is "not supported by Firebase Admin SDK".
- **Workload identity resources** in Terraform/OpenTofu [tf-wif], [principals]:
  - `google_iam_workload_identity_pool`;
  - `google_iam_workload_identity_pool_provider` with `attribute_mapping`, `attribute_condition` (at most 4,096 characters) and `oidc.issuer_uri`;
  - IAM members of the form `principalSet://iam.googleapis.com/projects/NUMBER/locations/global/workloadIdentityPools/POOL/attribute.NAME/VALUE`.

### IaC tools

| | Terraform | OpenTofu | Pulumi |
|---|---|---|---|
| Latest release | 1.17.3 (2026-12-02) [tf-releases] | 1.13.11 (2026-11-30); 1.12 still patched [tofu-releases] | 3.279.0, weekly releases [pulumi-repo] |
| License | BSL 1.1 since 1.6; HashiCorp is IBM's since 2025-02-27 [tf-license], [ibm] | MPL-2.0; Linux Foundation project, CNCF Sandbox since 2025-04-23 [lf-tofu], [cncf-tofu] | Apache-2.0 [pulumi-repo] |
| Google provider | `hashicorp/google` 8.12.0 [tf-google] | the same provider, 8.12.0, from its registry [tofu-google] | `gcp`; `google-native` is a paused preview [pulumi-native] |
| State in GCS with locking | yes [tf-gcs] | yes [tofu-gcs] | yes, self-managed `gs://` backend [pulumi-diy] |
| State encryption built in | no | yes, since 1.7: AES-GCM, key from GCP KMS or a passphrase [tofu-encryption] | secrets provider per stack |
| MCP server | official, 1.4.1 [tf-mcp] | registry search [tofu-mcp] | hosted [pulumi-mcp] |
| Language | HCL | HCL | TypeScript (our language) |

**Google Infrastructure Manager** runs Terraform inside Cloud Build. That conflicts with "no Cloud Build" (ADR-0008), and its free tier offers only Terraform up to 1.5.7 [infra-manager].

### Latency from Ukraine

- **Owner's PC to a VM in `europe-central2`**: about **39 ms** round trip, measured live in task-14 (research 001).
- **Data-centre to data-centre**, WonderNetwork, hourly samples of 2026-12-05 [wn-warsaw], [wn-brussels]:
  - **Kyiv → Warsaw: 37.3 ms** average (min 37.0, max 37.5);
  - **Kyiv → Brussels: 41.7 ms** (min 41.6, max 42.4).

  `europe-west1` is in St. Ghislain, about 60 km from Brussels.
- **gcping.com is shut down**, including its regional endpoints [gcping]. Google points to the Network Intelligence Center Performance Dashboard, which needs a project.
- So Belgium adds about **5 ms** of round trip. On a 39 ms line that is about 1.3 ticks of input delay at 256 Hz (ADR-0005: delay ≈ RTT + 1 tick).

### TLS for the realtime VM

A page served over HTTPS cannot open `ws://`, so the VM's control channel needs a certificate. Task-14 did not hit this: its page was served over plain HTTP by the VM itself. The WebRTC DataChannel uses DTLS and needs no CA certificate.

- **Let's Encrypt IP address certificates** are generally available since 2026-01-15 [le-ip]:
  - "valid for 160 hours", short-lived profile only;
  - validation by `http-01` or `tls-alpn-01` only (no DNS challenge);
  - the ACME client must support ACME profiles. A Caddy issue reports IP identifiers rejected after GA [caddy-ip]; Certbot documents support.
  - Rate limits for IP certificates are not checked here (unverified).
- **Domain name.** Any registrar works (about $10–15 a year, unverified), plus a Cloud DNS zone (about $0.20/month, unverified). The VM updates an A record at boot and keeps its certificate on disk.
- **A Google-managed certificate** needs a load balancer: about $18/month. Over budget.

## What the three questions come down to

### 1. How do all players of one room reach the same process?

**Standard pool (Cloud Run).**

- Each build is one revision with `max-instances = 1`, reachable at its own tag URL.
- The room record's `location.hostUrl` is that tag URL, and every client of the room connects there.
- The cap is soft [max-instances]: a revision can briefly have a second instance. Two defences:
  - The room record also stores `location.instance`, a random ID the process picks at start.
  - A process that receives a connection for a room it does not hold reads the record. If another live instance holds the room, it answers `retry`; with session affinity on, the client usually lands on the right instance on retry. If the record shows no live holder, it claims the room (crash recovery, ADR-0017).
- Task-20 counts instances per revision during its runs.

**Realtime pool (VM).**

- There is one VM, so there is one host.
- Each build runs as its own container on its own port and UDP range, behind one TLS reverse proxy that routes `wss://HOST/b/BUILD/…` to it.
- `location.hostUrl` names the build's path.

### 2. What happens to open WebSockets on an old revision during a deploy?

- **Cloud Run.** The deploy creates revision N+1 and moves the main URL's traffic to it. Requests in progress "will continue to completion" [rollouts], and an open WebSocket is a request in progress. So sockets on N stay open until they close or reach the 60-minute request timeout. N stays reachable at its tag URL.
  - The room's own drain then moves it to N+1 at its next safe point. Clients follow `migrate` and resume.
  - The instance on N becomes idle and shuts down within about 15 minutes; it is billed for that time only if instance-based billing applies.
  - A third-party article claims the opposite (sockets closed on deploy). Task-20 settles it with a bot.
- **Realtime VM.** Nothing is replaced in place. N+1 starts as a second container next to N, and N's container exits only when it has no rooms.

### 3. How does a joiner reach a room that lives on the old build?

1. The joiner opens `/<locale>/join/<code>`.
2. The API, on the newest revision, resolves the code through the room record and returns `location.hostUrl`: N's tag URL or N's path on the VM.
3. The joiner connects there directly.

A draining room accepts no new joiners (ADR-0017), and it is about to move, so the joiner gets `migrating` and resolves again after a short wait. A lobby is always at a safe point, so a draining lobby moves at once. An event-driven game moves at its next turn end, and a realtime game at its next level end.

## Options

### Game rooms

#### A. Cloud Run with revision tags (standard pool) + an on-demand VM (realtime pool), two builds side by side on the VM

ADR-0017's two pools, with the release mechanism worked out.

- **Fit:**
  - Every lobby and event-driven room scales to zero.
  - The VM runs only while realtime games are played.
  - Rooms stay pinned to a build in both pools: by tag URL on Cloud Run, by container path on the VM.
- **Monthly cost:** see "Cost model". $0.6 idle; about $4.4 for one 8-player room 2 hours a day.
- **Risks:**
  - The cap of one instance per revision is soft.
  - Old-revision socket behaviour is documented only as "requests continue to completion".
  - The VM needs TLS and a small supervisor.
  - Each Node process is single-threaded, so more than about four 8-player rooms per build need more than one process (task-12).
- **Sources:** [rollouts], [max-instances], [websockets], [vpc-pricing].

#### B. A single always-on VM for everything (blue/green with drain)

The API, lobbies and rooms all run on one VM, with two containers per release.

- **Fit:** simplest to reason about, with one host.
- **Monthly cost:** about $14.6 always on:
  - t2d-standard-1: $37 a month on demand; an e2-small is $14.6 but throttles under sustained load;
  - plus $3.65 for the IP and $0.48 for the disk.

  It also contradicts ADR-0017's scale-to-zero standard pool.
- **Risks:** always-on cost over the target, and a VM restart takes every room down.

#### C. GKE Autopilot + Agones (for the record)

- **Fit:**
  - The textbook session-game platform: Allocated game servers survive fleet updates [agones-fleet].
  - UDP via host ports.
- **Monthly cost:**
  - the cluster fee is covered by the $74.40 credit;
  - Agones' controllers as installed cost about $270–330, or about $7–10 trimmed (unverified), plus load balancers and game pods.
- **Risks:** over budget, and Kubernetes operations for a solo developer.

#### D. Cloud Run only (WebSocket for every game)

- **Fit:** none for the platformer. ADR-0005 and ADR-0017 (accepted) require UDP for it from the start.
- **Monthly cost:** about $0–2.
- **Risks:** rejected by accepted decisions; listed only as the simplest option.

### Static site and API

#### A. Firebase Hosting for `apps/web`; the API is the standard pool on Cloud Run, called directly

- **Fit:**
  - Free tier, global CDN, free custom-domain SSL.
  - Preview channels for PRs, one-command rollback, `hosting:clone` for promotion.
- **Monthly cost:** $0. About 1 MB per first load (unverified) × a few hundred loads a month is far below 10 GB.
- **Risks:**
  - A release serves only its own files. Rule 4 (keep hashed assets through the drain window) needs CI to carry the previous releases' hashed files into each deploy.
  - Rewrites cannot carry WebSockets, so the browser calls the Cloud Run URLs directly, with CORS on the API.

#### B. Cloud Storage + Cloud CDN behind a load balancer

- **Fit:** keeps old assets naturally (objects stay until deleted).
- **Monthly cost:** about $18 for the forwarding rule alone. Over budget.

#### C. Cloud Run serving the static files

- **Fit:** one service type for everything.
- **Monthly cost:** about $0 in requests; $0.12/GiB Premium egress; no CDN.
- **Risks:**
  - cold starts on first load;
  - a static release becomes a container release;
  - old assets must be baked into each image.

### Room record store

#### A. Firestore Standard, `(default)` database in `europe-central2`, with a TTL policy

- **Fit:**
  - Documents of a few KB; preconditions for leases.
  - TTL for the 24-hour deletion; serverless; free tier.
- **Monthly cost:** $0 for reads and writes. ADR-0017 estimates about one write a minute per word game and a few per level. The 300 room-hour peak month below is about 36,000 writes against 600,000 free. TTL deletes cost about $0.00 ($0.013 per 100k).
- **Risks:**
  - TTL deletion can lag up to 24 hours. That is harmless: codes are not reissued for 24 hours anyway.
  - One free database per project, so environments are separated by project or by path.

#### B. Memorystore (Redis or Valkey)

- $30–39 a month. Over budget, and it would need a VPC connector from Cloud Run.

#### C. Cloud SQL

- About $9.20 a month for a shared-core instance without an SLA. A relational database is not needed for a few documents.

#### D. Cloud Storage objects with generation preconditions

- About $0. Compare-and-set works, but there are no queries, and lifecycle rules work in days, not hours. Kept as a fallback.

## Comparison table

| | Rooms: A (Run + on-demand VM) | Rooms: B (one VM) | Rooms: C (GKE + Agones) | Rooms: D (Run only) |
|---|---|---|---|---|
| UDP for the platformer | yes (VM) | yes | yes | **no** |
| Scales to zero | yes, both pools | no | no | yes |
| Rooms survive releases | tag-pinned revisions; side-by-side containers | side-by-side containers | Allocated servers kept by Agones | tag-pinned revisions |
| Monthly cost, idle | ≈ $0.6 | ≈ $14.6+ | ≈ $7–330 | ≈ $0.1 |
| Monthly cost, 1 room 2 h/day | ≈ $4.4 | ≈ $14.6+ | over budget | ≈ $0–1 |
| Solo effort | medium: two pools, a supervisor, TLS | low | high | low |
| Agent friendliness | gcloud, Cloud Run MCP, IaC | gcloud | kubectl, Helm | gcloud |
| Lock-in | low: containers anywhere | low | low (Agones is open source) | low |

| | Static: Firebase Hosting | Static: GCS + CDN | Static: Cloud Run |
|---|---|---|---|
| Cost | $0 | ≈ $18+ | ≈ $0 + egress |
| CDN | yes | yes | no |
| PR previews | channels, auto-expire | manual | revision tags |
| Rollback | one command | object versions | revision traffic |
| Old assets kept | only if redeployed (CI carries them) | yes | only if baked in |

| | Store: Firestore | Memorystore | Cloud SQL | GCS objects |
|---|---|---|---|---|
| Cost | $0 | $30–39 | ≈ $9.20 | ≈ $0 |
| TTL | yes, up to 24 h lag | key expiry | cron | days |
| Compare-and-set | preconditions, transactions | yes | yes | generation match |

## Recommendation

### 1. Services

| Part | Service | Region |
|---|---|---|
| `apps/web` | Firebase Hosting (live channel per environment; preview channels for PRs) | global CDN |
| Standard pool: API, lobbies, event-driven games | Cloud Run service `room-standard`: 1 vCPU, 512 MiB, concurrency 1,000, request timeout 3,600 s, min 0, `max-instances = 1` per revision, session affinity on, request-based billing | `europe-central2` |
| Realtime pool | one Compute Engine VM `room-realtime` per project; started by the standard pool and stopped by itself after 15 idle minutes | `europe-central2-a` |
| Room records | Firestore Standard, `(default)` database, TTL on `expireAt` | `europe-central2` |
| Images | Artifact Registry Docker repositories, with cleanup policies | `europe-central2` |
| Release manifests, web asset archive, IaC state | Cloud Storage, versioned buckets | `europe-central2` |
| Secrets | Secret Manager, referenced by name | `europe-central2` |

**Region: stay in Warsaw.**

- Belgium is Tier 1 and about 9–17% cheaper per hour, but that saves under $1 a month at our usage (cost model).
- Belgium costs about 5 ms of round trip.

### 2. The realtime VM

- **Machine type**, sized from task-1 and task-14 (an 8-player room ≈ a quarter of a core; never busy-wait on shared-core machines):
  - **t2d-standard-1** (one full core, $0.0511/h) for up to a few rooms;
  - **e2-standard-2** when evening peaks need more.
  - Task-20 measures one 8-bot room and picks the type.
- **Image:** Container-Optimized OS or Debian, with a startup script, because konlet is deprecated.
- **Supervisor:** a small systemd service in the startup script. It:
  - reads the release manifests;
  - runs one container per wanted build;
  - stops containers that report zero rooms;
  - stops the VM after 15 idle minutes.
- **Reverse proxy:** one proxy (Caddy or similar) terminates TLS on 443 and routes `/b/<build>/` to each container.
  - Each container has its own UDP port range inside 40000–40099, opened by one firewall rule.
- **Network:** Standard-tier network and an ephemeral IP.
  - The IP costs $0 while stopped.
  - Standard tier gives 200 GiB of free egress a month.
  - Task-20 compares the round trip against Premium tier.
- **TLS:** a Let's Encrypt IP certificate fetched at boot (160 hours, `tls-alpn-01`) and cached on the disk for the same IP. Task-20 verifies the issuance time and the client.
  - Fallback: a domain name with a Cloud DNS A record updated at boot (owner question 1).
  - **Owner's answer (2026-12-05):** the owner has a domain, so ADR-0007 uses a hostname on it, and the IP certificate becomes the fallback.
- **Who starts it:** the standard pool's service account, with a custom role limited to `compute.instances.get` and `compute.instances.start` on this VM.
  - The Starting state waits for the supervisor's health check.
  - The start timeout comes from task-20's boot measurements (expected 60–90 s, unverified).

### 3. Room routing, drain and hand-off

- **Build identity.** `build` = deployable + commit + release run, for example `std-1a2b3c4-r57`.
  - On Cloud Run the revision's tag is `b-<build>`.
  - On the VM, the container name and path are the build.
- **Lineage.** Every environment is a lineage: `production`, `staging`, `pr-123`. Within a lineage, the release manifest names the **newest build per pool**.
- **Drain by pull.**
  - Every room-server process knows its lineage and build.
  - It reads its lineage's manifest at start and every 30 seconds while it holds rooms.
  - When the manifest's build for its pool is not its own, it sets `draining` on every room (ADR-0017).
  - Pull needs no network path from CI to each instance, behaves the same in both pools, and a missed call cannot leave a build undrained.
  - Cost: Class B reads at $0.0004 per 1,000, a few cents a month at most.
- **New rooms.**
  - `POST /api/rooms` goes to the main URL of `room-standard`, which serves the newest revision, so new rooms are born on the newest standard build.
  - A realtime game's Starting state asks for the newest realtime build named in the manifest.
- **`RoomHandoff` through the room record** (ADR-0017's default, confirmed):
  1. At a safe point, the source writes `handoff { toBuild, epoch + 1, snapshot }` with an `updateTime` precondition.
  2. It sends `migrate { hostUrl }` to the clients.
  3. The first client that resumes on the target makes the target read the record, claim the hand-off (precondition on `epoch`), restore the room and write `location`.
  - The same claim path serves crash recovery (`POST /api/rooms/{code}/recover`) and the second-instance case.
  - It needs no direct call between processes and no listener.
- **Retire.**
  - A Cloud Run revision with no rooms scales to zero; CI removes its tag after the drain deadline. The revision is kept for rollback, and Cloud Run prunes untagged revisions after 1,000.
  - A VM container exits when it has no rooms and is not the newest.
- **Shutdown.** On SIGTERM (Cloud Run maintenance or a VM stop), a process writes a snapshot for rooms at a safe point. Other rooms recover from their last safe point.

### 4. Deploy only what changed: the image split

**Adopt option B of research 004, section 5.3: one thin entry app per host pool, and each game split into `manifest` and `definition`.** It amends ADR-0017's "same image".

| Package | Imports | Deployable |
|---|---|---|
| `packages/room-server` (shared server shell: HTTP, control channel, room-record adapter, hand-off, drain) | room-core, room-protocol, game-contract, transport-ws | — |
| `apps/room-server-standard` | `room-server`, `sync-event`, every game's `manifest`, the `definition` of every standard-pool game | image → Cloud Run `room-standard` |
| `apps/room-server-realtime` | `room-server`, `sync-realtime`, `transport-webrtc`, the `definition` of every realtime-pool game | image → the realtime VM |
| `apps/web` | the platform shell, every game's `manifest` and lazy `client` | Firebase Hosting |
| `infra/` | — | OpenTofu plans and applies |

- **`games/<id>/manifest`** is the lobby-facing part, with no simulation import: id, versions, players, settings schema, `hosting.pool`, catalog and i18n keys.
- **`games/<id>/definition`** is the runtime part: the sync kit functions and the snapshot codec. It imports `core` and the manifest.
- **What a change redeploys:**
  - a platformer simulation fix → only `room-server-realtime` (and `web` if the client changed);
  - a settings-schema change → both pools, because the lobby validates settings;
  - a change to `room-core` → both servers.
- **Smaller images.** The standard image no longer carries the native `node-datachannel`.
- **Cross-pool contract.** The start hand-off (standard → realtime) moves a lobby snapshot between two deployables that release separately. That snapshot follows the same N/N-1 rule as the protocol (`live-compatibility.md` rules 2 and 6).
- **Base image:** both on a glibc Node 26 base (`node:26-bookworm-slim` or distroless Debian), built by `pnpm deploy`.

### 5. Where the release manifest lives

**One JSON object per lineage in a versioned Cloud Storage bucket per project:**

- `gs://<prod-project>-releases/manifests/production.json`;
- `gs://<nonprod-project>-releases/manifests/staging.json` and `…/pr-<n>.json`.

```json
{
  "lineage": "production",
  "updatedBy": "release.yml run 57",
  "deployables": {
    "web":                  { "commit": "1a2b3c4", "artifact": "gs://…-releases/web/1a2b3c4.tgz" },
    "room-server-standard": { "commit": "1a2b3c4", "build": "std-1a2b3c4-r57", "image": "europe-central2-docker.pkg.dev/…/releases/room-server-standard@sha256:…" },
    "room-server-realtime": { "commit": "9f8e7d6", "build": "rt-9f8e7d6-r51",  "image": "europe-central2-docker.pkg.dev/…/releases/room-server-realtime@sha256:…" }
  }
}
```

- **Candidates.** An entry may also name a `candidate` build: deployed dark for smoke and canary (a tagged revision; an extra container on a running VM) but given no new rooms until promotion moves it into the entry's `build`.
- **Writes** use `--if-generation-match`, so two releases cannot overwrite each other.
- **History** is the object's generations.
- **Promotion** (staging → production) copies only the entries that differ, and deploys only those services.
- **Per-service rollback** takes that one entry from the previous generation and releases it again as a new build of the old digest. Other entries stay as they are.
- **Readers:** CI; every room-server process (drain, newest realtime build); the VM supervisor.
- **Writers:** only the release identity for `production` and `staging`; the preview identity for `pr-*`.

Rejected locations:

- **Artifact Registry tags:** per image only, and `web` is not an image.
- **IaC variables or state:** every deploy would become an infrastructure apply, with state locking in the way.
- **A file in git:** `main` changes only through pull requests.
- **Firestore:** possible, but gcloud has no simple conditional write, and the manifest is a release artifact, not room data.

### 6. Environments and projects

Two Google Cloud projects under one billing account. Task-8 may refine the environments, but previews and the IaC need a home now.

- **`…-nonprod`:** staging and all previews.
  - Firebase site with the `live` channel for staging and preview channels.
  - `room-standard` with tag-addressed preview revisions.
  - One shared `room-realtime` VM.
  - Firestore, with rooms under `lineages/{lineage}/rooms/{code}`; the TTL works on the `rooms` collection group.
- **`…-prod`:** production only, plus the workload identity pool, the release image repository and the IaC state.
  - The pool lives in the most protected project, so an admin of nonprod cannot change who may mint release credentials.

Each project gets its own Firestore free tier. Cloud Run's free tier is per billing account, so staging and previews share it with production.

### 7. Per-PR preview environments

The `preview` job in `ci.yml` deploys only the deployables Turborepo marks as affected:

- **web:** `firebase hosting:channel:deploy pr-<n> --expires 7d` on the nonprod site. The channel reads its API URL from a `config.json` written at deploy time, so the bundle is the same in every environment.
- **standard pool:** `gcloud run deploy room-standard --no-traffic --tag pr-<n>` in nonprod. The preview's API and every room it creates live on that tag URL.
- **realtime pool:** the image goes to the nonprod `previews` repository and its digest into `manifests/pr-<n>.json`. The shared nonprod VM runs it as one more container when a preview game starts.
- **Unaffected deployables** use staging's entry from `staging.json`, so a web-only PR talks to staging's servers.
- **Cleanup:** on PR close, a job removes the tag, deletes the channel and the PR manifest.
  - Preview images expire through a 7-day cleanup policy.
  - Channels expire by themselves after 7 days.
- **Cost:** $0 idle. Cloud Run minutes while testing fall inside the free tier. VM minutes only when a realtime preview is played. Images stay within the 0.5 GB free allowance with the cleanup policy.

### 8. Build once, promote the digest

`release.yml` on `main`:

1. builds each affected image once into `…-prod/releases` (the nonprod Cloud Run and VM may pull from it);
2. deploys staging from those digests;
3. runs smoke tests and the canary on staging;
4. promotes the same digests to production by updating `production.json` and deploying only the changed entries.

- `web` is built once as a tarball in the releases bucket.
- Each deploy unpacks the hashed assets of the **last 3 releases** with it (runbook rule 4) and writes the environment's `config.json`.

### 9. IaC: OpenTofu

**Chosen: OpenTofu, with the GCS backend and state encryption.**

- **Same HCL and provider as Terraform.** It uses the same `hashicorp/google` provider, so every Terraform example and the agents' Terraform knowledge apply. HashiCorp's Terraform MCP server can still serve provider docs (task-9).
- **Open license** (MPL-2.0) under the Linux Foundation, so no relicensing risk. Terraform's BSL would allow our use, but its licensor changed hands in 2025.
- **State encryption is built in.** Terraform has none.
- **GCS backend with native locking**, at $0.

Rejected:

- **Pulumi:** our language, but a smaller body of examples for agents, and a vendor service unless self-managed.
- **Terraform:** a fine runner-up if a tool ever needs it.
- **Infrastructure Manager:** runs on Cloud Build.

Layout (written in task-12):

```
infra/
  bootstrap/          # applied once by the owner from their PC: projects, billing link, budget alert,
                      # state bucket, workload identity pool and provider, deploy service accounts
  modules/            # room-standard, room-realtime, web, store, releases, registry
  envs/nonprod/       # staging + previews
  envs/prod/
```

- **`bootstrap/`** needs the owner's own credentials once, because CI cannot create its own identity.
- **Everything else** runs in CI: `tofu plan` on PRs (read-only), `tofu apply` in `release.yml`.

### 10. Workload identity federation in IaC (`infra/bootstrap`, applied in task-12)

- **Pool** `github` in the prod project. **Provider** `github-actions`:
  - `issuer_uri = "https://token.actions.githubusercontent.com"`;
  - `attribute_condition = "assertion.repository_id == '1485001503' && assertion.repository_owner_id == '37348551'"` (ADR-0008).
- **Attribute mapping:**
  - `google.subject = assertion.sub`;
  - `attribute.ref = assertion.ref`;
  - `attribute.event_name = assertion.event_name`;
  - `attribute.workflow_ref = assertion.job_workflow_ref`;
  - `attribute.deploy_role`, derived with a CEL conditional:
    - `release` when `assertion.job_workflow_ref == 'AndriiZakopets/pet-game/.github/workflows/release.yml@refs/heads/main'` (that value already pins `refs/heads/main`);
    - `preview` when `assertion.event_name == 'pull_request'`;
    - otherwise `none`.

    One derived attribute lets an IAM binding match "release.yml on main", which a single raw claim cannot express. The CEL form is unverified; task-12 checks it.
- **Two deploy service accounts**, each impersonable only by its `principalSet://…/attribute.deploy_role/<role>`:
  - **`deploy-preview`** (in nonprod):
    - deploy rights on `room-standard` there; act as its runtime service account;
    - write to the `previews` repository; Firebase Hosting channels;
    - write `manifests/pr-*`;
    - read-only viewer on both projects and read on the state bucket, for `tofu plan`.
  - **`deploy-release`** (in prod), with deploy rights in both projects: Cloud Run, the VM, Firebase Hosting, the releases repository and bucket, and `tofu apply`.
    - It is effectively an admin of both projects, so it is reachable only from `release.yml` on `main`.
- **Service-account impersonation for every deploy step**, not direct federation, for these reasons:
  - Cloud Run does not support direct federation;
  - Firebase Hosting is undocumented for it;
  - one mechanism is simpler.

  Direct federation stays allowed where a step needs nothing else. This narrows ADR-0008's "direct where possible" with a reason; it does not change its decision.
- **No keys anywhere.** The provider name and the service-account emails are repository variables (ADR-0008).

## Cost model

Assumptions:

- **Usage levels.**
  - **Idle:** nobody plays.
  - **1 room, 2 h/day:** 60 room-hours a month.
  - **5 concurrent rooms at the evening peak:** 2 h every evening, 300 room-hours. An upper bound; VISION expects "a handful of concurrent rooms".
- **The realtime VM** runs 2 h + 15 idle minutes = 2.25 h a day = 67.5 h a month in both busy scenarios.
- **Cloud Run** is billed while sockets are open, plus a 15-minute tail:
  - realtime rooms hold sockets there only in the lobby (about 10 minutes), so about 12 instance-hours a month;
  - event-driven rooms hold them all evening, so 67.5 h. Five rooms share one instance.
- **Egress at 256/256 with full snapshots** (task-14) is the upper bound:
  - 1.7 GB per 8-player room-hour, about 0.43 GB at 4 players, 0.11 GB at 2;
  - full snapshots grow with the square of the player count.

  ADR-0005's delta snapshots lower it by an amount not yet measured.
- **Fixed items:** a 10 GB standard disk ($0.48), about 1 GB of images ($0.05–0.10), and a few cents of Cloud Storage. Firebase Hosting and Firestore stay at $0.

**Warsaw (`europe-central2`), Standard-tier egress on the VM**, $/month:

| Item | Idle | 1 room 2 h/day, realtime, 8 players | 1 room 2 h/day, event-driven | 5 rooms at peak, realtime, 4 players | 5 rooms at peak, realtime, 8 players |
|---|---|---|---|---|---|
| Cloud Run (free tier $5.22 applied) | 0 | 0 (12 h ≈ $0.99) | 0.32 (67.5 h ≈ $5.54) | 0 | 0 |
| VM compute | 0 | 3.45 (t2d-standard-1) | — | 5.47 (e2-standard-2) | 5.47 |
| VM IP while running | 0 | 0.34 | — | 0.34 | 0.34 |
| VM disk | 0.48 | 0.48 | 0.48 (if the VM exists) | 0.48 | 0.48 |
| Egress | 0 | 0 (102 GB < 200 GB free) | ≈ 0 | 0 (129 GB) | 26.35 (510 GB) |
| Firestore, Hosting | 0 | 0 | 0 | 0 | 0 |
| Images, buckets | ≈ 0.1 | ≈ 0.1 | ≈ 0.1 | ≈ 0.1 | ≈ 0.1 |
| **Total** | **≈ 0.6** | **≈ 4.4** | **≈ 0.9** | **≈ 6.4** | **≈ 32.8** |

- **With Premium-tier egress** ($0.12/GiB, no free allowance), egress alone costs:

  | Scenario | Egress |
  |---|---|
  | 1 room 2 h/day, 8 players | $12.24 |
  | 5 rooms at peak, 4 players | $15.48 |
  | 5 rooms at peak, 8 players | $61.20 |

  **Standard tier is what makes the realtime pool fit.**
- **The 8-player peak column busts the budget only with full snapshots.**
  - Delta snapshots that halve egress bring it to about $11.
  - A 4× cut brings it to $6.4.
  - Measuring the delta codec's real egress is part of building `sync-realtime` (task-12), and cost alerts are task-10's.
- **Belgium (`europe-west1`)** is cheaper per hour (Cloud Run Tier 1; VMs about 9% cheaper):

  | Scenario | Warsaw | Belgium |
  |---|---|---|
  | 1 room 2 h/day, realtime, 8 players | ≈ $4.4 | ≈ $4.1 |
  | 5 rooms at peak, realtime, 4 players | ≈ $6.4 | ≈ $5.9 |
  | Idle | ≈ $0.6 | ≈ $0.6 |

  The event-driven case drops to $0, because 67.5 h fits the free tier there. That saves less than $1 a month for 5 ms more round trip. **Warsaw stays.**
- **Previews and staging** add Cloud Run minutes, which share the same free tier, and VM minutes only while someone plays them. Expect under $1 a month.

## What the spike must confirm (task-20)

Each item, if refuted, changes ADR-0007:

1. **Old-revision sockets survive a deploy.** A bot's WebSocket on revision N stays open after N+1 takes the traffic, and N stays reachable at its tag URL.
2. **One instance per revision.** `max-instances = 1` holds in practice; any second instance is counted.
3. **Drain and hand-off on Cloud Run.** A room migrates from N to N+1 through the room record, and the bots resume.
4. **Idle billing.** How long an instance is billed after the last socket closes.
5. **The 60-minute cut** is absorbed by resume.
6. **VM start.** Time from start call to a healthy server, which sets the Starting timeout. Suspend/resume is tried too.
7. **Two builds on the VM** side by side, with migration at a safe point; WebRTC inside the container.
8. **TLS:** ~~by Let's Encrypt IP certificate~~ by a hostname on the owner's domain (owner, 2026-12-05): the A record update at boot and the certificate kept on disk.
9. **CPU of one 8-bot room** on the candidate machine type.
10. **Standard against Premium tier:** the round trip from the owner's PC.

## Spike results (task-20)

Measured on 2026-12-05 (UTC) in a temporary project (`deploy-spike-e881db`, Warsaw) with `prototypes/deploy-spike/` (deleted by #141 when the real supervisor replaced it; [last commit that had it](https://github.com/AndriiZakopets/pet-game/tree/7cfb7db0d91bc418af97ffe984ae2b7da8fc2072/prototypes/deploy-spike/)). Raw bot logs and command output are summarised here; the bots log one JSON line per event.

| # | Item | Result |
|---|---|---|
| 1 | Old-revision sockets survive a deploy | **Confirmed.** Two bots stayed on b-1 for 60 s after b-2 was deployed and took 100% of the main URL's traffic: 0 disconnects, 0 seq gaps. b-1 stayed reachable at its tag URL. A second bot resolved the old room's code through the record (asking the main URL, served by b-2) and joined it on b-1. |
| 2 | One instance per revision | **Confirmed.** Cloud Monitoring `container/instance_count`: at most 1 instance per revision in every minute of the run. No `join-retry` (second instance) was logged. |
| 3 | Drain and hand-off on Cloud Run | **Confirmed.** After the manifest write, all 4 rooms on b-1 migrated to b-2 at their next safe point. Bots were away **330–389 ms** with a **seq gap of 0**. A room created after the write landed on b-2. Drain began about 6 s after the write (5 s poll, 5 s safe points). |
| 4 | Idle billing | **20–30 s**, not 15 min. `container/billable_instance_time` stopped about 30 s after the last socket closed on b-1, and about 20 s after the last one on b-2 (1-minute resolution). The idle instance stayed up unbilled (request-based billing). The cost model's 15-minute tail is pessimistic. |
| 5 | The 60-minute cut | **Absorbed by resume.** Both long-running bots on b-2 were cut exactly 60 min after they connected (WebSocket close 1006). They resolved the room through the record and rejoined the same room on the same instance after **771–915 ms**, missing 7–9 states (10 Hz). A realtime room never meets this limit, because it lives on the VM. |
| 6 | VM start | **42.6–46.4 s** from the start call to a healthy room server over 8 starts (median 43.2 s). The `start` call itself returns after 8.7–10.4 s. Breakdown of one boot: the startup script begins at 20–26 s of uptime, Caddy is up at 28–33 s, the room container answers 1 s later (image cached on the disk). Suspend/resume was not tried: a stopped VM already starts in under a minute, and a suspended one bills its memory. **Starting timeout: 90 s.** |
| 7 | Two builds on the VM | **Confirmed.** With a bot in a room on build 1, build 2 started as `candidate` next to it (0.6 s, image cached). A second bot joined the old room on build 1 through the record. On promotion the room migrated at its safe point: bots away **146–147 ms**, **seq gap 0**. A new room landed on build 2; the supervisor removed the drained, empty build-1 container. Rooms used WebSocket; WebRTC inside a container was checked in item 9. On the VM the drain began 23 s after the manifest write (5 s poll; cause not investigated). |
| 8 | TLS through the owner's domain | **Confirmed.** The owner delegated `spike.game.snailz3.com` from Cloudflare to a Cloud DNS zone (4 NS records). At boot the VM upserted `rt.spike.game.snailz3.com` → its ephemeral IP (at 27 s of uptime). Caddy 2.10.2 got a Let's Encrypt certificate by `http-01` about 6 s after it started (first boot only), then kept it on the disk (90 days). With the cached certificate, `https://…/b/2/health` answered **43.9–46.1 s** after the start call over 3 starts: **TLS adds no time**. Google's resolver (8.8.8.8) returned the new IP 43.5–44.9 s after the start call when the IP changed. The first measurement (289 s) only reflects the PC's resolver caching an earlier NXDOMAIN, not the VM. A Node bot over `wss://` and a browser page served over HTTPS (Cloud Run's URL) both created a room and joined it over `wss://`. |
| 9 | CPU of one 8-player room | **About 21–22% of one core** on t2d-standard-1: the task-14 netcode server at 256 Hz with snapshots every tick, 8 headless clients over **WebRTC DataChannel from a container** (`--network host`, `node-datachannel` runs in `node:24-bookworm-slim`), 120 s, 122 MB RSS. One t2d-standard-1 holds about 4 such rooms; task-16's trigger is not hit. |
| 10 | Standard against Premium tier | **Standard is 4× faster for the owner.** From the owner's PC (Ukraine): Standard tier **9 ms** ping (min 9, max 10, 30 packets), the netcode client measured a 9.7 ms median round trip; Premium tier **39 ms** (the same 39 ms task-14 measured), 39.4 ms in the client. `tracert`: on Standard the path enters Google's edge right after the owner's ISP and reaches the VM in 9 ms; on Premium the first hop after the ISP is already 9 ms away and the VM another 30 ms further, so Premium's ingress point is not near Warsaw for this ISP. |

**Other findings**

- **`/healthz` is reserved on Cloud Run.** Google's front end answers it with its own 404, so the room server's health path is `/health` (the VM accepts both).
- **Tag URLs.** gcloud prints the legacy form (`b-1---room-standard-<hash>-lm.a.run.app`), but the deterministic form `https://b-<build>---room-standard-<project number>.europe-central2.run.app` serves the same revision, so a revision can know its own URL before it is deployed.
- **Order of a standard-pool release.** A revision that is not the manifest's build refuses new rooms and redirects them to the manifest's build (the `candidate` rule). If the main URL's traffic moves before the manifest, new rooms are briefly redirected back to the old build and migrate with it a moment later. Release order: deploy dark → write the manifest → move the traffic, as ADR-0007 has it.
- **The VM's ephemeral IP changes on most starts** (two addresses alternated over 8 starts), so the realtime pool's URL must be a hostname (item 8) or be re-read after each start.
- **The idle stop works.** With no clients for 15 minutes, the supervisor powered the VM off (`compute.instances.guestTerminate` at 22:36:49, about 15 min after the last test traffic).
- **Docker on COS.** Credentials for Artifact Registry come from `docker-credential-gcr` with a writable `HOME`; containers reach the metadata server for tokens without extra setup.

## Open questions for the owner

1. **TLS for the realtime VM.**
   - **Recommended:** a free Let's Encrypt IP certificate fetched at each boot, verified in task-20.
   - **Alternative:** buy a domain (about $1/month plus $0.20 for Cloud DNS), useful later for the site's own address too.
2. **Standard-tier networking on the VM.** It gives 200 GiB of free egress a month, which keeps realtime play inside the budget, but traffic uses the public internet from near Warsaw. Recommended: yes, with task-20 comparing the round trip.
3. **Two projects** (nonprod for staging and previews, prod for production and the identity pool): agree?
4. **Region:** stay in Warsaw (recommended), or Belgium for under $1 a month in savings and +5 ms?
5. **Accept the direction of ADR-0007 for task-20 to test?** It is accepted only after the spike, as you decided.

**Owner's answers (2026-12-05):** 1 — a domain the owner already has; 2 — pending, explained again; 3 — yes, with nonprod kept cheap (left in place, about $0.5 a month idle); 4 — Warsaw; 5 — pending (2026-12-06: Standard tier confirmed; ADR-0007 accepted after task-20). Costs stay as modelled; the tick rate or snapshot size may be lowered later if realtime play gets expensive.

## Sources

All accessed 2026-12-05. `cloud.google.com/…/docs` pages redirect to `docs.cloud.google.com`.

- [run-pricing]: Cloud Run pricing (regional tables embedded in the page): https://cloud.google.com/run/pricing
- [websockets]: Cloud Run, using WebSockets: https://docs.cloud.google.com/run/docs/triggering/websockets
- [timeout]: Cloud Run, request timeout: https://docs.cloud.google.com/run/docs/configuring/request-timeout
- [concurrency]: Cloud Run, concurrency: https://docs.cloud.google.com/run/docs/about-concurrency
- [billing-settings]: Cloud Run, billing settings: https://docs.cloud.google.com/run/docs/configuring/billing-settings
- [autoscaling]: Cloud Run, instance autoscaling: https://docs.cloud.google.com/run/docs/about-instance-autoscaling
- [affinity]: Cloud Run, session affinity: https://docs.cloud.google.com/run/docs/configuring/session-affinity
- [max-instances]: Cloud Run, maximum instances: https://docs.cloud.google.com/run/docs/configuring/max-instances
- [manual-scaling]: Cloud Run, manual scaling: https://docs.cloud.google.com/run/docs/configuring/services/manual-scaling
- [rollouts]: Cloud Run, rollouts, rollbacks and traffic migration: https://docs.cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration
- [run-deploy]: `gcloud run deploy`: https://docs.cloud.google.com/sdk/gcloud/reference/run/deploy
- [run-quotas]: Cloud Run quotas and limits: https://docs.cloud.google.com/run/quotas
- [old-revision]: community thread on old-revision shutdown: https://discuss.google.dev/t/cloud-run-immediate-shut-down-of-old-revision-after-update/124442
- [contract]: Cloud Run container runtime contract: https://docs.cloud.google.com/run/docs/container-contract
- [ambient]: Cloud Run, ambient networking: https://docs.cloud.google.com/run/docs/configuring/ambient-networking
- [vpc-pricing]: Network pricing (Premium and Standard tier egress, IP addresses): https://cloud.google.com/vpc/network-pricing
- [network-tiers]: Network Service Tiers overview: https://docs.cloud.google.com/network-tiers/docs/overview
- [gce-skus]: Cloud Billing Catalog API / Google Cloud SKUs (Compute Engine, network, disk SKUs for Warsaw and Belgium): https://cloud.google.com/skus
- [spot]: Spot VMs: https://docs.cloud.google.com/compute/docs/instances/spot
- [general-purpose]: General-purpose machine family (E2 shared-core bursting): https://docs.cloud.google.com/compute/docs/general-purpose-machines
- [stop-start]: Stop and start a VM: https://docs.cloud.google.com/compute/docs/instances/stop-start-instance
- [suspend]: Suspend and resume a VM: https://docs.cloud.google.com/compute/docs/instances/suspend-resume-instance
- [free]: Google Cloud free tier: https://docs.cloud.google.com/free/docs/free-cloud-features
- [containers-deprecated]: Deploying containers on VMs (deprecation, migration): https://docs.cloud.google.com/compute/docs/containers/deploying-containers
- [cos]: Container-Optimized OS, running containers and support policy: https://docs.cloud.google.com/container-optimized-os/docs/how-to/run-container-instance, https://docs.cloud.google.com/container-optimized-os/docs/resources/support-policy
- [mig]: Managed instance groups and rolling updates: https://docs.cloud.google.com/compute/docs/instance-groups, https://docs.cloud.google.com/compute/docs/instance-groups/rolling-out-updates-to-managed-instance-groups
- [firewall-pricing]: Firewall pricing: https://cloud.google.com/firewall/pricing
- [gke-pricing]: GKE pricing: https://cloud.google.com/kubernetes-engine/pricing
- [autopilot-requests]: Autopilot resource requests: https://docs.cloud.google.com/kubernetes-engine/docs/concepts/autopilot-resource-requests
- [agones-autopilot]: Agones on GKE Autopilot: https://docs.cloud.google.com/kubernetes-engine/docs/how-to/agones-support, https://agones.dev/site/docs/installation/creating-cluster/gke/
- [agones-fleet]: Agones fleet updates: https://agones.dev/site/docs/guides/fleet-updates/
- [gaming-api]: Cloud Gaming API reference (deprecated): https://docs.cloud.google.com/dotnet/docs/reference/Google.Cloud.Gaming.V1/latest
- [fb-pricing]: Firebase Hosting usage, quotas and pricing: https://firebase.google.com/docs/hosting/usage-quotas-pricing, https://firebase.google.com/pricing
- [fb-preview]: Firebase Hosting preview channels: https://firebase.google.com/docs/hosting/test-preview-deploy
- [fb-manage]: Manage Hosting releases and channels: https://firebase.google.com/docs/hosting/manage-hosting-resources
- [fb-domain]: Firebase Hosting custom domains: https://firebase.google.com/docs/hosting/custom-domain
- [fb-run]: Firebase Hosting with Cloud Run: https://firebase.google.com/docs/hosting/cloud-run, https://docs.cloud.google.com/run/docs/integrate/firebase-hosting
- [fb-apphosting]: Firebase App Hosting vs Hosting: https://firebase.google.com/docs/app-hosting/product-comparison
- [fb-cli]: Firebase CLI (CI authentication): https://firebase.google.com/docs/cli
- [cdn-overview]: Cloud CDN overview: https://docs.cloud.google.com/cdn/docs/overview
- [lb-pricing]: Load balancing pricing: https://cloud.google.com/load-balancing/pricing
- [cdn-pricing]: Cloud CDN pricing: https://cloud.google.com/cdn/pricing
- [gcs-static]: Hosting a static website on Cloud Storage: https://docs.cloud.google.com/storage/docs/hosting-static-website
- [fs-pricing]: Firestore pricing: https://cloud.google.com/firestore/pricing
- [fs-quotas]: Firestore quotas (free tier): https://firebase.google.com/docs/firestore/quotas
- [fs-locations]: Firestore locations: https://docs.cloud.google.com/firestore/docs/locations
- [fs-ttl]: Firestore TTL policies: https://docs.cloud.google.com/firestore/docs/ttl
- [fs-precondition]: Firestore REST `Precondition`: https://docs.cloud.google.com/firestore/docs/reference/rest/v1/Precondition
- [fs-transactions]: Firestore transactions and contention: https://docs.cloud.google.com/firestore/docs/manage-data/transactions, https://docs.cloud.google.com/firestore/docs/transaction-data-contention
- [memorystore-redis]: Memorystore for Redis pricing: https://cloud.google.com/memorystore/docs/redis/pricing
- [memorystore-valkey]: Memorystore for Valkey pricing: https://cloud.google.com/memorystore/docs/valkey/pricing
- [sql-pricing]: Cloud SQL pricing: https://cloud.google.com/sql/pricing
- [bigtable-pricing]: Bigtable pricing: https://cloud.google.com/bigtable/pricing
- [ar-pricing]: Artifact Registry pricing: https://cloud.google.com/artifact-registry/pricing
- [ar-cleanup]: Artifact Registry cleanup policies: https://docs.cloud.google.com/artifact-registry/docs/repositories/cleanup-policy
- [ar-create]: Artifact Registry, creating repositories (immutable tags): https://docs.cloud.google.com/artifact-registry/docs/repositories/create-repos
- [gcs-versioning]: Cloud Storage object versioning: https://docs.cloud.google.com/storage/docs/object-versioning
- [gcs-preconditions]: Cloud Storage request preconditions: https://docs.cloud.google.com/storage/docs/request-preconditions
- [gcs-pricing]: Cloud Storage pricing: https://cloud.google.com/storage/pricing
- [wif-supported]: Workload identity federation, supported products and limitations: https://docs.cloud.google.com/iam/docs/federated-identity-supported-services
- [gha-auth]: google-github-actions/auth: https://github.com/google-github-actions/auth
- [tf-wif]: `google_iam_workload_identity_pool_provider`: https://github.com/hashicorp/terraform-provider-google/blob/main/website/docs/r/iam_workload_identity_pool_provider.html.markdown
- [principals]: IAM principal identifiers: https://docs.cloud.google.com/iam/docs/principal-identifiers
- [tf-releases]: Terraform releases: https://api.github.com/repos/hashicorp/terraform/releases
- [tf-license]: Terraform license: https://github.com/hashicorp/terraform/blob/main/LICENSE
- [ibm]: IBM completes acquisition of HashiCorp (2025-02-27): https://newsroom.ibm.com/2025-02-27-ibm-completes-acquisition-of-hashicorp,-creates-comprehensive,-end-to-end-hybrid-cloud-platform
- [tf-google]: terraform-provider-google releases: https://api.github.com/repos/hashicorp/terraform-provider-google/releases
- [tf-gcs]: Terraform GCS backend: https://developer.hashicorp.com/terraform/language/backend/gcs
- [tf-mcp]: HashiCorp Terraform MCP server: https://github.com/hashicorp/terraform-mcp-server
- [tofu-releases]: OpenTofu releases: https://api.github.com/repos/opentofu/opentofu/releases
- [lf-tofu]: Linux Foundation, announcing OpenTofu: https://www.linuxfoundation.org/press/announcing-opentofu
- [cncf-tofu]: CNCF, OpenTofu: https://www.cncf.io/projects/opentofu/
- [tofu-google]: OpenTofu registry, `hashicorp/google` versions: https://registry.opentofu.org/v1/providers/hashicorp/google/versions
- [tofu-gcs]: OpenTofu GCS backend: https://opentofu.org/docs/language/settings/backends/gcs/
- [tofu-encryption]: OpenTofu state encryption: https://opentofu.org/docs/language/state/encryption/
- [tofu-mcp]: OpenTofu MCP server: https://github.com/opentofu/opentofu-mcp-server
- [pulumi-repo]: Pulumi repository: https://api.github.com/repos/pulumi/pulumi
- [pulumi-native]: Pulumi google-native: https://www.pulumi.com/registry/packages/google-native/
- [pulumi-diy]: Pulumi self-managed backends: https://www.pulumi.com/docs/iac/operations/stack-management/using-a-diy-backend/
- [pulumi-mcp]: Pulumi MCP server: https://www.pulumi.com/docs/ai/mcp-server/
- [infra-manager]: Infrastructure Manager overview and Terraform versions: https://docs.cloud.google.com/infrastructure-manager/docs/overview, https://docs.cloud.google.com/infrastructure-manager/docs/terraform-version-deprecation
- [wn-warsaw]: WonderNetwork, Kyiv–Warsaw pings: https://wondernetwork.com/pings/Kyiv/Warsaw
- [wn-brussels]: WonderNetwork, Kyiv–Brussels pings: https://wondernetwork.com/pings/Kyiv/Brussels
- [gcping]: gcping repository (service discontinued): https://github.com/GoogleCloudPlatform/gcping
- [le-ip]: Let's Encrypt, 6-day and IP address certificates generally available (2026-01-15): https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability.html
- [caddy-ip]: Caddy issue on IP identifiers: https://github.com/caddyserver/caddy/issues/7399
