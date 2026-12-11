# ADR-0013: Observability, abuse protection and cost guards

- **Status:** Accepted (2026-12-06, owner's verdict below). Amended by [ADR-0011](0011-environments-testing.md) (Accepted 2026-12-06): CI levers are optional optimisations, off by default, not keyed to any usage mark; CI is never cut for budget. Amended by [ADR-0010](0010-ai-dev-framework.md) (Accepted 2026-12-06): budget input independent of the AI subscription; VAT contingency removed.
- **Date:** 2026-12-06
- **Research:** [docs/research/010-observability-security-cost.md](../research/010-observability-security-cost.md)
- **Changes:** [ADR-0017](0017-platform-room-runtime.md) → a room also closes when a cost guard's wind-down ends it (Ended, reason `server-limit`, "server limit reached"), besides being empty or inactive. ADR-0017's status line says `Amended by ADR-0013: wind-down as a room close cause`.

## Context

- **Budget:** ≤ $30/month in total, AI subscription included (VISION). The infrastructure ceiling is **C = $30 − the AI subscription**: **C = $10** with Claude Pro billed monthly at $20 (owner, 2026-12-06; whether 20 % Ukrainian VAT applies is **unverified**, ADR-0010) (amended by ADR-0010). The Google Cloud budget is **G = C − GitHub spend**: **G = $10** while GitHub costs $0. The domain `snailz3.com` is the owner's personal domain and not a project cost.
- **Runtime (ADR-0007):** Firebase Hosting, Cloud Run `room-standard` (max 1 instance per revision), one on-demand VM `room-realtime` per project, Firestore; projects `…-nonprod` and `…-prod` under one billing account. About $1.1 a month idle for both projects (≈ $0.6 prod + ≈ $0.5 nonprod), $1.5 with the two Cloud DNS zones; **$5.87 in the reference busy month** (ADR-0007's 67.5 VM-hours on the t2d-standard-1, research 010 → section 2 → Cost model).
- **Cost risk is abuse and bugs, not normal use:** realtime egress past the 200 GiB free Standard tier, a VM kept running by repeated lobby creation (about $41 a month if never stopped), runaway logs, a leaked credential.
- **Billing data lags by hours.** Budget-driven actions can overshoot; caps in code act at once.
- **Rules:** live sessions survive releases; server authority; inbound messages rate-limited; no IPs or tokens in logs (`security-privacy.md`); Google Cloud only, monitoring in one place (ADR-0016); room codes ≈ 29.7 bits with rate-limited joins (ADR-0017).
- **Prices that decide it** (research 010 → Facts): Cloud Logging 50 GiB/project/month free; Google Cloud system metrics free; custom metrics 150 MiB/billing account free; Error Reporting free; alert policies free until **2027-09-01**, then $0.35 per metric reference; Cloud Armor Standard ≈ $5/policy + $1/rule but only behind a load balancer (≈ $18.25); Cloud DNS $0.20/zone; Firebase custom domains and certificates free; Cloud Run domain mapping not offered in `europe-central2`.

## Options considered

**Observability**

1. **Google Cloud Observability only** (chosen). $0 inside free tiers; ≤ $1.05 from 2027-09 with ≤ 3 alert references.
2. Google Cloud + Sentry for errors. $0 (5k errors, 1 user) to $29; second vendor; amends ADR-0016.
3. SaaS observability (Grafana Cloud and others). $0 at small volume; splits monitoring; amends ADR-0016.
4. Logs only. $0; problems stay invisible.

**Hard stop**

1. **Layers: caps in code → budget alerts → cost brake → Cloud Run spend caps → kill switch** (chosen, kill switch included). $0.
2. Alerts only. $0; nothing stops a runaway, and warnings can be missed.
3. Kill switch only. $0; every incident drops all rooms and may delete data.

**Abuse protection**

1. **In-app rate limits + Google front-end DoS protection** (chosen). $0.
2. Cloud Armor Standard behind a global external ALB. ≈ $26+ a month; misses UDP and in-socket messages.
3. Cloud Armor Enterprise. ≈ $200+ a month.
4. Cloudflare proxy. $0; hybrid hosting (amends ADR-0016); cannot cover UDP.
5. Firebase App Check with reCAPTCHA Enterprise. $0 up to 10k assessments; kept as a later add-on.

**Domain:** **owner's domain on Firebase Hosting + Cloud DNS for the VM, API on `run.app`** (chosen, completes ADR-0007; ≈ $0.40 DNS; the domain is the owner's personal one, not a project cost); free names only with IP certificates ($0); a global ALB (≈ $18.25+); Cloud Run domain mapping (Preview, not in `europe-central2`).

**Analytics:** **first-party server-side counts** (chosen, $0, no banner); Umami Cloud (free, third party); self-hosted Umami (≈ $9.20+ Cloud SQL); Google Analytics 4 (needs consent); GoatCounter (free, third party).

## Decision

### Observability

- **Logs: Cloud Logging.** Structured JSON (`engineering.md` → Observability). Retention **30 days** (the free default).
  - No log line per tick or per message. Hot paths feed metrics; invalid input is logged as a summary, at most one line per connection per 10 s.
  - An exclusion filter on `_Default` drops Cloud Run request logs except `status >= 500` and failed WebSocket upgrades: they carry client IPs and are the largest automatic volume.
  - The VM's containers log through Docker's json-file driver, which Container-Optimized OS's logging agent sends to Cloud Logging (`google-logging-enabled`), parsed as structured JSON. *(Amended 2026-12-11, #143: Docker's `gcplogs` driver sent each line as an unparsed string with no severity, so no error reached Error Reporting.)*
