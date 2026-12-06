# 010: Observability, security hardening and cost guards

- Task: [task-10](../../backlog/completed/task-10-observability-security-cost.md)
- Date: 2026-12-06
- Outcome: [ADR-0013](../adr/0013-observability-security-cost.md) **Accepted** (2026-12-06). The owner kept the kill switch, set C = $10 (Claude Pro monthly), and excluded the domain renewal from the budget (`snailz3.com` is the owner's personal domain), so G = C − GitHub spend = $10. The figures below use those values; the owner's answers are under "Open questions for the owner".

## Question

How do we see problems, contain abuse, and make sure the cloud bill never pushes the total past the budget? The task asks for six things:

1. Logging, metrics, tracing and error tracking, with free-tier limits.
2. Budget alerts at 50/90/100 % and a hard-stop mechanism, with its effect on live rooms.
3. Abuse protection: where rate limits sit and what they are; Cloud Armor or a cheaper alternative, with costs.
4. Domain, DNS and TLS options with costs.
5. Privacy: analytics without a consent banner if possible; what the privacy page must say.
6. The follow-ups that ADR-0007 and ADR-0008 left for this task (listed in the task Notes).

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| ≤ $30/month in total, AI subscription included; infrastructure ≈ $0–10 | VISION | The infrastructure ceiling is **C = $30 − the AI subscription** (**C = $10** with Claude Pro billed monthly at $20, owner 2026-12-06). Part of C could be paid outside Google Cloud (GitHub, if the owner ever buys Pro), so the Google Cloud budget is **G = C − GitHub spend** (**G = $10** today). The domain is the owner's personal one and not a project cost. |
| Google Cloud is the only hosting platform; "monitoring in one place" | ADR-0016 | Third-party SaaS for monitoring, error tracking or analytics would need the owner to amend ADR-0016. |
| Runtime: Firebase Hosting, Cloud Run `room-standard` (max 1 instance per revision), one on-demand VM `room-realtime` per project, Firestore, two projects (`…-nonprod`, `…-prod`) under one billing account | ADR-0007 | Guards and metrics are per project; free tiers are partly per billing account (shared by both projects). |
| Releases never drop a game in progress | `live-compatibility.md` | A cost guard should stop **new** rooms, not running ones, wherever possible. |
| Server authority; inbound messages schema-validated, size- and rate-limited; logs carry `playerId`, never `identityToken`, no IPs beyond abuse needs, short retention | `security-privacy.md` | Rate limiting lives in the room-server shell. IPs stay in memory. |
| Room codes: 6 characters from a 31-character alphabet (≈ 29.7 bits), not reissued within 24 h, rate-limited joins | ADR-0017 | Join limits must make enumeration pointless. |
| Structured JSON logs with `roomId`, `playerId`, `build`, `env`; key metrics: active rooms, players, tick duration, message rate, reconnects, client RTT | `engineering.md` → Observability | This report picks where they go and what they cost. |
| Egress ≤ 0.5 GB per 8-player room-hour; Standard tier gives 200 GiB a month free per account | `engineering.md` → Netcode, ADR-0007 | Egress is the largest variable cost, so it gets its own guard. |
| Production changes only through CI/CD; agents never create cloud resources | AGENTS.md | Everything here is an owner action or a Phase B (task-12) task. |

## Facts

All accessed **2026-12-06**. Google's pricing pages render their tables with JavaScript; the figures were read from the HTML they serve (the same method as research 003). Source keys refer to "Sources".

### Observability prices [obs-pricing]

- **Cloud Logging:** $0.50/GiB streamed into log buckets, including up to 30 days of storage; "First **50 GiB/project/month**" free. Retention beyond 30 days: $0.01/GiB-month. The `_Required` bucket (audit logs, 400 days) is free. The `_Default` sink can be changed or disabled. "Logging doesn't charge for routing logs."
- **Exclusion filters** apply "after log entries are received by the Logging API"; an excluded entry "isn't routed" [log-routing]. Since storage is billed per bucket an entry is written to [obs-pricing], an excluded entry should cost nothing — **unverified** (the pricing page does not say it in one sentence).
- **Cloud Monitoring:**
  - "Metric data from Google Cloud and Knative isn't chargeable": Cloud Run, Compute Engine and Firestore system metrics are free.
  - Custom and user-defined log-based metrics: $0.2580/MiB after the "first **150 MiB per billing account**". A scalar point counts as **8 bytes**, a distribution point as 80 bytes.
  - Uptime checks: 1 million executions per project free, then $0.30/1,000.
  - Read API: first 1 million time series returned per billing account free; console reads are free.
  - **Alerting policies are free today.** "Starting no sooner than **September 1, 2027**": **$0.35 per month for each metric reference** in an alerting policy, plus $0.50 per million points returned by the condition queries. Notice is sent 90 and 30 days ahead.
- **Cloud Trace:** first 2.5 million spans per billing account free, then $0.20/million. Traces auto-generated by Cloud Run "are non-chargeable".
- **Error Reporting:** "There are no charges for using Error Reporting", only the Cloud Logging cost of the entries [obs-pricing]. An error is a log entry with a stack trace, or a `jsonPayload` with `@type: …ReportedErrorEvent` and a `message`; supported resources include `cloud_run_revision` and `global` [er-format]. Browser reporting is not documented; the API-key path is the `report` method [er-format].

**What 150 MiB of custom metrics buys.** One scalar series at a 60 s interval writes 43,200 points a month = 0.33 MiB. 150 MiB holds about **450 such series** for the whole billing account. The engineering standard's six key metrics, with labels `env × pool × build` (about 2 × 2 × 3) are about 72 series ≈ 24 MiB. Tick duration as a distribution (80 B) for 4 series adds ≈ 13 MiB. Fits with room to spare.

### Budgets and caps [budgets], [notify], [disable-billing], [spend-caps], [modify-project]

- **Alerts-only budgets do not cap spending.** Default thresholds 50 %, 90 %, 100 % of actual spend; each rule can use actual or forecasted spend. A budget can be scoped to the billing account, or to projects. Email goes out when a threshold is met.
- **Programmatic notifications** go to a Pub/Sub topic "multiple times per day", even with no usage, at least once (duplicates and out-of-order are possible). Fields: `costAmount`, `budgetAmount`, `alertThresholdExceeded`, `forecastThresholdExceeded`, `costIntervalStart`, `currencyCode`.
- **Lag:** "there is a delay between your use of Google Cloud resources, and the usage costs reporting to Cloud Billing"; the first notification can take several hours.
- **Disable billing with notifications** (Google's own example): a function receives the Pub/Sub message and detaches billing when `costAmount > budgetAmount`. The example grants the function `roles/billing.admin` on the billing account. Google warns:
  - "When you disable billing on a project, you terminate all Google Cloud services in the project, **including Free Tier services**."
  - "Resources might be irretrievably deleted."
  - "Following the steps in this example doesn't guarantee that you won't spend more than your budget."
  - Re-enabling billing: "it might take up to 24 hours for the resources to start up again".
- **Spend-cap budgets** (new): when the cap is reached, "usage of your specified services is automatically paused for the remainder of the budget period". Only new usage is blocked; in-flight requests finish; "resources or data aren't deleted". Supported services: Gemini API, Vertex AI, **Cloud Run** and Cloud Run functions. One project and one service per budget, monthly only. Enforcement uses estimated costs and is "not instant"; set the target "slightly below your absolute limit". Compute Engine and Firestore are not supported. The launch stage is not stated on the page (**unverified**: GA or Preview).

### Edge protection and Cloud Armor [armor-pricing], [lb-pricing], [armor-rl], [run-security], [app-check]

- **Built in, free:** for `run.app`, the Google Front End "terminates TLS connections and applies protections against DoS attacks" [run-security]. Firebase Hosting is served from the same kind of global front end (**unverified** for its DoS wording).
- **Cloud Armor attaches to load balancers only** ("enforced on load balancers at the network edge") [armor-rl], [run-security].
- **Cloud Armor Standard:** security policy $0.006849/h ≈ **$5.00/month**; each rule $0.001370/h ≈ **$1.00/month**; requests $0.75 per million (global policies). **Enterprise Paygo:** $0.274/h ≈ **$200/month** [armor-pricing].
- **Global external Application Load Balancer:** first 5 forwarding rules $0.025/h ≈ **$18.25/month**, plus data processing [lb-pricing].
- **Rate-limiting rules:** throttle or rate-based ban (60–3,600 s); keys include IP, header, cookie, path, region, JA4 [armor-rl].
- **Firebase App Check** can protect "your own self-hosted backend"; with reCAPTCHA Enterprise "no-cost for 10,000 assessments each month" [app-check].
- **Cloudflare's proxy** supports "proxied WebSocket connections without additional configuration" [cf-ws]. The proxy carries only HTTP(S), not the VM's UDP range (**unverified** for the Free plan; Cloudflare's UDP proxying is a paid product).

### Domain, DNS, TLS [dns-pricing], [fb-domain], [fb-pricing], [run-domains], [cf-registrar]

- **Cloud DNS:** a managed zone $0.000274/h ≈ **$0.20/month** (first 25); queries $0.40 per million [dns-pricing].
- **Firebase Hosting:** "Custom domain & SSL" is included on both plans [fb-pricing]; it "provisions an SSL certificate for each of your domains" and renews it automatically [fb-domain]. Limits: one Hosting site per custom domain, 20 subdomains per apex. Free hosting allowance: 10 GB storage, **360 MB/day** transfer, then $0.026/GB storage and $0.15/GB transfer [fb-pricing]. Default `*.web.app` / `*.firebaseapp.com` names are free.
- **Cloud Run domain mapping** is "Limited availability and Preview", "not recommended for production", and **`europe-central2` is not on its region list** [run-domains]. Alternatives: a load balancer (recommended by Google) or Firebase Hosting rewrites.
- **Domain renewal** (not a project cost after the owner's decision, kept for reference): Cloudflare Registrar charges registry cost with no markup [cf-registrar]; a third-party tracker lists `.com` at **$10.46/year** ≈ $0.87/month (2026-12-05) [cf-price]. Where `snailz3.com` is registered is **unverified** (ADR-0007 says only that its DNS is at Cloudflare).
- **Let's Encrypt:** the realtime VM gets a 90-day certificate by `http-01` and keeps it on disk; renewal happens on a boot inside the renewal window (ADR-0007, task-20).

### Privacy law [eprivacy], [edpb-5-3], [gdpr]

- **ePrivacy Directive Art. 5(3)** (consolidated 2009 text): storing or reading information on a user's device needs consent, but this "shall not prevent any technical storage or access … as **strictly necessary** in order for the provider of an information society service explicitly requested by the subscriber or user to provide the service".
- **EDPB Guidelines 2/2023** confirm Art. 5(3) covers "similar technologies", including browser "local storage", once the information or a derivation of it is accessed through the network (§ 43). Our `identityToken` in `localStorage` is sent to the server, so Art. 5(3) applies, and the **strictly-necessary exemption** is what lets it run without consent: the player asked to join a room, and resume after a disconnect is part of that service. That reading is ours, not a legal opinion (**unverified** by a lawyer).
- **GDPR Art. 13** lists what a privacy notice must say when data is collected from the person: controller identity and contact, purposes and legal basis, legitimate interests relied on, recipients, transfers outside the EU, retention, the data-subject rights, the right to complain to a supervisory authority, and whether data is required.

### Third-party tools [sentry], [umami], [goatcounter], [gh-budgets]

- **Sentry Developer (free):** 1 user, 5k errors a month, 30-day lookback. Team: $29/month (annual $26).
- **Umami Cloud Hobby:** $0, 100k events a month, 1 site, 6-month retention, "No cookie banners required"; collection pauses at the limit. Self-hosted Umami is MIT and needs PostgreSQL (on Google Cloud that means Cloud SQL, about $9.20/month per research 003).
- **GoatCounter:** "free for reasonable public usage"; no numeric limit.
- **Plausible:** pricing page returned 404 on 2026-12-06; price **unverified** (paid only, no free plan as far as known).
- **GitHub budgets:** alerts at 75 %, 90 % and 100 % of a **dollar** budget; separate "Included usage alerts" email at **90 % and 100 %** of included usage; usage is blocked only with "Stop usage when budget limit is reached". What happens without a payment method is not on that page (ADR-0008 records that usage stops at the allowance).

## Options and analysis

### 1. Logs, metrics, traces, errors

| Option | What | Monthly cost | Fit |
|---|---|---|---|
| **A. Google Cloud Observability only** | Cloud Logging, Cloud Monitoring (system + a few custom metrics), Error Reporting, Cloud Trace auto-traces only | **$0** inside 50 GiB logs/project and 150 MiB custom metrics; alert policies $0 until 2027-09-01, then $0.35 per metric reference | One place (ADR-0016), one IAM model, one MCP server (task-9), nothing new on the privacy page |
| B. A + Sentry for errors | Sentry free for browser and server errors | $0 (5k errors, 1 user); $29 for Team | Better client-side grouping and source maps; a second vendor and data processor; needs an ADR-0016 amendment |
| C. Grafana Cloud / other SaaS observability | Logs, metrics and traces in a SaaS free tier | $0 at small volume (not researched further) | Splits monitoring across platforms; ADR-0016 amendment |
| D. Logs only | Cloud Logging, no metrics or alerts | $0 | Problems are seen only when someone looks; fails the task's goal |

**Recommendation: A.** The rules that keep it free:

- **No log line per tick or per message.** One 200-byte line per input at 256 Hz for 8 players is about 1.5 GB per room-hour: 50 GiB in about 33 room-hours. Hot paths count into metrics; dropped or invalid input is logged as a periodic summary (at most one line per connection per 10 s).
- **Cloud Run request logs:** keep only `status >= 500` and WebSocket upgrades that fail. Exclude the rest from `_Default` with an exclusion filter. They carry the client IP (`httpRequest.remoteIp`), which the security standard wants out of logs, and they are the largest automatic volume.
- **Retention: 30 days**, the free default. The privacy page states it.
- **Custom metrics** through OpenTelemetry's Cloud Monitoring exporter or log-based counters, at a 60 s interval, labels `env`, `pool`, `build`, `game` only. Never `roomId` or `playerId` as metric labels (unbounded series).
- **Error Reporting** for both sides:
  - server: structured `ERROR` lines with a stack trace (Cloud Run picks them up from stdout; the VM's containers log through Docker's `gcplogs` driver);
  - browser: the client posts errors to the standard pool's `/api/client-errors` (size-capped at 4 KB, sampled, rate-limited, no IP stored), which logs them as `ReportedErrorEvent`. Source maps stay private; stack frames point at hashed bundle names, resolved locally when needed.
  - Error Reporting emails on a new error group; this replaces most alert policies.
- **Traces:** Cloud Run's free auto-traces only. Manual spans only for HTTP API calls if a latency question comes up; never inside the tick loop.
- **Alert policies:** at most **3 metric references** in total (tick-duration p99, uptime of the web URL, uptime of `/health`), so they cost ≤ $1.05/month from 2027-09-01. Everything else goes through budget alerts (free) and Error Reporting notifications (free).

**Signals to watch** (the ADR-0007 follow-ups included):

| Signal | Source | Cost | How it alerts |
|---|---|---|---|
| Active rooms, players, tick duration, message rate, reconnects, client RTT | custom metrics | inside 150 MiB | dashboard; tick-duration p99 > 2 ms for 10 min → alert (1 reference) |
| Standard-tier egress this month | VM supervisor sums `/proc/net/dev` sent bytes per month into a Firestore counter (`ops/egress-<yyyy-mm>`), cross-checked with the free metric `compute.googleapis.com/instance/network/sent_bytes_count` | $0 | supervisor logs a `WARNING` at 50 %, 75 % (ADR-0007's revisit trigger: 150 GiB) and 90 % of its share; the egress guard (section 2) |
| Cloud Run free-tier use and billable instance time (task-20: 20–30 s after the last socket) | free metric `run.googleapis.com/container/billable_instance_time` | $0 | dashboard; per-project budget; ADR-0007's $3/month revisit trigger |
| VM hours this month | supervisor counter `ops/vm-hours-<yyyy-mm>` | $0 | warning at 80 % of the VM-hour cap (section 2) |
| Certificate renewal failure on the VM | supervisor logs `ERROR` with stack on issuance failure, and `cert_days_left` at each boot | $0 | Error Reporting email; `cert_days_left < 14` with a failed renewal is an error |
| Capacity-limit hits (the lobby's "busy" state) | log-based counter `lobby_busy_total{pool,reason}` | inside 150 MiB | dashboard, weekly look; when a cost guard (VM-hour cap, egress guard, brake) causes the "busy" state, the guard logs an `ERROR` → Error Reporting email (no alert reference) |
| Site and API up | uptime checks on the web URL and `room-standard` `/health`, every 5 min from 3 regions ≈ 26k executions/month | $0 (1 million free per project) | 2 references. Never on the VM: it is stopped most of the time. |
| Guard actions (brake on, spend cap hit, kill switch) | guard function logs `ERROR` | $0 | Error Reporting email plus budget emails |

### 2. Budget alerts and the hard stop

The danger is not ordinary use; it is a bug, abuse or a leaked credential. The guards must therefore stay silent in an ordinary busy month and act beyond it. Five kinds of guard exist, and they differ in what they do to live rooms:

| Guard | What it stops | Live rooms | Data | Lag | Cost |
|---|---|---|---|---|---|
| **Budget alerts** (billing account + per project; 50/90/100 % actual, 100 % forecast) | nothing | unaffected | kept | hours | $0 |
| **Structural caps in IaC and code** (Cloud Run max instances, one VM, room capacity, VM-hour cap, egress guard, CPU quota) | the growth itself | new rooms see "busy"; at the VM-hour cap running VM rooms get the same 30-minute wind-down | kept | none (enforced in code) | $0 |
| **Cost brake** (budget Pub/Sub → guard function sets `ops/brake` in Firestore) | new rooms in that project | get a **30-minute wind-down** (localized notice; end at the next safe point after 20 min, at 30 min at the latest); lobby shows the localized "busy" state; the VM idle-stops 15 min after its last room | kept | hours (billing lag) | $0 (Pub/Sub, Cloud Run function and Firestore inside free tiers) |
| **Cloud Run spend-cap budget** (native, per project) | new Cloud Run requests: page API calls, new sockets, resumes | standard-pool rooms keep their open sockets until they close or hit the 60-minute cut, then cannot resume; VM rooms keep playing | kept | "not instant" | $0 |
| **Kill switch** (Google's disable-billing example) | everything in the project, free tier included | **all rooms drop at once; the site goes offline** | "might be irretrievably deleted"; up to 24 h to come back | hours | $0 |

Why structural caps come first: billing data lags by hours, so anything driven by budgets can overshoot. Caps in code act at once. They also bound the worst case on their own:

- **Realtime VM hours:** the lobby-time start (ADR-0007) lets anyone who can create a realtime lobby start the VM. A script that creates one lobby every 14 minutes keeps it running all month: 730 h × $0.0511 + IP ≈ **$41**. So the standard pool keeps a **monthly VM-hour cap** (proposed: **80 h in prod**, **12 h in nonprod**) and a **lobby-only start limit** (a VM start without a started game counts double). From **cap − 0.75 h** realtime games show "busy" and running VM rooms wind down (below), both at the same moment. 80 h is about 2.7 h every evening of a 30-day month; ADR-0007's busy scenario is 67.5 h. The cap is set **below the brake point** (cost model below), so in practice the cap, not the brake, ends a heavy month.

**Wind-down deadline** (decided by agent, 2026-12-06, owner to confirm). Rooms have no maximum length (ADR-0017 closes a room only when it is empty or inactive), so "running rooms finish" alone would let one scripted room keep the VM up all month (≈ $41) after a cap or brake. Therefore, once a guard is active, every running room in the affected pool gets a **wind-down**:

- a localized notice to every member ("The game servers are pausing to stay within budget. This game ends in 30 minutes."), shown as a banner with a countdown and announced through an ARIA live region (`accessibility.md`);
- the room ends at its **next safe point after 20 minutes**, and **at 30 minutes at the latest** (Ended, with a localized "ended: server limit reached" message);
- then the VM's idle stop (15 minutes) applies, so one guard event costs at most **0.75 VM-hours ≈ $0.04** on the VM (it is one VM whatever the room count), plus at most 0.5 Cloud Run instance-hours ≈ $0.04 under the brake.

Ending a room this way is a budget stop announced in advance, not a release dropping a game: `live-compatibility.md` is about deploys, and a deploy during a wind-down still migrates the room as usual. The VM-hour cap starts both the lobby's "busy" state and the wind-down at **cap − 0.75 h** (79.25 h in prod, 11.25 h in nonprod), so no room starts inside the window, the VM is off by the cap, and the cost-model rows below already include the tail. The wind-down adds a room close cause to ADR-0017's lifecycle (forced Ended, "server limit reached", besides empty or inactive); ADR-0013 records it as an amendment.
- **Egress guard:** prod and nonprod share the account's 200 GiB. Proposed shares: prod 160 GiB, nonprod 20 GiB, 20 GiB margin for Cloud Run and lobby traffic. At its share, a VM refuses new realtime rooms ("busy"). Cloud Run egress is Premium ($0.12/GiB, no free allowance) but lobby traffic is small.
- **Cloud Run:** `max-instances = 1` per revision (ADR-0007) plus a service-level `--max` (proposed 5) bounds instance-hours; the spend cap backs it up.
- **CPU quota:** lower the project's `europe-central2` CPU quota to 4 vCPUs in prod and 2 in nonprod (quota changes are free), so a leaked deploy credential cannot start large machines (**unverified**: exact quota names to adjust; task-12 checks).
- **Logs:** no per-tick lines (section 1); a log-volume metric on `logging.googleapis.com/byte_count` would cost an alert reference, so the budget alert covers it instead.

**Cost model** (C = G = $10; the VM is ADR-0007's t2d-standard-1 at $0.0511/h + $0.005/h for its IP = **$0.0561 per VM-hour**):

| Item | Prod | Nonprod |
|---|---|---|
| Fixed: disk $0.48, images and buckets ≈ $0.10, Cloud DNS zone $0.20 (nonprod: ≈ $0.50 idle per ADR-0007's owner verdict + DNS) | $0.78 | $0.70 |
| **Reference busy month** (ADR-0007's busy scenario: 67.5 VM-hours in prod, Cloud Run event-driven rooms $0.32 after the free tier; nonprod 5 VM-hours of preview games) | 0.78 + 3.79 + 0.32 = **$4.89** | 0.70 + 0.28 = **$0.98** |
| Same month from 2027-09 (alert policies ≤ $1.05 in prod) | **$5.94** | $0.98 |
| **At the VM-hour cap** (80 h prod, 12 h nonprod), from 2027-09 | 0.78 + 4.49 + 0.32 + 1.05 = **$6.64** | 0.70 + 0.67 = **$1.37** |
| Project budget = brake point | **$7.00** | **$1.50** |

Both projects together: $5.87 in the reference busy month ($6.92 from 2027-09), $8.01 at both caps, against G = $10.

Research 003's "$6.4 busy month" is its 5-rooms scenario on an **e2-standard-2**, costed before ADR-0007 fixed the machine at t2d-standard-1 (4 rooms of 8; a fifth room sees "busy"). A bigger machine for evening peaks ($0.0811/h) would cost 80 h × $0.0861 = $6.89 on its own and push prod past its budget, so moving to one needs a lower VM-hour cap or a higher C (a revisit trigger in the ADR).

With C = $10 the margins are thin but positive: the brake fires only above the reference busy month **and** above both VM-hour caps, i.e. when something other than ordinary play is spending (Cloud Run past ≈ $0.68, about 2× its reference, egress past the free tier, a leaked credential). From 2027-09, at the VM-hour cap, Cloud Run reaches the prod brake at $0.68, **before** its own $1 spend cap, so in that case the brake, not the spend cap, is what stops it; before 2027-09 there is $7 − $5.27 = $1.73 of room for Cloud Run under the brake, so the $1 spend cap fires first. The margin between cap cost and brake is $0.36 in prod (≈ 6.4 VM-hours) and $0.13 in nonprod (≈ 2.3 VM-hours); it covers the VM-hour cap case, whose tail is already inside the cap. A brake-triggered wind-down tail (≤ $0.08 per event) lands above the brake point, so it is paid from the brakes-to-kill-switch headroom, G − $8.50 = $1.50, which both projects and billing lag share: many events fit (≤ $0.08 each). If the owner raises the caps or the AI plan or GitHub spend changes, these numbers are recomputed with the same rule: **cap cost < project budget, and the sum of project budgets < G**.

**Budgets proposed:**

| Budget | Scope | Amount | Thresholds | Action |
|---|---|---|---|---|
| `infra-total` | billing account | **G = C − GitHub spend** ($10 with C = $10) | 50 %, 90 %, 100 % actual; 100 % forecast | email; kill switch at 100 % actual |
| `prod` | prod project | $7 | 50 %, 90 % actual; **100 % → brake prod** | email; Pub/Sub → guard |
| `nonprod` | nonprod project | $1.50 | 50 %, 90 % actual; **100 % → brake nonprod** | email; Pub/Sub → guard |
| `run-cap-prod`, `run-cap-nonprod` | Cloud Run, per project | $1 and $0.50 | spend cap | native pause of new Cloud Run usage (≈ 3× the reference; from 2027-09, with the VM at its cap, the prod brake fires first, at $0.68 of Cloud Run) |
| GitHub | owner account | $0 budget with "Stop usage", or no payment method (ADR-0008) | included-usage email at 90 %, 100 % | Actions stops at the allowance |

The project budgets sum to $8.50, $0.50 under G, so both brakes fire before the kill switch can; the kill switch is reached only by spend that continues after the brakes (billing lag, or something the brake cannot stop).

The guard function is one small Cloud Run function in the prod project subscribed to the budget topic. It is idempotent (notifications repeat and arrive out of order), it logs every decision, and it never lifts a brake by itself: the owner lifts it (or it lifts at the start of the next budget month, if the owner prefers; open question 4). Its identity needs Firestore write in both projects, and for the kill switch the permission to detach billing. Google's example uses `roles/billing.admin`; a narrower role is preferred (**unverified**: whether `roles/billing.projectManager` on the projects alone can unlink billing; task-12 tests it with `SIMULATE_DEACTIVATION`).

**Brake vs. kill switch, and live rooms.** The brake is the main stop: it ends games only after an announced 30-minute wind-down, never abruptly, and nothing is deleted. The kill switch is the backstop for spend the brake cannot stop (a leaked credential creating resources, a runaway outside the room servers). Firing it drops every room and may delete Firestore data, disks, images and the IaC state bucket, so it is placed where reaching it means something is already badly wrong: brakes at the project budgets ($7 + $1.50), kill at G ($10). The reference busy month is $5.87 ($6.92 from 2027-09), so the kill switch needs about $3–4 of spend beyond an ordinary busy month, at least $1.50 of it after both brakes. The owner kept it (2026-12-06).

### 3. Abuse protection

| Option | What | Monthly cost | Fit |
|---|---|---|---|
| **A. In-app rate limits in the room-server shell + Google front-end DoS protection** | token buckets in memory per process (one instance per revision, ADR-0007) keyed by a salted IP hash and `playerId`; global counters in Firestore for cross-process caps | **$0** | Fits functional core / imperative shell (limits as pure functions over a clock passed in); covers WebSocket messages, which no edge product sees anyway |
| B. Cloud Armor Standard behind a global external ALB | edge rate limits and WAF rules for HTTP and WebSocket upgrades | ≈ $18.25 LB + $5 policy + ~$3 rules + $0.75/M requests ≈ **$26+** | Over the whole infrastructure budget; does not cover UDP to the VM or messages inside a socket |
| C. Cloud Armor Enterprise | managed protection | ≈ **$200+** | Far over budget |
| D. Cloudflare proxy in front of web and API | free proxy, WebSockets supported | $0 | Hybrid hosting (ADR-0016 amendment); `run.app` cannot be fronted under the owner's hostname without a Host-header rewrite (paid or Workers, **unverified**); UDP not covered; Firebase custom-domain certificates behind the proxy **unverified** |
| E. Firebase App Check with reCAPTCHA Enterprise | attests that requests come from our web app | $0 up to 10k assessments/month | Loads a Google script on the page (privacy page, maybe consent: **unverified**); kept as a trigger-based add-on, not day one |

**Recommendation: A**, with E as the next step if scripted abuse appears.

**Limits proposed** (per process unless the key says otherwise; constants live in one config module; task-12 tunes them with tests):

| Action | Key | Limit | When exceeded |
|---|---|---|---|
| Create room | IP hash | 5/min, 20/hour | HTTP 429 with a localized message |
| Create room | `playerId` | 3 open rooms at once | 429 |
| Create realtime lobby (starts the VM) | IP hash | 3/hour; counts against the VM-hour cap | "busy" |
| Resolve a code / join | IP hash | 10/min, 60/hour | 429, back-off shown |
| Code lookups, all clients | whole process | 20/s | 429 (bounds the counter's overshoot, below) |
| Failed code lookups | whole lineage (all processes and revisions: counted in memory, added to a Firestore counter `ops/lookup-failures-<hour>` every 10 s while the local count is above 0; a process reads the global value only in hours when it has local failures) | 600/hour, checked on **every** failed lookup as last-read global + local unflushed ≥ 600 | **every** code lookup in that lineage answers 429 ("try again in a few minutes") until the hour ends; `resume` by existing members does not use lookups and keeps working; logged as `ERROR` → Error Reporting email |
| WebSocket connections | IP hash | 20 open per process; 4 per room | upgrade refused |
| Event-driven messages | connection | 20/s, burst 40; ≤ 4 KB | dropped and counted; 10 s over the limit closes the socket |
| Realtime inputs | connection | 300/s (256 Hz + slack); fixed size from the input codec | dropped and counted; oversize closes the socket |
| `setNickname` | `playerId` | 5/min | ignored |
| `POST /api/rooms/{code}/recover` | room | 6/min | 429 |
| `/api/client-errors` | IP hash | 10/min; 4 KB | dropped |

**Room-code enumeration with these limits.** The code space is 31⁶ = 887,503,681. With 50 live rooms (well above VISION's "handful"), one guess hits with probability 50 / 887.5 M ≈ 5.6 × 10⁻⁸. The cap of 600 failed lookups an hour is counted **per lineage**, across every process and revision, and past it lookups are refused, not slowed. That bounds an attacker at 14,400 guesses a day however many IPs, processes or tag URLs they use: about **8 × 10⁻⁴ expected hits a day**, one every 3.4 years. (Merely slowing lookups to 1/s would allow ~86,400 guesses a day: a hit about every 7 months per process.) Each process blocks as soon as its last-read global count plus its own unflushed failures reach 600, so it never overshoots on its own. The remaining overshoot comes only from **other** processes of the same lineage inside their 10 s flush window: at most 20 lookups/s × 10 s = **200 extra guesses per other process per hour**. In practice a lineage's main URL is served by one process (one instance per revision, ADR-0007), so a second process exists only during a revision rollover or a stray second instance. Even 200 extra guesses every hour of the day (800 an hour in total) would move the estimate from 3.4 to about 3.4 × 600/800 ≈ 2.5 years. A hit lets a stranger into a lobby, where the host can kick them (ADR-0017).

The price is a denial-of-service lever: a flood of bad codes blocks joins by code for the rest of the hour. Members already in a room are not affected, the owner gets an email, and the hour resets. For a friends' site that trade is acceptable.

**Tag URLs.** ADR-0007 has code resolution and `POST /api/rooms` on the service's main URL; tag URLs (`b-<build>`, `pr-<n>`) exist so clients of a pinned room reach its revision. A revision answers code resolution only when the request's `Host` is the main URL or, for previews, its own `pr-<n>` lineage; on a `b-<build>` tag it refuses (task-12). Since the failure counter is per lineage, a tag URL could not add guesses anyway; preview lineages have their own rooms and their own counter.

**IP addresses.** The shell hashes the client IP (from `X-Forwarded-For` as set by Google's front end) with a salt that rotates daily and lives only in memory. Neither the IP nor its hash is logged or stored. Rate-limit keys vanish with the process.

**Hardening checklist** (all $0, for task-12):

- Firebase Hosting headers: `Content-Security-Policy` (no inline scripts, `connect-src` limited to our API and VM hosts), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'`.
- The API's CORS allows only our own origins. WebSocket upgrades check `Origin` against the same list (cross-site WebSocket hijacking).
- VM firewall: only 80/tcp (`http-01`), 443/tcp and 40000–40099/udp from the internet; SSH only through IAP TCP forwarding (free), OS Login on.
- Dedicated service accounts per workload; the Compute Engine default service account unused.
- CAA records allow only Let's Encrypt (VM) and Google's CA (Firebase Hosting) to issue. The production hostname `game.snailz3.com` lives in **Cloudflare DNS**, so its CAA record goes there (owner action, or task-12 if Cloudflare is managed as code); the delegated environment zones in Cloud DNS get their own (task-12).
- Dependency and secret scanning in CI (`security-privacy.md`); which GitHub scanning features a private repository on GitHub Free gets is **unverified** (task-11 or task-12).

### 4. Domain, DNS, TLS

| Option | What | Monthly cost | Fit |
|---|---|---|---|
| A. Free names only | `<site>.web.app`, `*.run.app`; the VM uses a Let's Encrypt IP certificate fetched at every boot (ADR-0007's fallback) | $0 | Works; the address is not memorable, and IP certificates add issuance to every VM start |
| **B. The owner's domain, as ADR-0007 already decided** | `game.snailz3.com` (and environment subdomains) on Firebase Hosting with its free managed certificate; the API stays on its `run.app` URL (the web reads it from `config.json`); the VM at `rt.<env>.game.snailz3.com` through Cloud DNS | Cloud DNS 2 zones **$0.40** + queries ≈ $0 (the domain renewal is the owner's personal cost, not the project's) | Memorable address; no load balancer; the domain is already owned |
| C. Global external ALB with a Google-managed certificate for everything | one hostname for web and API, Cloud Armor possible | ≈ **$18.25+** | Over budget |
| D. Cloud Run domain mapping | API on a custom hostname | $0 | Preview, not recommended for production, and not offered in `europe-central2` |

**Recommendation: B**, which only completes ADR-0007:

- Production web at `game.snailz3.com` (apex of the platform), non-production at a name under `nonprod.game.snailz3.com` (final names in task-8 / task-12). Firebase Hosting needs a DNS record in Cloudflare for the production hostname, or inside the delegated zone.
- The API stays on `run.app`: a custom API hostname needs the $18 load balancer, and players never type it. The cost is CORS (already required) and that the API URL shows in the browser's network tab, which is harmless.
- The domain's renewal is not a project cost: `snailz3.com` is the owner's personal domain (owner, 2026-12-06).
- Certificates: Firebase renews its own. The VM's renewal failure is watched (section 1). A Let's Encrypt IP certificate stays the fallback.

### 5. Privacy and analytics

| Option | What | Monthly cost | Consent banner | Fit |
|---|---|---|---|---|
| **A. First-party, server-side product counts** | counters from events the server already handles: rooms created, games started and finished, players per room, game id, locale, room duration, reconnects; Cloud Monitoring custom metrics and log-based counters | **$0** | **No**: nothing extra is stored on the device; the identity token is strictly necessary | One place; no new processor; answers "do people play, which games, which locale" |
| B. Umami Cloud Hobby | cookieless page analytics, 100k events/month | $0 | Vendor says no | A third party and a US/EU processor on the privacy page; ADR-0016 amendment; page views add little to A |
| C. Self-hosted Umami | on Cloud Run + PostgreSQL | ≈ $9.20+ for Cloud SQL | No | Over budget |
| D. Google Analytics 4 | cookies, full analytics | $0 | **Yes** in the EU | Contradicts `security-privacy.md` (no third-party tracking without consent) |
| E. GoatCounter | cookieless, hosted outside Google Cloud | $0 | Vendor says no | Same objections as B |

**Recommendation: A.** No banner, because:

- the only device storage is the `localStorage` identity (`playerId`, `identityToken`, nickname, locale and accessibility settings), all strictly necessary for the service the player asked for, or settings the player set;
- no cookies are set by our code; Firebase Hosting sets none by default (**unverified**: confirm in task-12 with the browser's storage panel);
- no analytics script, no fingerprinting, no third-party requests from the page (fonts and assets self-hosted).

Web-vitals or page-level analytics can come later through the same first-party endpoint if needed (a new task, not now).

**Privacy page requirements** (both locales, linked from every page footer and the lobby, dated, versioned in the repo):

1. Who runs the site and how to reach them (GDPR Art. 13(1)(a)). The contact address is an owner question.
2. What is collected: nickname; `playerId`; the `identityToken` (only its hash on the server); room membership and game state while the room lives; error reports from the browser (no IP); server logs with `playerId`, never IP or token.
3. What is on the device: `localStorage` keys and why (resume, settings); no cookies; how to clear it.
4. Purposes and legal basis: providing the requested game service (Art. 6(1)(b) or (f), the owner's choice of wording); abuse prevention and security (Art. 6(1)(f)); IPs used only in memory for rate limits.
5. Retention: room records deleted about 24 h after the room closes (ADR-0007: TTL); logs 30 days; the token replaced after 30 days without use; error reports 30 days.
6. Recipients: Google Cloud / Firebase as the hosting processor; where data is stored (`europe-central2`, Warsaw; Firebase Hosting's global CDN serves static files). Transfers outside the EU and their safeguard (**unverified**: confirm Google's current wording for Firebase Hosting).
7. Rights: access, erasure, objection, complaint to a supervisory authority. Since players are anonymous, explain how a request is matched (the `playerId` shown in settings) and that clearing storage ends the link.
8. No analytics, no advertising, no sale, no automated decisions.
9. Age: the service relies on no consent, so GDPR Art. 8 does not apply directly; state the intended audience (owner question).
10. Changes: the page's date and a changelog in the repo.

Ukrainian personal-data law also applies to the owner as the operator (**unverified**: whether it adds anything beyond GDPR for this site). The text itself is drafted in Phase C with the i18n workflow; this report fixes only its required contents.

### 6. GitHub Actions usage (from ADR-0008)

ADR-0008 says the CI allowance is tight and "usage must be watched (task-10)". Its **Revisit if** has the 80 % line: "Actions usage stays above 80 % after the mitigations (including e2e once per PR)" → choose GitHub Pro or a public repository. The mitigations themselves (cancel-in-progress, 1-core runners, e2e once per PR) are in research 004 → section 2. GitHub's own signals are a dollar budget (75/90/100 %) and "Included usage alerts" at **90 % and 100 %** [gh-budgets]; there is no native 80 % alert on included minutes.

| Option | Cost | Effort |
|---|---|---|
| **A. GitHub's included-usage email at 90/100 % as an early warning, plus a monthly look at the usage page against ADR-0008's 80 % trigger** | $0 | owner toggles a setting; a monthly glance |
| B. A weekly scheduled workflow reads the billing usage API and opens an issue at 80 % | ≈ 5 runner-minutes/month; needs a fine-grained token with billing read (owner creates a secret) | small; the endpoint and token scope are **unverified** |

**Recommendation: A.** ADR-0008 is not changed: its 80 % Revisit-if trigger stays as written, and the 90 % email is an extra signal. Missing 80 % by a few days costs nothing, because the account stops at the allowance instead of billing (no payment method, or a $0 budget with "Stop usage"). B is the upgrade if the monthly look gets forgotten.

## Total cost of this decision

| Item | Monthly |
|---|---|
| Cloud Logging, Monitoring (system + ≤ 150 MiB custom), Error Reporting, Trace auto-traces, uptime checks | $0 |
| Alert policies (≤ 3 metric references) | $0 until 2027-09-01, then ≤ **$1.05** |
| Budgets, Pub/Sub, guard function, Firestore guard documents (`ops/brake`, `ops/egress-<yyyy-mm>`, `ops/vm-hours-<yyyy-mm>`, `ops/lookup-failures-<hour>`) | $0 (inside free tiers). The lookup counter writes only while failures happen: ≤ 6 writes and 6 reads a minute per process, so ≤ 8,640 writes a day under an attack lasting all day, inside Firestore's 20,000 free writes a day per project alongside the room records (research 003: ≈ 36,000 a month in the 300 room-hour month); a few writes a day otherwise |
| Rate limiting in code; no Cloud Armor, no load balancer | $0 |
| Cloud DNS, 2 zones (already in ADR-0007) | $0.40 |
| Domain renewal | not a project cost (owner's personal domain) |
| Analytics (first-party counts) | $0 |
| **New spend from this ADR** | **$0 now; ≤ $1.05 from 2027-09** (DNS already counted in ADR-0007) |

Budget picture with C = $10 (Claude Pro monthly, $20): Google Cloud ≈ $1.5 idle for both projects (ADR-0007's ≈ $0.6 prod + ≈ $0.5 nonprod, plus $0.40 DNS), **$5.87 in the reference busy month ($6.92 from 2027-09)** and at most **$8.01 at both VM-hour caps**, against G = C = $10 (section 2 → Cost model).

## Recommendation

1. **Observability:** Google Cloud only — Cloud Logging (30-day retention, request logs reduced to errors, no per-tick lines), Cloud Monitoring (free system metrics + ≤ 150 MiB custom metrics), Error Reporting for server and browser (through our own endpoint), Cloud Run auto-traces only; ≤ 3 alert metric references; Error Reporting emails as the main alarm.
2. **Cost guards, in layers:** structural caps first (VM-hour cap, egress guard, Cloud Run instance caps, CPU quota), then budget alerts (50/90/100 % actual, 100 % forecast; billing account and per project), then an automatic **cost brake** at each project's budget that stops new rooms and winds running ones down over 30 announced minutes, then native Cloud Run **spend caps**, and a **kill switch** (disable billing) at G = C − GitHub spend as the last resort. Caps sit below the brakes, brakes below the kill switch.
3. **Abuse:** in-app rate limits (table above), Google's front-end DoS protection, no Cloud Armor (≈ $26+ a month); App Check later on a trigger.
4. **Domain:** complete ADR-0007's plan on `game.snailz3.com`; API on `run.app`; no load balancer.
5. **Privacy:** first-party server-side counts, no analytics script, no cookies, no banner; a privacy page with the ten required parts.
6. **GitHub:** native 90/100 % included-usage alerts as an extra signal; ADR-0008's 80 % Revisit-if trigger unchanged.

## Open questions for the owner

1. **Kill switch:** keep it (disable billing at G = C − GitHub spend, $10; all rooms drop, data may be deleted) or rely on caps + brake + Cloud Run spend caps only? Recommended: keep it, at 100 %, tested in nonprod with simulation first.
2. **The infrastructure ceiling C:** $30 minus the AI subscription from task-6. Until task-6 decides, budgets use C = $10 (G = $10 without GitHub spend, prod $7, nonprod $1.50)? With C = $10 the margins are thin (reference busy month $5.87–6.92 against brakes at $8.50 total); a cheaper AI plan widens them. ADR-0010 (Proposed) recommends Claude Pro at $20 and notes that 20 % Ukrainian VAT may apply (**unverified**): then C = G ≈ $6, and the same rule gives roughly prod $4.25 / nonprod $1.00 with a prod VM-hour cap of about 37 h (≈ 1.2 h an evening; about 56 h before 2027-09) and 5 h in nonprod — below ADR-0007's 67.5 h busy scenario.
3. **VM-hour cap:** 80 h a month in prod (≈ 2.7 h every evening; ADR-0007's busy scenario is 67.5 h) and 12 h in nonprod? With C = $10 a higher cap would put the cap above the brake point, so the brake (not the cap) would end a heavy month; raising it needs a higher C.
4. **Brake release:** only by the owner (recommended), or automatically at the start of the next budget month?
5. **GitHub usage:** the native 90/100 % email plus a monthly look against ADR-0008's 80 % trigger (recommended), or a scheduled workflow that checks 80 % automatically (needs a billing-read token from the owner)?
6. **Privacy page:** which contact address to publish; intended audience (age); the legal-basis wording (contract vs legitimate interest). A lawyer's review is not budgeted; is the owner comfortable publishing without one?
7. **Domain registrar and renewal price** of `snailz3.com`, so the budget counts the right number.

**Owner's answers (2026-12-06):** 1 — yes, keep the kill switch (warnings can be missed), tested in nonprod in simulation mode first; 2 — C = $10 (Claude Pro monthly; VAT unverified); 3 — 80 h / 12 h; 4 — only the owner lifts the brake; 5 — the native email plus a monthly look; CI is not limited by the budget: if the allowance runs out, the repository goes public or GitHub Pro is bought; 6 — the required parts as recommended, wording in task-40; 7 — not a project cost: `snailz3.com` is the owner's personal domain.

**Owner's budget change (2026-12-06), answering question 2 for good:** the AI subscription is budgeted separately; everything else has $10/month (up to $15 only with an owner decision in a PR). C = $10 stays with every cap and budget above; the C ≈ $6 VAT case no longer applies.

## Sources

All accessed 2026-12-06. `cloud.google.com/…/docs` pages redirect to `docs.cloud.google.com`.

- [obs-pricing]: Google Cloud Observability pricing (Logging, Monitoring, alerting from 2027-09-01, Trace, Error Reporting): https://cloud.google.com/stackdriver/pricing
- [log-routing]: Cloud Logging, routing and storage overview (exclusion filters): https://docs.cloud.google.com/logging/docs/routing/overview
- [er-format]: Error Reporting, formatting errors in logs: https://docs.cloud.google.com/error-reporting/docs/formatting-error-messages
- [budgets]: Cloud Billing, create, edit or delete budgets and budget alerts: https://docs.cloud.google.com/billing/docs/how-to/budgets
- [notify]: Cloud Billing, programmatic budget notifications: https://docs.cloud.google.com/billing/docs/how-to/notify
- [disable-billing]: Cloud Billing, disable billing usage with notifications: https://docs.cloud.google.com/billing/docs/how-to/disable-billing-with-notifications
- [spend-caps]: Cloud Billing, spend cap budgets: https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps
- [modify-project]: Cloud Billing, enable, disable or change billing for a project: https://docs.cloud.google.com/billing/docs/how-to/modify-project
- [armor-pricing]: Cloud Armor pricing: https://cloud.google.com/armor/pricing
- [armor-rl]: Cloud Armor rate limiting overview: https://docs.cloud.google.com/armor/docs/rate-limiting-overview
- [lb-pricing]: Cloud Load Balancing pricing: https://cloud.google.com/load-balancing/pricing
- [run-security]: Cloud Run security design overview: https://docs.cloud.google.com/run/docs/securing/security
- [run-domains]: Cloud Run, mapping custom domains: https://docs.cloud.google.com/run/docs/mapping-custom-domains
- [app-check]: Firebase App Check: https://firebase.google.com/docs/app-check
- [dns-pricing]: Cloud DNS pricing: https://cloud.google.com/dns/pricing
- [fb-domain]: Firebase Hosting, connect a custom domain: https://firebase.google.com/docs/hosting/custom-domain
- [fb-pricing]: Firebase pricing (Hosting, custom domain & SSL): https://firebase.google.com/pricing
- [cf-registrar]: Cloudflare Registrar: https://www.cloudflare.com/products/registrar/
- [cf-price]: Cloudflare Registrar price tracker (third party, NameBeta): https://cfdomainpricing.com/
- [cf-ws]: Cloudflare, WebSockets: https://developers.cloudflare.com/network/websockets/
- [eprivacy]: Directive 2002/58/EC, consolidated text of 2009-12-19, Art. 5(3): https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02002L0058-20091219
- [edpb-5-3]: EDPB Guidelines 2/2023 on the technical scope of Art. 5(3) ePrivacy Directive: https://edpb.europa.eu/system/files/2023-11/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_en.pdf
- [gdpr]: Regulation (EU) 2016/679, Art. 6, 8, 13: https://eur-lex.europa.eu/eli/reg/2016/679/oj (text known; not re-read on this date)
- [sentry]: Sentry pricing: https://sentry.io/pricing/
- [umami]: Umami pricing: https://umami.is/pricing
- [goatcounter]: GoatCounter: https://www.goatcounter.com/
- [gh-budgets]: GitHub, using budgets to control spending: https://docs.github.com/en/billing/managing-your-billing/using-budgets-control-spending
- Research 003 for Cloud Run, Compute Engine, egress and Cloud SQL prices: [003-gcp-runtime-and-deploys.md](003-gcp-runtime-and-deploys.md)
