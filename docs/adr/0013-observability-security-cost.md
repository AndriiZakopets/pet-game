# ADR-0013: Observability, abuse protection and cost guards

- **Status:** Proposed
- **Date:** 2026-12-06
- **Research:** [docs/research/010-observability-security-cost.md](../research/010-observability-security-cost.md)
- **Changes:** [ADR-0008](0008-code-hosting-ci.md) → the GitHub Actions usage alert fires at GitHub's native **90 %** included-usage alert instead of 80 %, and the mitigations start there (only if the owner accepts open question 5; on acceptance ADR-0008's status line gets `Amended by ADR-0013`).

## Context

- **Budget:** ≤ $30/month in total, AI subscription included (VISION). The infrastructure ceiling is **C = $30 − the AI subscription** (task-6 picks the plan; examples use C = $10).
- **Runtime (ADR-0007):** Firebase Hosting, Cloud Run `room-standard` (max 1 instance per revision), one on-demand VM `room-realtime` per project, Firestore; projects `…-nonprod` and `…-prod` under one billing account. About $0.6 a month idle, $4–7 in a busy month.
- **Cost risk is abuse and bugs, not normal use:** realtime egress past the 200 GiB free Standard tier, a VM kept running by repeated lobby creation (about $41 a month if never stopped), runaway logs, a leaked credential.
- **Billing data lags by hours.** Budget-driven actions can overshoot; caps in code act at once.
- **Rules:** live sessions survive releases; server authority; inbound messages rate-limited; no IPs or tokens in logs (`security-privacy.md`); Google Cloud only, monitoring in one place (ADR-0016); room codes ≈ 29.7 bits with rate-limited joins (ADR-0017).
- **Prices that decide it** (research 010 → Facts): Cloud Logging 50 GiB/project/month free; Google Cloud system metrics free; custom metrics 150 MiB/billing account free; Error Reporting free; alert policies free until **2027-09-01**, then $0.35 per metric reference; Cloud Armor Standard ≈ $5/policy + $1/rule but only behind a load balancer (≈ $18.25); Cloud DNS $0.20/zone; Firebase custom domains and certificates free; Cloud Run domain mapping not offered in `europe-central2`.

## Options considered

**Observability**

1. **Google Cloud Observability only** (chosen). $0 inside free tiers; ≤ $2.10 from 2027-09 with ≤ 6 alert references.
2. Google Cloud + Sentry for errors. $0 (5k errors, 1 user) to $29; second vendor; amends ADR-0016.
3. SaaS observability (Grafana Cloud and others). $0 at small volume; splits monitoring; amends ADR-0016.
4. Logs only. $0; problems stay invisible.

**Hard stop**

1. **Layers: caps in code → budget alerts → cost brake → Cloud Run spend caps → kill switch** (chosen; the kill switch is open question 1). $0.
2. Alerts only. $0; nothing stops a runaway.
3. Kill switch only. $0; every incident drops all rooms and may delete data.

**Abuse protection**

1. **In-app rate limits + Google front-end DoS protection** (chosen). $0.
2. Cloud Armor Standard behind a global external ALB. ≈ $26+ a month; misses UDP and in-socket messages.
3. Cloud Armor Enterprise. ≈ $200+ a month.
4. Cloudflare proxy. $0; hybrid hosting (amends ADR-0016); cannot cover UDP.
5. Firebase App Check with reCAPTCHA Enterprise. $0 up to 10k assessments; kept as a later add-on.

**Domain:** **owner's domain on Firebase Hosting + Cloud DNS for the VM, API on `run.app`** (chosen, completes ADR-0007; ≈ $0.40 DNS + ≈ $0.87 renewal); free names only with IP certificates ($0); a global ALB (≈ $18.25+); Cloud Run domain mapping (Preview, not in `europe-central2`).

**Analytics:** **first-party server-side counts** (chosen, $0, no banner); Umami Cloud (free, third party); self-hosted Umami (≈ $9.20+ Cloud SQL); Google Analytics 4 (needs consent); GoatCounter (free, third party).

## Decision

### Observability

- **Logs: Cloud Logging.** Structured JSON (`engineering.md` → Observability). Retention **30 days** (the free default).
  - No log line per tick or per message. Hot paths feed metrics; invalid input is logged as a summary, at most one line per connection per 10 s.
  - An exclusion filter on `_Default` drops Cloud Run request logs except `status >= 500` and failed WebSocket upgrades: they carry client IPs and are the largest automatic volume.
  - The VM's containers log through Docker's `gcplogs` driver.
