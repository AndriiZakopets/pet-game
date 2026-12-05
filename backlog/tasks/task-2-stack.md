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

From task-1 (ADR-0005, Proposed): the netcode needs a 128 Hz fixed tick, whole-world client re-simulation from exact server state, scheduled inputs relayed in snapshots, and a binary delta snapshot codec. JSON state sync would blow the budget at peak. Colyseus 0.18's `Predict` API documents only local-player prediction with interpolated remotes, so check whether Colyseus allows our model before choosing it over a custom WebSocket server. See `docs/research/001-netcode-architecture.md` → "Notes for later tasks".

From task-1 revision 4: a faster server language (Rust) gives no measurable latency gain. A 128 Hz tick for 8 players costs microseconds; latency is the network round trip plus tick waiting. What matters is timer stability: the Node prototype on a Linux VM showed tick lateness p99 0.33 ms. Weigh Rust only for rooms per machine, heavy physics, or one simulation shared with the browser through WASM. The prototype's WebRTC DataChannel server uses `node-datachannel`.

Owner's direction (2026-12-05, closing task-1):

- The game server with physics and netcode runs on **Node**.
- If the code is JavaScript-family, it must be **TypeScript 7**, the native compiler. Check its release status and tooling support (editor, lint, test runner, bundler) at decision time.
- Use **pnpm or Yarn workspaces** (recommendation: pnpm) as one monorepo with a single lockfile, not independent packages each with their own `package.json`/`node_modules`, as in `prototypes/netcode`.
  - pnpm: strict `node_modules` (no phantom dependencies), the `workspace:` protocol, catalogs for shared versions, and a content-addressed store.
  - Yarn Berry's Plug'n'Play has more compatibility friction.
- The netcode prototype is plain JavaScript on purpose: it is a throwaway spike (AGENTS.md → `prototypes/`). It decides nothing about the stack.
- Rust/WebAssembly is not chosen now. See task-16 for the triggers that would justify a spike. A Rust server would also need a WebAssembly client build, because the client re-simulates the shared present.
