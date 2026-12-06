---
id: task-10
title: Plan observability, security hardening and cost guards
status: In Progress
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
- `docs/adr/0013-observability-security-cost.md` (Proposed)

## Acceptance criteria

- [x] Logging, metrics, tracing and error tracking choices with free-tier limits (Cloud Logging/Monitoring/Error Reporting vs Sentry etc.).
- [x] Budget alerts at 50/90/100% and a hard stop mechanism (e.g. instance caps, automated disable on budget breach) with how it affects live rooms.
- [x] Abuse protection: rate limiting placement and limits (room codes are decided in ADR-0017: 6 characters, ≈ 29.7 bits, rate-limited joins), Cloud Armor or cheaper alternative, cost of each.
- [x] Domain/DNS/TLS options with cost (custom domain vs free hosting subdomain).
- [x] Privacy: analytics approach without consent banners if possible; privacy page requirements.
- [ ] Proposed ADR drafted; owner's verdict recorded. (Drafted; the verdict is pending.)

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
- ADR-0008 follow-up (Actions usage): research 010 → section 6; ADR-0013's `Changes` line proposes the 90 % native alert.

Nothing was created in any cloud or GitHub account. Budgets, alerts, spend caps, quotas, the guard function and the GitHub usage alert are owner actions or task-12 work (ADR-0013 → Follow-ups).

Decided by agent (2026-12-06), owner to confirm:

- The research uses C = $30 − AI subscription as the infrastructure ceiling and C = $10 in examples, until task-6 picks the subscription.
- Proposed rate-limit numbers, budget splits (prod 0.7 C, nonprod 0.3 C), egress shares (160/20 GiB) and Cloud Run spend caps ($3/$1) are starting values for task-12 to tune, not final.
- The ADR is titled "Observability, abuse protection and cost guards".

Owner questions (ADR-0013 → Owner's verdict): kill switch; C until task-6; VM-hour cap; brake release; GitHub 90 % vs 80 %; privacy-page contact, audience, legal basis, lawyer review; registrar and renewal price.

Unverified items are marked in research 010 (exclusions not billed, spend-cap launch stage, narrower role for the kill switch, Firebase Hosting cookies and transfer wording, Cloudflare UDP, GitHub scanning on a private Free repo, Plausible price, registrar).

On acceptance: copy ADR-0013 follow-ups into task-12, task-8, task-6, task-9, task-11 Notes; update `docs/standards/security-privacy.md` (rate limits, IP hashing, no analytics script, privacy-page contents) and `docs/standards/engineering.md` → Observability (log rules, metric labels, alert budget); add `Amended by ADR-0013` to ADR-0008 if question 5 is accepted; update `docs/adr/README.md` and `docs/ROADMAP.md`.

Docs sweep (2026-12-06):

- `git grep -n -i "cloud armor\|budget alert\|0013\|task-10\|privacy page\|analytics\|error reporting\|sentry"` (excluding completed tasks and research reports): hits in ADR-0007/0008/0016/0017, task-12, standards and prototypes all describe the open follow-up or are history; none contradicts a Proposed ADR. Changed: `docs/adr/README.md` (row 0013 Proposed), `docs/ROADMAP.md` (A10 "In review — ADR-0013 Proposed").
- The reserved-numbers lines (`docs/ROADMAP.md`, `docs/adr/README.md`, ADR-0014) stay true: 0013 is used by this task as reserved.
- Standards, VISION and `docs/GLOSSARY.md` unchanged until the owner accepts ADR-0013 (on acceptance add "cost brake", "kill switch", "VM-hour cap", "egress guard" to the glossary).
