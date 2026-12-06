---
id: task-10
title: Plan observability, security hardening and cost guards
status: Done
phase: A
labels: [research, infra, security]
dependencies: [task-3]
created: 2026-12-05
---

## Goal

Make sure problems are visible, abuse is contained and the cloud bill can never exceed the budget.

## Context

- `docs/VISION.md` (budget), `docs/standards/security-privacy.md`, `docs/standards/engineering.md` (observability)
- ADR from task-3

## Deliverables

- `docs/research/010-observability-security-cost.md`
- `docs/adr/0013-observability-security-cost.md` (Accepted 2026-12-06)

## Acceptance criteria

- [x] Logging, metrics, tracing and error tracking choices with free-tier limits (Cloud Logging/Monitoring/Error Reporting vs Sentry etc.).
- [x] Budget alerts at 50/90/100% and a hard stop mechanism (e.g. instance caps, automated disable on budget breach) with how it affects live rooms.
- [x] Abuse protection: rate limiting placement and limits (room codes are decided in ADR-0017: 6 characters, ≈ 29.7 bits, rate-limited joins), Cloud Armor or cheaper alternative, cost of each.
- [x] Domain/DNS/TLS options with cost (custom domain vs free hosting subdomain).
- [x] Privacy: analytics approach without consent banners if possible; privacy page requirements.
- [x] Proposed ADR drafted; owner's verdict recorded. (ADR-0013 → Owner's verdict, 2026-12-06: accepted.)

## Notes