- **Metrics: Cloud Monitoring.** Free system metrics for Cloud Run, Compute Engine and Firestore. The engineering standard's key metrics as custom metrics (OpenTelemetry exporter or log-based counters), 60 s interval, labels `env`, `pool`, `build`, `game` only; never `roomId` or `playerId`. Budget: ≤ 150 MiB a month for the billing account.
- **Errors: Error Reporting** for the server (structured `ERROR` lines with stacks) and the browser (posted to the standard pool's `/api/client-errors`, ≤ 4 KB, sampled, rate-limited, no IP, logged as `ReportedErrorEvent`). Error Reporting's new-error emails are the main alarm.
- **Traces:** Cloud Run's automatic traces only; manual spans only on HTTP API calls when a question needs them; never in the tick loop.
- **Alert policies: at most 6 metric references** in total (tick-duration p99, uptime of web and `/health`, capacity "busy" for real players, plus two spare). Budget alerts and Error Reporting cover the rest. Uptime checks never target the VM.
- **Signals from ADR-0007:** Standard-tier egress (the supervisor's monthly counter, warnings at 50/75/90 % of its share), Cloud Run free-tier use and billable instance time (free metric, dashboard, per-project budget), certificate renewal failure (supervisor `ERROR` → Error Reporting; `cert_days_left` logged at boot), capacity-limit hits (`lobby_busy_total{pool,reason}`).

### Cost guards

1. **Caps in code and IaC** (act at once):
   - **VM-hour cap per month:** 120 h in prod, 20 h in nonprod (open question 3). A VM start for a lobby whose game never starts counts double. At the cap, realtime games show the lobby's localized "busy" state; running rooms finish.
   - **Egress guard:** the realtime supervisor counts bytes sent per month in Firestore (`ops/egress-<yyyy-mm>`). Shares of the account's 200 GiB: prod 160 GiB, nonprod 20 GiB. At its share a VM takes no new rooms ("busy").
   - **Cloud Run:** `max-instances = 1` per revision (ADR-0007) and service `--max 5`.
   - **CPU quota** in `europe-central2`: 4 vCPUs in prod, 2 in nonprod.
2. **Budget alerts** (email to the owner; Pub/Sub topic `budget-alerts`):
   - `infra-total` on the billing account = **C**: 50 %, 90 %, 100 % actual and 100 % forecast;
   - `prod` = 0.7 C and `nonprod` = 0.3 C: 50/90/100 % actual.
3. **Cost brake:** a guard function (Cloud Run function in prod, subscribed to `budget-alerts`, idempotent) sets `ops/brake` in a project's Firestore at **90 % of that project's budget** and in both projects at **80 % of C**. With the brake on, the lobby creates no new rooms (the "busy" state) and the VM stops after its last room. **Live rooms play to the end.** Only the owner lifts the brake (open question 4).
4. **Cloud Run spend-cap budgets:** $3 in prod, $1 in nonprod. New Cloud Run requests pause; open sockets finish (rooms on the standard pool end at the latest at the 60-minute cut); VM rooms play on; nothing is deleted.
5. **Kill switch** (open question 1, recommended): the guard function detaches billing from both projects at **100 % of C** actual. Every room drops and the site goes offline; resources may be deleted; recovery may take 24 h. Built with Google's `SIMULATE_DEACTIVATION` flag on and tested in nonprod before it is armed. Its identity gets the narrowest role that can unlink billing (task-12 checks whether that is less than `roles/billing.admin`).
6. **GitHub Actions:** no payment method, or a $0 budget with "Stop usage" (ADR-0008); GitHub's included-usage alert at 90 % and 100 % triggers ADR-0008's mitigations (open question 5).

### Abuse protection

- Rate limits live in the room-server shell as pure functions over a passed-in clock, with one config module of constants. Per process, in memory, keyed by a daily-salted IP hash or `playerId`; cross-process caps (VM hours, egress, brake) in Firestore. Limits as in research 010 → section 3, among them:
  - create room 5/min and 20/hour per IP, 3 open rooms per `playerId`; realtime lobbies 3/hour per IP;
  - code lookups and joins 10/min and 60/hour per IP; **600 failed lookups per hour per process** (≈ one lucky guess in 3.4 years with 50 live rooms);
  - event-driven messages 20/s (burst 40, ≤ 4 KB), realtime inputs 300/s, oversize closes the socket; 20 sockets per IP per process.
- IPs and their hashes are never logged or stored.
- No Cloud Armor and no load balancer. Edge protection is Google's front end for `run.app` and Firebase Hosting.
- **Hardening (task-12):** security headers in `firebase.json` (CSP, HSTS, `nosniff`, `no-referrer`, `frame-ancestors 'none'`); CORS and WebSocket `Origin` allowlists; VM firewall 80/tcp, 443/tcp, 40000–40099/udp only, SSH through IAP with OS Login; per-workload service accounts; CAA records for Let's Encrypt and Google's CA.

### Domain, DNS, TLS

- Production web on `game.snailz3.com`, environments under it (final names in task-8 / task-12), served by Firebase Hosting with its managed certificate.
- The API stays on its `run.app` URL, read from `config.json`.
- The VM at `rt.<env subdomain>` through one Cloud DNS zone per project (ADR-0007). Let's Encrypt IP certificates stay the fallback.
- The domain's renewal counts in the budget (≈ $0.87/month at Cloudflare Registrar, open question 7).

### Privacy

- **No analytics script, no cookies, no consent banner.** Product numbers come from server-side counters (rooms created, games started and finished, players per room, game, locale, duration, reconnects) in Cloud Monitoring.
- The `localStorage` identity is strictly necessary for the requested service (ePrivacy Art. 5(3) exemption); settings are the player's own.
- **Privacy page** in both locales, linked from every footer and the lobby, dated and versioned, with: operator and contact; data collected; device storage and how to clear it; purposes and legal basis; retention (rooms ≈ 24 h after close, logs 30 days, token replaced after 30 days unused); Google Cloud / Firebase as processor and data location; rights and how an anonymous player exercises them; no analytics, ads, sale or automated decisions; audience; change history (research 010 → section 5).

### Monthly cost

| Item | Monthly |
|---|---|
| Observability inside free tiers | $0 |
| Alert policies (≤ 6 references) | $0 until 2027-09-01, then ≤ $2.10 |
| Budgets, Pub/Sub, guard function, guard documents | $0 |
| Rate limits, no Cloud Armor | $0 |
| Cloud DNS (already in ADR-0007) | $0.40 |
| Domain renewal | ≈ $0.87 |
| Analytics | $0 |

New spend: ≈ $0.87 now, ≈ $2.97 from 2027-09. With ADR-0007's ≈ $0.6–6.4 the infrastructure stays ≈ $2–10, inside C = $10.

## Consequences

**Easier**

- Problems show up as Error Reporting emails and a few alerts, for $0.
- A cost incident stops new rooms, not running ones; the worst case is bounded by caps in code, not by billing lag.
- No new vendors: nothing to add to the privacy page beyond Google, and no banner.

**Harder**

- The room-server shell owns rate limiting, the VM-hour cap and the egress guard: more code and tests in task-12.
- Budget numbers depend on task-6's subscription choice.
- Alert policies start costing money on 2027-09-01; the reference count must stay small.
- The kill switch, if armed, can delete resources; the IaC state bucket must be recoverable from elsewhere.

**Follow-ups**

- **task-12:**
  - `infra/bootstrap/`: budgets `infra-total`, `prod`, `nonprod` with the thresholds above, topic `budget-alerts`, Cloud Run spend-cap budgets, CPU quota changes; the guard function and its identity (kill switch in simulation mode until tested in nonprod).
  - Logging: `_Default` exclusion for Cloud Run request logs, 30-day retention, Docker `gcplogs` on the VM.
  - Custom metrics, dashboards, ≤ 6 alert metric references, uptime checks on web and `/health`.
  - `/api/client-errors`; server errors with stacks.
  - Rate limits from research 010 → section 3, with property tests; daily-salted IP hashing.
  - VM-hour cap, egress guard, brake flag; all three use the lobby's "busy" state.
  - Supervisor: `cert_days_left` at boot, `ERROR` on renewal failure.
  - Hardening checklist; confirm Firebase Hosting sets no cookies.
- **task-8:** final environment hostnames under `game.snailz3.com`.
- **task-6:** the AI subscription price sets C; update the budget amounts.
- **task-9:** the Cloud Monitoring / Logging MCP access stays read-only for agents.
- **task-11:** lint or review rule against log calls in tick and message hot paths; metric label allowlist.
- **Phase C:** the privacy page text in both locales; a settings screen that shows the `playerId`.

**Revisit if**

- Alerting prices are confirmed for 2027-09 (notice 90 days ahead): recount references.
- Custom metrics pass 100 MiB a month, or logs pass 25 GiB in a project.
- Scripted abuse gets past the in-app limits: add App Check.
- The brake fires during ordinary use: raise caps or C.
- Accounts arrive (Phase E): privacy page and data inventory change.

## Owner's verdict

Pending. Open questions (research 010 → "Open questions for the owner"):

1. Kill switch at 100 % of C: keep (recommended) or rely on caps, brake and spend caps?
2. Use C = $10 until task-6 decides?
3. VM-hour cap: 120 h prod, 20 h nonprod?
4. Brake lifted only by the owner (recommended) or automatically next month?
5. GitHub alert at 90 % instead of 80 % (amends ADR-0008)?
6. Privacy page: contact address, audience, legal-basis wording, lawyer review?
7. Registrar and renewal price of `snailz3.com`?
