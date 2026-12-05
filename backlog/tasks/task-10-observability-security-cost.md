---
id: task-10
title: Plan observability, security hardening and cost guards
status: To Do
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

- [ ] Logging, metrics, tracing and error tracking choices with free-tier limits (Cloud Logging/Monitoring/Error Reporting vs Sentry etc.).
- [ ] Budget alerts at 50/90/100% and a hard stop mechanism (e.g. instance caps, automated disable on budget breach) with how it affects live rooms.
- [ ] Abuse protection: rate limiting placement and limits (room codes are decided in ADR-0017: 6 characters, ≈ 29.7 bits, rate-limited joins), Cloud Armor or cheaper alternative, cost of each.
- [ ] Domain/DNS/TLS options with cost (custom domain vs free hosting subdomain).
- [ ] Privacy: analytics approach without consent banners if possible; privacy page requirements.
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

- From ADR-0008 (Accepted): watch GitHub Actions usage against the free allowance ($12 ≈ 2,000 Linux 2-core minutes/month); alert at 80 %, then run e2e once per PR, and if that is not enough the owner chooses GitHub Pro or a public repository (no Cloud Build). Keep the account without a payment method (or with a $0 stop budget) so CI never bills.
- From ADR-0007 (Accepted 2026-12-06): budget alerts per project; Standard-tier egress (200 GiB free) and Cloud Run free-tier usage; Cloud Run billable instance time (task-20: 20–30 s after the last socket); certificate renewal failures on the realtime VM; capacity-limit hits (the lobby's "busy" state).
