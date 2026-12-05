---
id: task-2
title: Choose the technology stack
status: To Do
phase: A
labels: [research]
dependencies: [task-1]
created: 2026-12-05
---

## Goal

Pick languages, frameworks and libraries for the platform web app, the game server, the game client rendering, shared code, i18n and testing.

## Context

- `docs/VISION.md`, `docs/adr/0004-product-baseline.md`
- ADR from task-1 (netcode model)
- All of `docs/standards/`

## Deliverables

- `docs/research/002-stack.md`
- `docs/adr/0006-stack.md` (Proposed)

## Acceptance criteria

- [ ] Covers: language(s); monorepo tooling (monorepo itself is decided, ADR-0015); platform UI framework; game rendering (e.g. PixiJS, Phaser, raw canvas/WebGL); game server framework (e.g. Colyseus vs custom WebSocket server); runtime (Node vs Bun vs other); schema validation; i18n library with ICU plurals (e.g. i18next, FormatJS, Lingui, Paraglide); lint/format; unit, property-based (e.g. fast-check), mutation (e.g. Stryker), e2e and bot test tooling; storage if any.
- [ ] Stack fits functional core / imperative shell (ADR-0014): core packages can be kept free of I/O and framework imports.
- [ ] Each choice weighed for AI-agent friendliness (training data, docs quality, type feedback), maintenance status, bundle size, fit with the netcode model.
- [ ] At least one non-TypeScript alternative evaluated for the server and one engine alternative (e.g. Godot web export) for the client.
- [ ] Confirms the stack supports: deterministic shared simulation, HTML overlays for menus/HUD (accessibility), runtime locale switching.
- [ ] Proposed ADR drafted; owner's verdict recorded.

## Notes

Starting hypothesis: TypeScript end to end, pnpm workspaces + Turborepo, Vite + React for platform UI, PixiJS or Phaser for rendering, Colyseus or custom `ws` server on Node, Zod, Vitest, Playwright.
