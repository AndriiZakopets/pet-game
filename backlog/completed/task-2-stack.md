---
id: task-2
title: Choose the technology stack
status: Done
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

- [x] Covers: language(s); monorepo tooling (monorepo itself is decided, ADR-0015); platform UI framework; game rendering (e.g. PixiJS, Phaser, raw canvas/WebGL); game server framework (e.g. Colyseus vs custom WebSocket server); runtime (Node vs Bun vs other); schema validation; i18n library with ICU plurals (e.g. i18next, FormatJS, Lingui, Paraglide); lint/format; unit, property-based (e.g. fast-check), mutation (e.g. Stryker), e2e and bot test tooling; storage if any.
- [x] Stack fits functional core / imperative shell (ADR-0014): core packages can be kept free of I/O and framework imports.
- [x] Each choice weighed for AI-agent friendliness (training data, docs quality, type feedback), maintenance status, bundle size, fit with the netcode model.
- [x] At least one non-TypeScript alternative evaluated for the server and one engine alternative (e.g. Godot web export) for the client.
- [x] Confirms the stack supports: deterministic shared simulation, HTML overlays for menus/HUD (accessibility), runtime locale switching.
- [x] Proposed ADR drafted; owner's verdict recorded. *(ADR-0006 Accepted 2026-12-05)*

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

### Evidence (2026-12-05)

- **Coverage of every listed area.** `docs/research/002-stack.md` → "Options by area", sections 1–12. Each area is decided in `docs/adr/0006-stack.md` → "Decision".
- **FCIS fit.** Research section 7 and the ADR's "Shared code". The spike enforces core purity three ways:
  - pnpm strict dependencies;
  - `types: []`, which makes `tsc` fail with TS2591 on `node:fs`;
  - oxlint overrides. A planted `node:fs` import, `Date.now()` and a floating promise in `packages/sim` were all reported by `oxlint --type-aware` (`prototypes/stack-spike/README.md` → Results).
- **AI-agent friendliness, maintenance, bundle size and netcode fit.** Every option table lists its latest version and date. Bundle sizes come from the spike's Vite 8 build (react-dom ≈ 66 KB, FormatJS ≈ 17 KB, Pixi core ≈ 74 KB gzip).
- **Alternatives.**
  - Non-TypeScript servers: Rust, Go, Elixir and C# (research section 1, "Non-TypeScript").
  - Engine alternative: Godot 4.7 web export (research section 5).
- **Deterministic shared simulation.** `pnpm e2e` in the spike gives 9/9 passed. The 25,600-tick, 8-player replay hashes to `13319378` on Node 24.23, Chromium 159, Firefox 159 and WebKit 27.2.
- **HTML overlays.** The same e2e run passes: an HTML HUD over the Pixi canvas, with zero axe violations at WCAG 2.2 AA in all three engines.
- **Runtime locale switching.** The same e2e run passes: Ukrainian "8 гравців у кімнаті" switches to "8 players in the room", and `<html lang>` updates, with no reload.
- **TypeScript 7 tooling, checked at decision time.**
  - Spike: `tsc -b` 7.0.2, `oxlint --type-aware`, Vitest 5.1.2, a Vite 8.4.1 build, Playwright 1.65.2, and Stryker 10.1.1 at a 100% mutation score.
  - Stryker runs through a scoped TS 6 API shim; see the spike README → "Workarounds found".
  - typescript-eslint does not support TS 7 yet (research → "Facts that shape every choice").

### Decisions made while working

- **No game-server framework.** Colyseus 0.18 has no WebRTC transport, and its `Predict` follows the ADR-0005 option-1 model. The custom `ws` + `node-datachannel` server matches what task-14 ran live.
- **oxlint replaces ESLint.** typescript-eslint cannot type-check against TS 7.0.
- **FormatJS over Lingui and Paraglide.**
  - FormatJS keeps explicit IDs, with Ukrainian copy in locale files.
  - Paraglide reloads the page on locale switch by default.
- **Throwaway spike** at `prototypes/stack-spike/`, to be deleted or archived in task-12.

### Owner's first review (2026-12-05)

- Accepted: React, FormatJS, and the TS 6 API shim scoped to Stryker.
- Asked what oxfmt is: research section 10 now explains it and compares it with Prettier; spike README → "Formatter comparison". Owner then chose oxfmt (ADR-0006 Accepted).
- Asked why the alternatives were rejected: new research section "Why the alternatives were rejected".
- Asked whether the server drops UDP: it does not. The server is WebRTC DataChannel (UDP) first with WebSocket fallback; "no WebRTC" referred to Colyseus. Wording clarified in research section 6 and the ADR.

