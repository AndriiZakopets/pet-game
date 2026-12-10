# ADR-0006: Technology stack

- **Status:** Accepted (2026-12-05). Amended by [ADR-0017](0017-platform-room-runtime.md) (Accepted 2026-12-05): rooms keep a durable room record in a shared store from the start (see Storage). Amended by [ADR-0024](0024-web-router.md) (Accepted 2026-12-08): router (React Router 8 in declarative mode; fills "Router chosen in task-12"). Amended by [ADR-0027](0027-release-pipeline-as-built.md) (Accepted 2026-12-10): images are bundles.
- **Date:** 2026-12-05
- **Research:** [docs/research/002-stack.md](../research/002-stack.md); spike in [prototypes/stack-spike/](https://github.com/AndriiZakopets/pet-game/tree/45c737adffdd824b1009a4b44d1a9772504aff8e/prototypes/stack-spike/) (deleted by [#137](https://github.com/AndriiZakopets/pet-game/issues/137); the link points at the last commit that had it)

## Context

Task-2 picks the languages, frameworks and libraries for the platform web app, the game server, game rendering, shared code, i18n and testing. The forces:

- **Netcode (ADR-0005).**
  - A 256 Hz fixed tick and a binary delta codec.
  - WebRTC DataChannel first, with WebSocket as the fallback.
  - Every client re-simulates the whole world, so client and server must run **one** simulation.
- **FCIS (ADR-0014).** Pure core packages, enforced by tooling. Property-based and mutation testing on the core.
- **Product baseline (ADR-0004).**
  - HTML menus and HUD, WCAG 2.2 AA.
  - ICU plurals for Ukrainian and English, switchable at runtime.
- **Owner's direction.**
  - The server runs on Node.
  - JavaScript-family code is **TypeScript 7**.
  - pnpm workspaces with one lockfile.
  - Rust/WebAssembly is not chosen now (task-16).
- **Budget and team.** ≤ $30/month in total, and a solo developer working through AI agents.

**State of TypeScript 7 (2026-12-05).**

- **Releases.** TS 7.0.2 is stable (2026-07-08) and 7.1 is at RC.
- **No JavaScript API in 7.0.**
  - typescript-eslint does not support TS 7.
  - oxlint's `tsgolint` gives stable type-aware linting on the TS 7 checker.
  - Vite, Vitest and Node strip types without loading `typescript`.
- **Spike.** The spike ran the whole proposed stack on a TS 7-only install. It needed one scoped shim, for Stryker.

## Options considered

Per area; full comparison, versions and sources in the research report.

1. **Language.**
   - **TypeScript 7 end to end** (chosen).
   - Rust server + WASM simulation: deferred to task-16 triggers. No latency gain; a second toolchain.
   - Go, Elixir, C#: they cannot share the simulation with the browser except through heavy WASM.
2. **Runtime.**
   - **Node 26 LTS, running `.ts` directly** (chosen).
   - Bun or Deno: excluded by the owner.
3. **Monorepo tooling.**
   - **pnpm 12 + catalogs + Turborepo 2** (chosen).
   - Nx: heavier.
   - Plain `pnpm -r`: no caching, so it costs more CI minutes.
   - Yarn PnP: friction.
4. **Platform UI.**
   - **React 19 + React Aria Components** (chosen).
   - Preact 11: about 60 KB smaller; React Aria compatibility unverified.
   - Svelte 5: smaller, but a thinner accessibility and i18n ecosystem and less agent fluency.
   - Solid 2: three weeks old.
   - Vue: TS 7 cannot type-check `.vue` templates yet.
5. **Game rendering.**
   - **PixiJS 8 as a pure renderer** (chosen).
   - Phaser 4: owns the loop, scenes and input.
   - Raw Canvas 2D: the fallback.
   - Godot 4.7 web export: cannot run the TypeScript simulation, and C# web export is unsupported.
6. **Game server.**
   - **Custom server, UDP-first: WebRTC DataChannel (`node-datachannel`) with WebSocket (`ws`) fallback** (chosen), as in ADR-0005 and the task-14 live test.
   - Colyseus 0.18: no WebRTC (UDP) transport, and `Predict` follows the own-player-only model the owner rejected.
   - geckos.io: lightly maintained.
   - uWebSockets.js: not on npm.
7. **Validation.**
   - **Zod 4** (chosen).
   - Valibot: smaller, less agent familiarity.
   - TypeBox, ArkType 3.
8. **i18n.**
   - **FormatJS** (chosen).
   - Lingui 6: smaller, source-string-first.
   - i18next: not ICU by default.
   - Paraglide 3: reloads the page on locale switch by default.
9. **Lint and format.**
   - **oxlint + tsgolint** for lint (chosen); formatter **oxfmt** (chosen).
   - ESLint + typescript-eslint: no TS 7.
   - Biome: partial type inference.
   - oxfmt: Prettier-compatible (identical output in the spike), same Oxc toolchain, built-in import sorting; still 0.x, no Prettier plugins.

Why each alternative was rejected: research report → "Why the alternatives were rejected".
10. **Tests.**
    - **Vitest 5, fast-check 4, StrykerJS 10, Playwright + axe, Node bot scripts** (chosen).
    - `node:test`, Jest 30, k6, Artillery, Cypress, WebdriverIO.
11. **Storage.**
    - **None now, behind a port** (chosen).
    - Firestore or another service: when it is needed (task-3).

All options are free and open source. The stack adds **$0/month**.

## Decision

### Language and compiler

- **TypeScript 7** (`typescript@7`) for all code; move to 7.1 when it is stable.
- **tsconfig.** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `.ts` import extensions, `types: []` by default.
- **No `enum`, runtime `namespace` or parameter properties.** They are not erasable syntax.
- **Type checking.** `tsc -b` over project references; each project uses `emitDeclarationOnly` with an `outDir`.
- **TS 6 API shim.** Only a tool that still needs the TS 6 API gets it, scoped through pnpm `packageExtensions` as `typescript` → `@typescript/typescript6`. Today that is only Stryker. Each shim is removed when its tool supports TS 7.

### Runtime

- **Node 26 LTS** for servers, scripts and tests.
- **The server runs its `.ts` sources directly** through Node type stripping during development and tests. Its deploy images are esbuild bundles of one entry each, because Node does not strip types under `node_modules`; `pnpm deploy` remains only for the realtime image's `node-datachannel` native module. *(Amended by ADR-0027, 2026-12-10: images are bundles.)*

### Monorepo

- **pnpm 12 workspaces.**
  - One lockfile.
  - Catalogs pin one version per dependency.
  - `workspace:` links between packages.
  - Supply-chain defaults stay on: `minimumReleaseAge`, `allowBuilds`.
- **Turborepo 2** for the task graph, caching and `--affected` runs.
- **Workspace packages are consumed as TypeScript source** (`exports` → `src/index.ts`), with no per-package build.

### Platform UI

- **React 19** on Vite 8, as a static SPA.
- **React Aria Components** for interactive widgets.
- **Router:** React Router 8 in declarative mode (`BrowserRouter`, `Routes`, `Route`). *(Amended by ADR-0024, 2026-12-08: fills the router left to task-12.)*
- **The game bundle is lazy-loaded** on the game route.

### Game client

- **PixiJS 8 as a pure renderer** behind a thin render port. `autoStart: false`; we call `render()`.
- **Our own loop, fixed step, physics and input actions.**
- **Menus, HUD and dialogs are React/HTML over the canvas.**

### Game server

- **A custom room server on Node, UDP-first.**
  - `node-datachannel` for WebRTC DataChannel (unordered, no retransmits: UDP), the primary game channel.
  - `ws` for WebSocket (TCP), the fallback when a DataChannel cannot open.
  - Both sit behind the transport port from ADR-0005.
- **No game-server framework.**
- **Room lifecycle, reconnect and the HTTP surface** follow task-13.

### Shared code

- **Pure core packages:** simulation, rules, protocol codec, platform domain logic. Enforced by three layers:
  1. pnpm strict dependencies;
  2. `types: []` (no Node types);
  3. oxlint `no-restricted-imports` and `no-restricted-globals` overrides on core paths.
- **Simulation math is integer or fixed-point.** Implementation-approximated `Math` functions are banned in core.

### Validation

- **Zod 4** for every untrusted JSON or HTTP message and for config, at the shell boundary.
- **The binary game codec is hand-written, bounds-checked and fuzzed** with fast-check.

### i18n

- **FormatJS with ICU MessageFormat.**
  - `react-intl` in UI.
  - `@formatjs/intl` in game and canvas code, with the same catalogs.
- **Catalogs.** One JSON catalog per package and locale, with explicit message IDs. `uk` is the source locale.
- **CI.**
  - `formatjs verify --missing-keys --extra-keys --structural-equality`.
  - `eslint-plugin-formatjs` rules through oxlint JS plugins.
- **Formatting** goes through `Intl`, including language names via `Intl.DisplayNames`.

### Lint and format

- **oxlint** with `--type-aware` (oxlint-tsgolint).
- **Formatter: oxfmt**, version pinned exactly and upgraded in its own commit; Prettier is the fallback (`oxfmt --migrate=prettier` works both ways).

### Tests

- **Vitest 5** for unit, simulation, contract and integration tests, with V8 coverage.
- **fast-check 4** with `@fast-check/vitest` for property-based tests.
- **StrykerJS 10** with the vitest runner on core packages, incremental on PRs.
- **Bots.** Headless bot players are Node scripts that reuse our own client, protocol and simulation packages.
- **End-to-end.** Playwright with `@axe-core/playwright` in Chromium, Firefox and WebKit, one browser context per player.

### Storage

- **A durable room record from the start.** The live room state lives in its process, and snapshots are binary blobs moved by the room runtime; each room also keeps a room record (members, status, last activity, the safe-point snapshot) in a shared store behind the `RoomStore` port, because joins must work across pools and builds. ADR-0007 picks Firestore for it. *(Amended by ADR-0017, 2026-12-05: replaces "no database now".)*
- **Other persistent data goes behind a port** too; the service is picked when it is needed.

## Consequences

**Easier**

- **One language and one simulation everywhere.** The spike showed the same 25,600-tick replay hashes identically on Node, Chromium, Firefox and WebKit.
- **Little build machinery.** No server build, no per-package builds and fast native type checking (`tsc -b` ≈ 1.6 s on the spike). Lint is 12–18× faster than ESLint with type information.
- **Core purity is enforced** by the compiler and the linter, not by review.
- **Agents get strong feedback:** strict types, typed message IDs, lint and mutation scores.
- **Every choice is free.**

**Harder**

- **TS 7 is new.** We work around tools that still expect the TS 6 API (Stryker today) and lose type-aware typescript-eslint rules until it supports TS 7.1. oxlint covers about 60 of its ~62 type-aware rules.
- **Erasable syntax only.** No `enum`s: use `as const` objects and union types.
- **We own the room server:** tick loop, codec, reconnect and transports. This is deliberate (ADR-0005), and task-14 already ran this shape live.
- **React adds about 66 KB gzip** to the platform shell. The KB budget is set in task-11.
- **oxlint JS plugins are alpha.** If `eslint-plugin-formatjs` breaks there, run it in a small ESLint pass without type information instead.

**Follow-ups**

- **task-3:**
  - container image with sources and `node_modules` (`pnpm deploy`);
  - glibc base image for the `node-datachannel` prebuild;
  - storage service when one is needed.
- **task-4:**
  - Turborepo cache in CI;
  - persisting Stryker's incremental file.
- **task-8:** Playwright WebKit dependencies on Linux CI.
- **task-11:** concrete rules from this stack:
  - the core bans, including a `Math` function ban;
  - formatjs rules and `formatjs verify`;
  - coverage and mutation thresholds;
  - the shell KB budget;
  - optionally dependency-cruiser.
- **task-12:**
  - router choice;
  - the real skeleton, replacing the spike;
  - delete or archive `prototypes/stack-spike/`.
- **task-16:** compares a Rust/WASM simulation against this TypeScript one if a trigger fires ([#30](https://github.com/AndriiZakopets/pet-game/issues/30); closed as not planned, owner 2026-12-07; reopen it if a trigger fires).

**Revisit if**

- typescript-eslint ships TS 7.1 support and we need a rule oxlint lacks;
- Stryker's TS 7 support leaves experimental (drop the shim);
- oxfmt changes output in a way that churns diffs, or we need a Prettier plugin (switch to Prettier);
- the shell's KB budget can't be met with React (switch to Preact 11);
- PixiJS gets in the way of the fixed-step loop (fall back to raw Canvas 2D or WebGL2 behind the render port);
- a task-16 trigger fires.

## Owner's verdict

- **2026-12-05, first review:**
  - React for the platform UI: accepted as recommended.
  - FormatJS for i18n: accepted as recommended.
  - TS 6 API shim scoped to Stryker: accepted, because it fits easily (one `packageExtensions` entry).
  - Formatter: the owner asked what oxfmt is. Explanation added to the report (section 10).
  - The owner asked why alternatives were rejected. Reasons added to the report ("Why the alternatives were rejected").
  - The owner asked whether the server drops UDP. It does not: the server is WebRTC DataChannel (UDP) first, with WebSocket fallback, per ADR-0005. The wording is clarified.
- **Accepted (2026-12-05):** with oxfmt as the formatter, as recommended after the explanation.

## Revision log

- 2026-12-05, accepted (see Owner's verdict).
- 2026-12-10, amended in place ([#155](https://github.com/AndriiZakopets/pet-game/issues/155), ADR-0025's rule): Storage states the durable room record behind `RoomStore` (ADR-0017, store per ADR-0007); Platform UI names the router (ADR-0024).
- 2026-12-10, amended by ADR-0027 (Accepted): Runtime states that deploy images are esbuild bundles (#141).