- From ADR-0008 (Accepted): watch GitHub Actions usage against the free allowance ($12 ≈ 2,000 Linux 2-core minutes/month); alert at 80 %, then run e2e once per PR, and if that is not enough the owner chooses GitHub Pro or a public repository (no Cloud Build). Keep the account without a payment method (or with a $0 stop budget) so CI never bills.
- From ADR-0007 (Accepted 2026-12-06): budget alerts per project; Standard-tier egress (200 GiB free) and Cloud Run free-tier usage; Cloud Run billable instance time (task-20: 20–30 s after the last socket); certificate renewal failures on the realtime VM; capacity-limit hits (the lobby's "busy" state).

### Work log (2026-12-06)

Evidence for the criteria (research 010 = `docs/research/010-observability-security-cost.md`):

- Logging, metrics, tracing, errors: research 010 → Facts "Observability prices" and Options section 1 (four options, free-tier limits: 50 GiB logs/project, 150 MiB custom metrics/billing account, alerting free until 2027-09-01 then $0.35 per metric reference, 2.5 M spans, Error Reporting free; Sentry free 5k errors). ADR-0013 → Decision "Observability".
- Budget alerts and hard stop: research 010 → section 2 (table of five guards with their effect on live rooms; VM-hour cap and egress guard; budgets 50/90/100 % actual + 100 % forecast; cost brake; Cloud Run spend caps; kill switch). ADR-0013 → "Cost guards". The ADR-0007 follow-ups (egress, Cloud Run free tier, billable instance time, certificate renewal, capacity hits) are in research 010 → section 1 "Signals to watch".
- Abuse protection: research 010 → section 3 (five options with costs: in-app $0, Cloud Armor Standard + ALB ≈ $26+, Enterprise ≈ $200+, Cloudflare $0, App Check $0 to 10k; limits table; enumeration estimate for ADR-0017's codes).
- Domain/DNS/TLS: research 010 → section 4 (four options with costs).
- Privacy: research 010 → section 5 (five analytics options; ePrivacy Art. 5(3) exemption; ten privacy-page requirements).
- ADR-0008 follow-up (Actions usage): research 010 → section 6 and ADR-0013 → Decision → Cost guards item 6: ADR-0008's 80 % Revisit-if trigger is unchanged; GitHub's 90/100 % included-usage email is an extra signal; CI is not limited by the budget (owner).

Nothing was created in any cloud or GitHub account. Budgets, alerts, spend caps, quotas, the guard function and the GitHub usage alert are owner actions or task-12 work (ADR-0013 → Follow-ups).

Decided by agent (2026-12-06), owner to confirm:

- The research uses C = $30 − AI subscription as the infrastructure ceiling, G = C − spend outside Google Cloud as the Google Cloud budget, and C = $10 / G = $9 in examples, until task-6 picks the subscription.
- Proposed rate-limit numbers, project budgets (prod $7, nonprod $1.50 at C = $10), egress shares (160/20 GiB) and Cloud Run spend caps ($1/$0.50) are starting values for task-12 to tune, not final. The rule they follow (cap cost < project budget, sum of project budgets < G) is part of the ADR.
- The ADR is titled "Observability, abuse protection and cost guards".

Owner questions (ADR-0013 → Owner's verdict): kill switch; C until task-6; VM-hour cap; brake release; GitHub usage check (native 90 % email + monthly look vs a scheduled 80 % workflow); privacy-page contact, audience, legal basis, lawyer review; registrar and renewal price.

Unverified items are marked in research 010 (exclusions not billed, spend-cap launch stage, narrower role for the kill switch, Firebase Hosting cookies and transfer wording, Cloudflare UDP, GitHub scanning on a private Free repo, Plausible price, registrar).

On acceptance: copy ADR-0013 follow-ups into task-12, task-8, task-6, task-9, task-11 Notes; update `docs/standards/security-privacy.md` (rate limits, IP hashing, no analytics script, privacy-page contents) and `docs/standards/engineering.md` → Observability (log rules, metric labels, alert budget); add `Amended by ADR-0013: wind-down as a room close cause` to ADR-0017's status line (and its row in `docs/adr/README.md`); update `docs/adr/README.md` and `docs/ROADMAP.md`.

Docs sweep (2026-12-06):

- `git grep -n -i "cloud armor\|budget alert\|0013\|task-10\|privacy page\|analytics\|error reporting\|sentry"` (excluding completed tasks and research reports): hits in ADR-0007/0008/0016/0017, task-12, standards and prototypes all describe the open follow-up or are history; none contradicts a Proposed ADR. Changed: `docs/adr/README.md` (row 0013 Proposed), `docs/ROADMAP.md` (A10 "In review — ADR-0013 Proposed").
- The reserved-numbers lines (`docs/ROADMAP.md`, `docs/adr/README.md`, ADR-0014) stay true: 0013 is used by this task as reserved.
- Standards, VISION and `docs/GLOSSARY.md` unchanged until the owner accepts ADR-0013 (on acceptance add "cost brake", "kill switch", "VM-hour cap", "egress guard" to the glossary).

Review round 1 (2026-12-06), fixed:

- Cost numbers redone for one scenario (research 010 → section 2 → Cost model): t2d-standard-1 at $0.0561 per VM-hour; reference busy month $5.87 ($6.92 from 2027-09); VM-hour caps lowered to 80 h prod / 12 h nonprod so that cap cost ($6.64 / $1.37) stays under the project budgets ($7 / $1.50), which are the brake points; project budgets sum to $8.50 < G = $9, the kill switch. Alert references cut from 6 to 3 (≤ $1.05 from 2027-09). Research 003's $6.4 is explained as its pre-decision e2-standard-2 scenario.
- `infra-total` is G = C − non-Google spend (domain), not C.
- Failed-lookup cap is per lineage (Firestore counter flushed every 10 s) and refuses lookups (429) until the hour ends; estimate restated; tag URLs: code resolution only on the main URL and a preview's own tag.
- ADR-0008 amendment dropped: its 80 % Revisit-if trigger stays; GitHub's 90 % email is an extra signal.
- Idle cost written as ≈ $1.1 for both projects (≈ $1.5 with DNS).
- CAA for `game.snailz3.com` goes in Cloudflare DNS.
- Sweep: `git grep -n "6 metric\|2\.10\|2\.97\|120 h\|80 % of C\|0\.7 C\|Amended by ADR-0013"` over research 010, ADR-0013 and this task: no stale hits left.
- After rebasing onto ADR-0010 (Proposed: Claude Pro $20, VAT unverified), owner question 2 gives the C ≈ $6 case.

Review round 2 (2026-12-06), fixed:

- Wind-down: after the VM-hour cap or a brake, running rooms get a localized 30-minute notice and end at the next safe point after 20 min, at 30 min at the latest; the VM-hour cap starts it at cap − 0.75 h. Overshoot per event ≤ $0.08, inside the cap-to-brake margin. Decided by agent (2026-12-06), owner to confirm: N = 30 minutes, safe point after 20.
- Lookup counter: every failed lookup checks last-read global + local unflushed ≥ 600; a per-process 20 lookups/s cap bounds the overshoot at ≤ 200 guesses per other process per hour (only during rollover).
- Counter cost: flushes only when the local count is above 0; reads only in hours with local failures; ≤ 8,640 writes/day under an all-day attack, named in the $0 row.
- Cloud Run reaches the prod brake at $0.68 before its $1 spend cap when the VM is at its cap.
- This Notes line on ADR-0008 corrected.
- Sweep: `git grep -n "play to the end\|on to the end\|running rooms finish\|live ones finish\|3× and more\|Changes\` line"` over research 010, ADR-0013 and this task: only the quoted phrase inside the wind-down rationale remains.

Review round 3 (2026-12-06), fixed:

- "Busy" and the wind-down both start at cap − 0.75 h, so no room starts inside the window.
- A brake-triggered wind-down tail is paid from the brakes-to-kill-switch headroom (G − $8.50 = $0.50, two events ≤ $0.16 fit); the cap-to-brake margin is kept for the cap case.
- ADR-0013 gets a `Changes` line amending ADR-0017's lifecycle (wind-down close cause); task-12 and Phase C follow-ups name the `room-core` close cause, the i18n strings and the ARIA live-region countdown; added to "On acceptance" above.
- Enumeration with 800 guesses/hour: ≈ 2.5 years.
- "Cloud Run reaches the prod brake at $0.68" qualified as from 2027-09; before that the $1 spend cap fires first ($1.73 of room).

### Acceptance (2026-12-06)

Owner's verdict (ADR-0013 → Owner's verdict): kill switch kept (tested in nonprod in simulation mode first); `snailz3.com` is the owner's personal domain, so its renewal is out of the budget and G = C − GitHub spend = $10; C = $10 (Claude Pro monthly, VAT unverified); caps 80 h / 12 h and budgets $7 / $1.50; brake lifted only by the owner; GitHub 90/100 % email next to ADR-0008's 80 % Revisit-if, and CI is not limited by the budget (public repository or GitHub Pro if the allowance runs out); privacy page as recommended; the 30-minute wind-down accepted.

Done on acceptance:

- ADR-0013 → Accepted with the owner's verdict; G recomputed to $10 (headroom brakes → kill switch $1.50; new spend $0 now, ≤ $1.05 from 2027-09; VAT case C = G ≈ $6: prod $4.25 / nonprod $1.00, prod cap ≈ 37 h). Research 010 updated to the same figures, with the owner's answers.
- ADR-0017 status line: `Amended by ADR-0013: wind-down as a room close cause`; `docs/adr/README.md`: 0013 Accepted, 0017 "amended by 0007, 0013".
- Follow-ups copied into task-12, task-50, task-51, task-53, task-40, task-8, task-6, task-9, task-11 Notes. Conflicting text fixed: task-51 (IP hashes in memory only, never logged), task-40 (privacy-page IP wording), task-8 item 2 (80 % mark, not a task-10 alert).
- Proposed ADR-0011 and ADR-0012 follow-ups that named task-10 now say they go to task-12 (also noted in task-8, task-9 and task-12).
- Standards: `security-privacy.md` (rate limits, wind-down close cause, no analytics/cookies, IP handling and 30-day logs, privacy page parts) and `engineering.md` → Observability (stack, log rules, metric labels, alert budget, cost guards).
- `docs/GLOSSARY.md`: new "Cost guards" section (cost brake, kill switch, VM-hour cap, egress guard, wind-down).
- ROADMAP A10 → "Done — ADR-0013 Accepted"; this file moved to `backlog/completed/`.

Acceptance sweep (2026-12-06):

- `git grep -n "task-10"` outside completed tasks and research: hits in ADR-0007/0008 (accepted history, follow-ups fulfilled by ADR-0013), ADR-0011/0012 (redirected to task-12), task-8 (fixed), task-12 dependencies (kept), ADR-0017 consequence line (history), ROADMAP (updated).
- `git grep -n "0013.*Proposed\|ADR-0013 Proposed"`: none left in living docs.
- `git grep -n "G = \$9\|0\.87\|non-Google"` in research 010 and ADR-0013: only the domain-price fact kept for reference in research 010.
- `git grep -n -i "hashed IP\|IP only hashed\|short retention"` in open tasks: task-51 and task-40 fixed.
- VISION unchanged (budget constraint and infrastructure target still hold).
- After rebasing onto main (2026-12-06): `git grep -n "ADR-0013\|task-10"` found task-100's "ADR-0013 (Proposed, task-10)", now "Accepted 2026-12-06"; the task-11 and task-12 follow-ups were re-applied after the rebase conflict resolution.
