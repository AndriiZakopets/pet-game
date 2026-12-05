# ADR-0016: Google Cloud is the only hosting platform

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

Alternatives were discussed (Cloudflare Workers + Durable Objects, Fly.io, budget VPS). Hybrids were ruled out: one platform for static site, API/lobby, game rooms and storage keeps infrastructure code, secrets, MCP servers and monitoring in one place.

## Decision

Everything runs on Google Cloud. The owner chose it for its breadth of services, flexibility, documentation and MCP support. Which Google Cloud services to use (Cloud Run, Compute Engine, Firebase Hosting, Firestore, …) is decided in task-3, within the budget in `docs/VISION.md`.

Code hosting and CI stay on GitHub (task-4).

## Consequences

- One IAM model, one billing account with budget alerts, one set of MCP servers and IaC providers.
- Room routing and session-safe deploys must be solved with Google Cloud primitives (e.g. Cloud Run revision tags); task-3 proves the approach.
- Revisit only if task-3 shows the session-safety requirement cannot be met within budget on Google Cloud.