- **Metrics: Cloud Monitoring.** Free system metrics for Cloud Run, Compute Engine and Firestore. The engineering standard's key metrics as custom metrics (OpenTelemetry exporter or log-based counters), 60 s interval, labels `env`, `pool`, `build`, `game` only; never `roomId` or `playerId`. Budget: ≤ 150 MiB a month for the billing account.
- **Errors: Error Reporting** for the server (structured `ERROR` lines with stacks) and the browser (posted to the standard pool's `/api/client-errors`, ≤ 4 KB, sampled, rate-limited, no IP, logged as `ReportedErrorEvent`). Error Reporting's new-error emails are the main alarm.
- **Traces:** Cloud Run's automatic traces only; manual spans only on HTTP API calls when a question needs them; never in the tick loop.
- **Alert policies: at most 3 metric references** in total (tick-duration p99, uptime of web, uptime of `/health`); ≤ $1.05 a month from 2027-09-01. Budget alerts and Error Reporting cover the rest. Uptime checks never target the VM.
- **Signals from ADR-0007:** Standard-tier egress (the supervisor's monthly counter, warnings at 50/75/90 % of its share), Cloud Run free-tier use and billable instance time (free metric, dashboard, per-project budget), certificate renewal failure (supervisor `ERROR` → Error Reporting; `cert_days_left` logged at boot), capacity-limit hits (`lobby_busy_total{pool,reason}` on the dashboard; a cost guard that causes "busy" logs an `ERROR` → Error Reporting email).

### Cost guards

**Rule:** each VM-hour cap costs less than its project's budget, and the project budgets sum to less than G. Caps end a heavy month; the brake fires only beyond the caps; the kill switch only beyond the brakes. Numbers below are for C = G = $10; they are recomputed with the same rule when C or GitHub spend changes.

| | Prod | Nonprod | Both |
|---|---|---|---|
| Reference busy month (from 2027-09, with alert policies) | $4.89 ($5.94) | $0.98 | $5.87 ($6.92) |
| At the VM-hour cap, from 2027-09 | $6.64 | $1.37 | $8.01 |
| Project budget = brake point | **$7.00** | **$1.50** | $8.50 |
| Kill switch (`infra-total`) | | | **G = $10** |

1. **Caps in code and IaC** (act at once):
   - **VM-hour cap per month: 80 h in prod, 12 h in nonprod**, at $0.0561 per VM-hour (t2d-standard-1 + IP). A VM start for a lobby whose game never starts counts double. At **cap − 0.75 h** (79.25 h / 11.25 h) realtime games start showing the lobby's localized "busy" state and running VM rooms **wind down** (below), both at the same moment, so no room starts inside the window and the VM is off by the cap.
   - **Egress guard:** the realtime supervisor counts bytes sent per month in Firestore (`ops/egress-<yyyy-mm>`). Shares of the account's 200 GiB: prod 160 GiB, nonprod 20 GiB. At its share a VM takes no new rooms ("busy").
   - **Cloud Run:** `max-instances = 1` per revision (ADR-0007) and service `--max 5`.
   - **CPU quota** in `europe-central2`: 4 vCPUs in prod, 2 in nonprod.
2. **Budget alerts** (email to the owner; Pub/Sub topic `budget-alerts`):
   - `infra-total` on the billing account = **G**: 50 %, 90 %, 100 % actual and 100 % forecast;
   - `prod` = $7 and `nonprod` = $1.50: 50 %, 90 %, 100 % actual.
3. **Cost brake:** a guard function (Cloud Run function in prod, subscribed to `budget-alerts`, idempotent) sets `ops/brake` in a project's Firestore when that project reaches **100 % of its budget**. With the brake on, the lobby creates no new rooms (the "busy" state) and running rooms in both pools **wind down** (below). Only the owner lifts the brake.
   - **Wind-down** (30 minutes, safe point after 20; proposed by the agent, accepted with this ADR): a localized banner with a countdown, announced through an ARIA live region ("The game servers are pausing to stay within budget. This game ends in 30 minutes."); the room ends at its next safe point after 20 minutes and at 30 minutes at the latest, with a localized "ended: server limit reached" message; the VM idle-stops 15 minutes later. One event costs at most 0.75 VM-hours + 0.5 Cloud Run instance-hours ≈ $0.08. For the VM-hour cap that tail is already inside the cap (it starts 0.75 h early), under the cap-to-brake margin ($0.36 prod ≈ 6.4 VM-hours, $0.13 nonprod). A brake-triggered tail lands above the brake point, so it is paid from the brakes-to-kill-switch headroom, G − $8.50 = $1.50, shared by both projects and by billing lag: many events fit (≤ $0.08 each). Rooms have no maximum length (ADR-0017), so without this a scripted room would keep the VM up all month (≈ $41). It is an announced budget stop, not a release dropping a game; a deploy during a wind-down still migrates rooms (`live-compatibility.md`).
4. **Cloud Run spend-cap budgets:** $1 in prod, $0.50 in nonprod (about 3× the reference). From 2027-09, with the VM at its cap, Cloud Run reaches the prod brake at $0.68, before this cap; before 2027-09 there is $1.73 of room under the brake, so this spend cap fires first. New Cloud Run requests pause; open sockets finish (rooms on the standard pool end at the latest at the 60-minute cut); VM rooms play on; nothing is deleted.
5. **Kill switch** (owner, 2026-12-06: bills must never exceed the limit, and warnings can be missed): the guard function detaches billing from both projects when `infra-total` reaches **100 % of G** actual. Every room drops and the site goes offline; resources may be deleted; recovery may take 24 h. Built with Google's `SIMULATE_DEACTIVATION` flag on and tested in nonprod before it is armed. Its identity gets the narrowest role that can unlink billing (task-12 checks whether that is less than `roles/billing.admin`).
6. **GitHub Actions:** CI is not limited by this budget (owner, 2026-12-06). The account never bills by surprise (no payment method, or a $0 budget with "Stop usage", ADR-0008); if the allowance runs out, the owner makes the repository public or buys GitHub Pro (ADR-0008's Revisit-if options), and any GitHub spend is then subtracted from C to give G. GitHub's included-usage email at 90 % and 100 % is an extra signal; ADR-0008's 80 % Revisit-if mark is an early look, checked monthly on the usage page. The CI levers are optional optimisations, off by default and keyed to no usage mark; CI is never cut for budget. *(Amended by ADR-0011, 2026-12-06.)* *(2026-12-11, [#216](https://github.com/AndriiZakopets/pet-game/issues/216): the repository is public, so standard GitHub-hosted runners cost no minutes; no workflow here uses a larger runner; the monthly look has nothing to watch while that holds.)*

### Abuse protection

- Rate limits live in the room-server shell as pure functions over a passed-in clock, with one config module of constants. Per process, in memory, keyed by a daily-salted IP hash or `playerId`; cross-process caps (VM hours, egress, brake) in Firestore. Limits as in research 010 → section 3, among them:
  - create room 5/min and 20/hour per IP, 3 open rooms per `playerId`; realtime lobbies 3/hour per IP;
  - code lookups and joins 10/min and 60/hour per IP; **600 failed lookups per hour per lineage**, counted across all processes and revisions (in memory, flushed to `ops/lookup-failures-<hour>` every 10 s while the local count is above 0); every failed lookup checks last-read global + local unflushed ≥ 600, and code lookups are capped at 20/s per process, so the only overshoot is ≤ 200 guesses per other process of the lineage per hour (in practice only during a revision rollover); past it, every code lookup in the lineage answers 429 until the hour ends (≈ one lucky guess in 3.4 years with 50 live rooms). Existing members' `resume` is unaffected. Code resolution is answered on the main URL and a preview's own `pr-<n>` tag only, never on a `b-<build>` tag;
  - event-driven messages 20/s (burst 40, ≤ 4 KB), realtime inputs 300/s, oversize closes the socket; 20 sockets per IP per process.
- IPs and their hashes are never logged or stored.
- No Cloud Armor and no load balancer. Edge protection is Google's front end for `run.app` and Firebase Hosting.
- **Hardening (task-12):** security headers in `firebase.json` (CSP, HSTS, `nosniff`, `no-referrer`, `frame-ancestors 'none'`); CORS and WebSocket `Origin` allowlists; VM firewall 80/tcp, 443/tcp, 40000–40099/udp only, SSH through IAP with OS Login; per-workload service accounts; CAA records allowing only Let's Encrypt and Google's CA, in Cloudflare DNS for `game.snailz3.com` (owner action) and in each Cloud DNS environment zone.

### Domain, DNS, TLS

- Production web on `game.snailz3.com`, environments under it (final names in task-8 / task-12), served by Firebase Hosting with its managed certificate.
- The API stays on its `run.app` URL, read from `config.json`.
- The VM at `rt.<env subdomain>` through one Cloud DNS zone per project (ADR-0007). Let's Encrypt IP certificates stay the fallback.
- The domain's renewal is not a project cost: `snailz3.com` is the owner's personal domain (owner, 2026-12-06).

### Privacy

- **No analytics script, no cookies, no consent banner.** Product numbers come from server-side counters (rooms created, games started and finished, players per room, game, locale, duration, reconnects) in Cloud Monitoring.
- The `localStorage` identity is strictly necessary for the requested service (ePrivacy Art. 5(3) exemption); settings are the player's own.
- **Privacy page** in both locales, linked from every footer and the lobby, dated and versioned, with: operator and contact; data collected; device storage and how to clear it; purposes and legal basis; retention (rooms ≈ 24 h after close, logs 30 days, token replaced after 30 days unused); Google Cloud / Firebase as processor and data location; rights and how an anonymous player exercises them; no analytics, ads, sale or automated decisions; audience; change history (research 010 → section 5).

### Monthly cost

| Item | Monthly |
|---|---|
| Observability inside free tiers | $0 |
| Alert policies (≤ 3 references) | $0 until 2027-09-01, then ≤ $1.05 |
| Budgets, Pub/Sub, guard function, guard documents (incl. `ops/lookup-failures-<hour>`: ≤ 8,640 writes a day under an all-day attack, inside the 20,000 free) | $0 |
| Rate limits, no Cloud Armor | $0 |
| Cloud DNS (already in ADR-0007) | $0.40 |
| Domain renewal | not a project cost (owner's personal domain) |
| Analytics | $0 |

New spend: $0 now, ≤ $1.05 from 2027-09. Google Cloud stays ≈ $1.5 idle, $5.87–6.92 in the reference busy month and ≤ $8.01 at both caps, under G = C = $10.

## Consequences

**Easier**

- Problems show up as Error Reporting emails and a few alerts, for $0.
- A cost incident stops new rooms at once and ends running ones only after a 30-minute announced wind-down; the worst case is bounded by caps in code, not by billing lag.
- No new vendors: nothing to add to the privacy page beyond Google, and no banner.

**Harder**

- The room-server shell owns rate limiting, the VM-hour cap and the egress guard: more code and tests in task-12.
- C is its own ceiling, $10 a month (up to $15 only by an owner decision in a PR), independent of the AI subscription, so neither the subscription price nor VAT on it changes the caps. With C = $10 the reference busy month leaves ≈ $1.6–2.6 below the brakes. *(Amended by ADR-0010, 2026-12-06: budget input independent of the AI subscription; the VAT contingency is removed.)*
- Alert policies start costing money on 2027-09-01; the reference count must stay small.
- After a cap or brake, games in progress end within 30 minutes (announced); that is the price of a bounded bill.
- A flood of bad codes can block joins by code for up to an hour (the price of a hard enumeration cap); members already in rooms are unaffected.
- The kill switch can delete resources when it fires; the IaC state bucket must be recoverable from elsewhere.

**Follow-ups**

Copied into each task's Notes on acceptance (2026-12-06).

- **task-12:**
  - `infra/bootstrap/`: budgets `infra-total` (G = $10), `prod` ($7), `nonprod` ($1.50) with the thresholds above, topic `budget-alerts`, Cloud Run spend-cap budgets ($1 / $0.50), CPU quota changes (4 / 2 vCPUs); the guard function and its identity (brake at each project budget; kill switch at G in `SIMULATE_DEACTIVATION` mode until tested in nonprod; narrowest role that can unlink billing).
  - Logging: `_Default` exclusion for Cloud Run request logs, 30-day retention, the VM's containers logging through COS's logging agent (amended 2026-12-11; was Docker `gcplogs`).
  - Custom metrics, dashboards, ≤ 3 alert metric references, uptime checks on web and `/health`.
  - `/api/client-errors`; server errors with stacks.
  - VM-hour cap (80 h / 12 h; "busy" and wind-down from cap − 0.75 h), egress guard (160 / 20 GiB), brake flag; all use the lobby's "busy" state.
  - Supervisor: `cert_days_left` at boot, `ERROR` on renewal failure.
  - Hardening checklist, including CAA records in the Cloud DNS zones; confirm Firebase Hosting sets no cookies.
- **task-50:** the wind-down as a room close cause in `room-core` (forced Ended with reason `server-limit`, beyond ADR-0017's empty or inactive), the 20/30-minute deadline with its safe-point rule; tests in the functional core.
- **task-51:** the rate limits of research 010 → section 3; daily-salted IP hashes in memory only (never logged or stored); the per-lineage failed-lookup counter (`ops/lookup-failures-<hour>`) with refusal until the hour ends and the 20 lookups/s per-process cap; the `Host` check that keeps code resolution off `b-<build>` tags.
- **task-53:** the guard reasons for "busy" (VM-hour cap, egress guard, brake) next to capacity; the wind-down banner with its countdown announced through an ARIA live region; i18n strings in uk and en ("The game servers are pausing to stay within budget. This game ends in N minutes.", "ended: server limit reached"); an `ERROR` log line when a guard causes "busy".
- **task-40:** the privacy page with the ten required parts (research 010 → section 5); contact address, audience and legal-basis wording chosen when the page is drafted; no cookies, no analytics script; IPs used only in memory.
- **task-8:** final environment hostnames under `game.snailz3.com`; the Actions usage signals are ADR-0008's 80 % (monthly look) and GitHub's 90/100 % email. (Amended by ADR-0011: the CI levers are optional optimisations, off by default, not keyed to these marks; CI is never cut for budget.)
- **task-6:** C = $10 with Claude Pro monthly; if VAT applies, recompute the budgets and caps here (amended by ADR-0010).
- **task-9:** the Cloud Monitoring / Logging MCP access stays read-only for agents.
- **task-11:** lint or review rule against log calls in tick and message hot paths; metric label allowlist.
- **Owner actions:** CAA record for `game.snailz3.com` in Cloudflare DNS; GitHub included-usage alerts on; apply `infra/bootstrap/` (budgets, guard, kill switch) as task-12 prepares it.

**Revisit if**

- Alerting prices are confirmed for 2027-09 (notice 90 days ahead): recount references.
- Custom metrics pass 100 MiB a month, or logs pass 25 GiB in a project.
- Scripted abuse gets past the in-app limits: add App Check.
- The brake fires during ordinary use: raise caps or C.
- GitHub spend becomes non-zero (Pro): subtract it from C and recompute G and the project budgets.
- Accounts arrive (Phase E): privacy page and data inventory change.
- The realtime pool needs a bigger machine than t2d-standard-1, or the VM-hour cap is raised: recompute the cost table (cap cost < project budget < G).

## Owner's verdict

- **2026-12-06: accepted.**
  1. **Kill switch: yes.** Bills must never exceed the limit, and warnings can be missed. It is tested in nonprod in simulation mode before it is armed.
  2. **The domain `snailz3.com` is the owner's personal domain**, not a project cost: its renewal is out of the budget, so G = C − GitHub spend (G = $10 today).
  3. **C = $10:** Claude Pro billed monthly at $20 (ADR-0010). Whether 20 % VAT applies stays unverified; if it does, budgets and caps are recomputed (amended by ADR-0010).
  4. **VM-hour caps 80 h prod / 12 h nonprod**, project budgets $7 / $1.50, as recommended.
  5. **The brake is lifted only by the owner.**
  6. **GitHub:** the 90/100 % included-usage email is an extra signal next to ADR-0008's 80 % Revisit-if trigger. CI is not limited by the budget: if the allowance runs out, the owner makes the repository public or buys GitHub Pro.
  7. **Privacy page:** the required parts as recommended; the wording is drafted in task-40.
  8. The 30-minute wind-down accepted as proposed.

## Revision log

- 2026-12-06, accepted (see Owner's verdict).
- 2026-12-11, amended in place ([#143](https://github.com/AndriiZakopets/pet-game/issues/143), PR #214, ADR-0025's rule; decided by agent, owner to confirm): the VM's containers log through COS's logging agent and Docker's json-file driver instead of `gcplogs`, which left JSON lines unparsed.
- 2026-12-10, amended in place ([#155](https://github.com/AndriiZakopets/pet-game/issues/155), ADR-0025's rule): Cost guards item 6 follows ADR-0011 (CI levers optional, never keyed to a usage mark); the budget consequence follows ADR-0010 (C independent of the AI subscription, no VAT contingency).
