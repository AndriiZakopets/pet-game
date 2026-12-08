# 002: Technology stack

- Task: task-2
- Date: 2026-12-05
- Outcome: [ADR-0006](../adr/0006-stack.md) **Accepted** (2026-12-05), with oxfmt as the formatter
- Spike: [`prototypes/stack-spike/`](https://github.com/AndriiZakopets/pet-game/tree/45c737adffdd824b1009a4b44d1a9772504aff8e/prototypes/stack-spike/) (throwaway; deleted by [#137](https://github.com/AndriiZakopets/pet-game/issues/137), the links point at the last commit that had it) — the proposed stack built and run end to end on 2026-12-05 versions

## Question

Which languages, frameworks and libraries do we use for:

- the platform web app;
- the game server;
- game rendering;
- shared code;
- i18n;
- linting and testing;
- storage, if any?

The stack must fit the decisions already made: the netcode model (ADR-0005), FCIS (ADR-0014), one monorepo (ADR-0015), Google Cloud (ADR-0016) and the product baseline (ADR-0004).

## Constraints that matter here

| Constraint | Source | What it means for the stack |
|---|---|---|
| Room server with physics and netcode on **Node** | Owner, closing task-1 | Server runtime is Node. Bun and Deno are out. A non-JS server is weighed only as an alternative. |
| JavaScript-family code must be **TypeScript 7** (the native compiler) | Owner | Every tool that type-checks or parses TS must work on a TS 7 install. |
| **pnpm** (or Yarn) workspaces, one lockfile | Owner | pnpm (recommended by the owner, confirmed below). |
| 256 Hz fixed tick, whole-world client re-simulation, scheduled inputs relayed in snapshots, custom binary delta codec, WebRTC DataChannel first with WebSocket fallback | ADR-0005 | The framework must let us own the tick, the wire format and the transport. The client and server must run **the same simulation code**. |
| Pure core, thin shell; property-based and mutation testing on the core | ADR-0014, `engineering.md` | Core packages must be importable with no I/O or framework, and tooling must enforce that. |
| HTML menus and HUD; WCAG 2.2 AA platform UI | ADR-0004, `accessibility.md` | The renderer must sit under an HTML layer. The UI framework needs a strong accessible component ecosystem. |
| ICU plurals (Ukrainian `one/few/many/other`), runtime switching, missing-key CI check, literal-string lint, per-game namespaces | `i18n.md` | The i18n library must have ICU syntax and CI tooling, and work from both React and canvas code. |
| ≤ $30/month in total | VISION | Only free, open-source tools. CI minutes matter, so caching and running only affected tasks matter. |
| Solo developer working through AI agents | VISION | Prefer tools with plenty of training data, good docs and strict type feedback. Prefer few moving parts. |

## Facts that shape every choice

### TypeScript 7 is stable, but its ecosystem is mid-migration

- **TS 7.0 shipped 2026-07-08.** It is the Go port. `npm i -D typescript` now installs 7.0.2 and the native `tsc`, with 8–12× faster full builds.
  - 7.1 reached RC on 2026-12-04, with stable expected "in the next two weeks".
  - TS 6.0 (2026-03-23) was the last JavaScript-based release and the bridge. It turned on `strict`, `module: esnext` and `types: []` by default, and deprecated `baseUrl`, `target: es5`, `moduleResolution: node10` and AMD/UMD. TS 7 turns those deprecations into hard errors.
- **TS 7.0 has no JavaScript API.** The package's main export is only the version. Unstable `typescript/unstable/*` entry points exist, and a supported API arrives with 7.1.
  - Microsoft ships `@typescript/typescript6` (6.0.2, with a `tsc6` binary) for tools that still need the old API.
  - Vue, Svelte and Angular template checking does not work on 7.0 yet.
- **typescript-eslint does not support TS 7.** Its peer range is `typescript >=4.8.4 <6.1.0` (8.74.0).
  - TS 7.1 support is a WIP PR (#12803), IPC-based, with no timeline. The maintainers expect no speed-up over TS 6.
  - Type-aware ESLint today therefore needs TS 6 kept alongside.
- **oxlint type-aware linting is stable on TS 7.** `oxlint-tsgolint` embeds the TS 7.0.2 checker (version 7.0.2009) and was declared stable on 2026-07-22. It covers about 60 of typescript-eslint's ~62 type-aware rules and runs 12–18× faster.
- **Tools that only strip types don't care which TS version is installed.** Vite 8 and Vitest 5 transpile with Oxc, and Node strips types natively. They never load `typescript`.
- **Editors.** VS Code needs the `TypeScriptTeam.native-preview` extension until built-in support lands ("within weeks" per the 7.0 announcement). Any LSP editor works.
- **The spike confirms it.** On a TS 7-only install, every tool works without workarounds except Stryker. Stryker works through a scoped shim that gives only Stryker the TS 6 API; see "Testing".

### Node

- **Node 26 is Active LTS** (since 2026-10-28, EOL 2029-04-30). Node 24 is in maintenance. There is no "Current" line until Node 27 (annual cycle from 27).
- **Type stripping is stable** (Stability 2) since v25.2.0 and v24.12.0, and unflagged since v23.6.0. `--experimental-transform-types` was removed in v26.
  - Limits: only erasable syntax (no `enum`, runtime `namespace` or parameter properties), explicit `.ts` import extensions, `import type`, and no stripping inside `node_modules`.
  - The spike confirmed that a workspace package reached through the pnpm symlink is *not* treated as `node_modules`: Node resolves the real path.
  - So the server can run `.ts` sources directly, with no build step.

## Options by area

Every option was checked for maintenance (latest release and date from the npm registry or GitHub, accessed 2026-12-05). "AI-agent friendliness" means:

- how much code agents have seen (popularity);
- docs quality;
- how much feedback the types and tools give when an agent gets something wrong.

### 1. Language

| Option | Fit | Notes |
|---|---|---|
| **TypeScript 7 end to end** | One language for server, browser, shared simulation, tests and tooling scripts. The same `step()` runs on Node and in every browser engine (spike: identical hash on Node 24, Chromium 159, Firefox 159, WebKit 27.2). | Owner's requirement. Write only erasable syntax so Node runs it directly (`erasableSyntaxOnly`, `verbatimModuleSyntax`). |
| Rust (server) + Rust→WASM (client simulation) | The strongest route to one simulation in two runtimes. Small binaries, no GC. | task-1 measured no latency gain: a tick costs microseconds. A second language means a second toolchain, CI path and code review burden. Parked behind triggers in task-16. |
| Go (server, Pion WebRTC v4.2.29) | Excellent WebRTC (Pion) and timers. | The client can't run Go except as a large WASM with a GC. Two simulations would drift. |
| Elixir/Phoenix (1.8.17, `ex_webrtc` 0.18) | Excellent for lobbies and presence. | The BEAM is a poor fit for a 256 Hz tight loop. The simulation can't be shared with the browser. |
| C#/.NET 10 (SignalR) | Mature server. | No WebRTC in SignalR. Godot 4 cannot export C# to the web, and Blazor WASM is heavy. |

**Takeaway.** ADR-0005 makes the client re-simulate the shared present every tick, so the client must run the server's simulation. Only TypeScript, or a language compiled to WASM (task-16), does that from one source.

### 2. Runtime

- **Node 26 LTS.** The owner's decision. It runs `.ts` directly and `node-datachannel` ships N-API prebuilds for it. A Linux VM measured p99 tick lateness of 0.33 ms (task-14). The spike ran 8 players at 0.31–0.34 µs per tick.
- **Bun 1.4.5 and Deno 2.9.8.** Out by the owner's decision. Whether `node-datachannel`'s native addon works under them is **unverified**.
- **Production build of the server.** Option (a) is none: ship the `.ts` sources and run `node src/main.ts`. Option (b) is a bundle with Rolldown or tsdown (0.23.8, still 0.x).
  - Option (a) has fewer moving parts. Stack traces map 1:1 to sources without source maps.
  - Task-12 verifies cold start on the chosen Google Cloud runtime.

### 3. Monorepo tooling (the monorepo itself: ADR-0015)

| Option | Latest | Fit | Cost |
|---|---|---|---|
| **pnpm 12 workspaces + catalogs** | 12.26.0 (2026-12-02); 11.x still patched | Strict `node_modules` (no phantom dependencies, which is itself a boundary check), the `workspace:` protocol, and catalogs in `pnpm-workspace.yaml` for one version per dependency. | Free |
| — pnpm supply-chain defaults | — | `minimumReleaseAge` 1 day by default, dependency build scripts blocked unless listed in `allowBuilds`, `blockExoticSubdeps`. These fit `security-privacy.md` → "Secrets and supply chain". | — |
| Yarn Berry (PnP) | — | More compatibility friction (owner's note). | Free |
| **Turborepo** (task runner) | 2.11.13 (2026-11-18), MIT | Task graph, local cache, `--affected` for CI. Config is one small `turbo.json`, so it is easy to drop. Remote cache is optional: Vercel's is free on all plans, or self-host any server implementing the open API. | Free |
| Nx | 24.1.1 (2026-12-03), MIT | More features (generators, project graph UI, module-boundary lint), but heavier and more opinionated. Nx Cloud has a free Hobby tier, then $29/month. | Free tier |
| Plain `pnpm -r` / `--filter` | — | The simplest option. It has `--filter "...[origin/main]"` for affected packages, but no caching, so CI repeats work on every run. | Free |

### 4. Platform UI framework

| Option | Latest | Size (min+gzip) | Accessibility ecosystem | AI-agent friendliness | Notes |
|---|---|---|---|---|---|
| **React 19** | 19.3.1; React Compiler 1.0 | react-dom ≈ 66 KB in the spike build | **React Aria Components 1.23** (Adobe; built for WCAG and tested with screen readers), Radix, Ark UI | Highest: the most training data, and the strictest JSX types | Bindings exist for every i18n library. |
| Preact 11 | 11.3.0 (11.0 on 2026-09-30) | ≈ 5 KB | Uses React libraries via `preact/compat`; React Aria compatibility **unverified** | High (React-like API) | Saves about 60 KB; the fallback if the shell budget bites. |
| Svelte 5 | 5.60.2 | ≈ 12 KB | Bits UI 2.24; Melt UI stalled (last release 2025-03) | Medium: runes post-date much training data | FormatJS has no official Svelte binding. |
| SolidJS 2 | 2.0.4 (2.0.0 on 2026-11-17) | — | Ark UI, Kobalte | Lower: 2.0 is three weeks old | Too fresh. |
| Vue 3.5 (Vapor in 3.6 RC) | 3.5.47 | ≈ 49 KB (whole package) | Reka/Radix Vue | High | TS 7.0 cannot type-check `.vue` templates yet. |

**Takeaways.**

- The platform UI is a few screens: catalog, lobby, settings and the HUD over the game. Accessibility quality and agent fluency matter more there than 60 KB.
- React's cost is paid once and is cacheable. The game bundle loads lazily on the game route.
- Routing: React Router (now 8.5.3) or TanStack Router (1.170). Both are cheap to swap, and the choice is left to task-12.

### 5. Game rendering

| Option | Latest | Size | Fit with "we own the loop and physics" | HTML overlay |
|---|---|---|---|---|
| **PixiJS 8** | 8.23.0 (2026-11-11), MIT, monthly releases | Spike: core ≈ 74 KB gzip, plus a lazily loaded renderer (WebGL ≈ 21 KB plus helpers). Bundlephobia's whole-package figure is 282 KB. | **Pure renderer.** `autoStart: false` plus `app.render()` when we want it, as in the spike. WebGL2 by default; WebGPU and Canvas renderers are available. | A canvas under a normal DOM layer (spike). |
| Phaser 4 | 4.2.1 (4.0 on 2026-04-10), MIT | ≈ 356 KB gzip (whole package) | It owns the rAF loop, scenes and input, and its loop is a variable step. A custom fixed step has to run inside `update`. | Possible (DOM over canvas). |
| Raw Canvas 2D / WebGL2 | Browser APIs | 0 KB | Total control. | Trivial. |
| Godot 4.7 web export | 4.7.2 (2026-08-18), MIT | About 6 MB (4.6 measured) to tens of MB of WASM | The engine owns everything. | The canvas is Godot's; HTML only through `JavaScriptBridge`. |

More on each option:

- **PixiJS.** Batching, texture atlases, bitmap text and filters, without forcing an engine on us.
- **Phaser 4.** We would carry a scene system, physics and an input layer we don't use. Its input layer would also compete with our input actions (VISION).
- **Raw Canvas 2D / WebGL2.** The simplest option, and enough for squares. But sprite batching, atlases, text and effects for a real game would be reinvented. It stays the fallback if Pixi ever gets in the way, because the game renders through our own thin port.
- **Godot 4.7 web export.**
  - It **cannot run the TypeScript simulation**. The rules would be rewritten in GDScript, or in Rust or C++ loaded as GDExtension. That breaks "one `step()` on server and client".
  - C# web export is unsupported in Godot 4.
  - Single-threaded export (the default since 4.3) avoids COOP/COEP headers.
- **Excalibur 1.0.1 and Kaplay.** Full engines with their own loop and physics, so the same objection as Phaser applies. Three.js is 3D-first and unnecessary.
- **WebGPU** ships in Chrome, Edge and Safari 26. Firefox status conflicts between sources (**unverified**). WebGL2 remains the baseline, and Pixi picks the renderer per browser.

### 6. Game server framework

**The chosen server is UDP-first.** ADR-0005 chose UDP for the game channel because it had the lowest delay under loss, and the owner felt the difference in the task-14 play test. The browser gets UDP only through WebRTC DataChannel or WebTransport, never raw UDP sockets. `node-datachannel` is the server side of WebRTC DataChannel: unordered, no retransmits, so effectively UDP. The task-14 live server already ran it.

So the proposed server is **WebRTC DataChannel (UDP) first, with WebSocket (TCP) as the fallback**, exactly as in ADR-0005. "No WebRTC" below describes Colyseus, and is the main reason Colyseus is rejected.

| Option | Latest | Fit with ADR-0005 |
|---|---|---|
| **Custom room server on Node: `node-datachannel` (WebRTC DataChannel, UDP) first + `ws` (WebSocket, TCP) fallback, behind our transport port** | `ws` 8.23.1 (2026-11-27, MIT); `node-datachannel` 0.33.7 (2026-11-29, MPL-2.0, prebuilt for linux-x64 and win32-x64) | **Full.** We own the 256 Hz tick (task-14's non-busy-wait loop), the binary codec, scheduled-input relay and transport switching. This is exactly what the task-14 live test ran. |
| Colyseus 0.18 | 0.18.12 (2026-11-07), MIT, active | **Partial.** See below. |
| geckos.io | 3.1.0 (2026-03-27), BSD-3 | WebRTC for Node, but lightly maintained, and it pins `node-datachannel` 0.32.1. |
| uWebSockets.js (instead of `ws`) | v20.72.0 (2026-11-24), Apache-2.0 | Faster, but **not on the npm registry**: it installs from GitHub tags. That costs supply-chain friction for no gain at about 8 players per room. |
| socket.io 4.8.4 | — | No binary-first game semantics, and an extra protocol layer. |

Colyseus 0.18 in detail:

- **What fits.**
  - Raw bytes (`sendBytes`, `broadcastBytes`, `onMessageBytes`).
  - `setFixedTimestep`, `allowReconnection` and matchmaking.
- **What doesn't fit.**
  - No WebRTC or UDP transport. Only ws, uWS, WebTransport and Bun are documented, and a custom transport is not documented.
  - `Predict` is built around Schema state with own-entity reconciliation and smoothed remotes, which is ADR-0005 option 1, not option 5.
  - A 256 Hz tick is **unverified**.
- **What we would keep.** Only rooms, matchmaking and reconnection. Task-13 designs those for both realtime and event-driven games anyway.

The HTTP side (create/join endpoints, health checks, WebRTC signalling) is part of the room runtime that task-13 designs. The router library is a Phase B detail and cheap to swap.

### 7. Shared code

Shared code lives in workspace packages consumed as TypeScript source (`exports` points at `src/index.ts`, as in the spike). There is no per-package build step: Vite bundles them for the browser, and Node strips types on the server.

- **Core packages** (simulation, rules, protocol codec, platform domain logic) depend on nothing but other core packages. Enforcement has three independent layers, each verified in the spike:
  1. **pnpm strict `node_modules`.** A core package can't import what its `package.json` doesn't list.
  2. **tsconfig `types: []`.** `node:*` modules and Node globals don't type-check in core: `tsc` fails with TS2591.
  3. **oxlint overrides on core paths.** `no-restricted-imports` bans `node:*`, `ws`, `react`, `pixi.js` and shell packages; `no-restricted-globals` bans `Date`, `performance`, timers, `fetch` and `crypto`.
- **Determinism.** Integer and fixed-point arithmetic in plain TS gives bit-identical results on V8, SpiderMonkey and JavaScriptCore. The spike checked 25,600 ticks × 8 players. ECMA-262 fixes `+ − × ÷` and `Math.imul`, but `Math.sin`, `Math.exp` and `**` are implementation-approximated, so the core bans them (a lint rule in task-11).

### 8. Schema validation (lobby, HTTP, config; the game channel uses the binary codec)

| Option | Latest | Size | Notes |
|---|---|---|---|
| **Zod 4** | 4.6.7 (2026-10-12) | `zod/mini` ≈ 2–4 KB per schema, full ≈ 6–13 KB | The most training data by far. Implements Standard Schema. |
| Valibot 1 | 1.6.0 (2026-12-04) | ≈ 1.4 KB for a small form | The smallest, with a pipe API. Less agent familiarity. |
| TypeBox | `typebox` 1.4.8 (the package was renamed) | 18.6 KB | Emits JSON Schema. A good fit if we need OpenAPI. |
| ArkType 3 | 3.0.4 (3.0.0 on 2026-12-02) | 129 KB whole package | Three days old as a major. |

**How validation is used.**

- Validation runs at the shell boundary (`security-privacy.md` → "Server authority"). The core receives already-typed data.
- The binary game codec is hand-written and bounds-checked. It is fuzzed with fast-check, not passed through a schema library, which would be too slow at 256 Hz.

### 9. Internationalization

| Option | Latest | ICU MessageFormat | Runtime switch | CI tooling | Canvas / non-React use | Size |
|---|---|---|---|---|---|---|
| **FormatJS** (`react-intl` + `@formatjs/intl`) | react-intl 12.2.3, `@formatjs/cli` 6.23.2, `eslint-plugin-formatjs` 8.5.0 (all 2026-12-01) | **Native** | Re-render `IntlProvider` with new messages (spike) | `formatjs verify --missing-keys --extra-keys --structural-equality`; `formatjs extract`/`compile`; lint rules `no-literal-string-in-jsx`, `enforce-plural-rules`, `no-invalid-icu` | `@formatjs/intl` `createIntl` is framework-free and uses the same catalogs | ≈ 17 KB gzip (spike); smaller with precompiled messages, which drop the parser (saving not measured) |
| Lingui 6 | 6.12.0 (2026-11-03) | Native | Yes | `lingui extract`, `lingui check` | `@lingui/core` | Core ≈ 2.5 KB (messages compiled at build time) |
| i18next + react-i18next (+ i18next-icu) | 27.2.11 / 18.0.3 / 2.7.1 | **Not by default**: own `{{var}}` and `_one/_few` suffix format; ICU through a plugin that disables the native plurals and interpolation for those keys | Yes | i18next-parser etc. (**unverified**) | Yes | ≈ 16 KB + 10.5 KB, + ≈ 13 KB with ICU |
| Paraglide JS 3 | 3.5.0 (3.0 on 2026-11-03) | Via a plugin (inlang format by default) | `setLocale` **reloads the page by default**; `reload: false` is possible but discouraged | inlang CLI | Generated functions | Tree-shaken per message |
| MessageFormat 2 (`messageformat` 4.1.0) | — | MF2 | — | — | — | TC39 `Intl.MessageFormat` is at Stage 1; not a safe primary format yet |

More on each option:

- **FormatJS.**
  - **Spike result.** Ukrainian `{count, plural, one {…} few {…} many {…} other {…}}` rendered "8 гравців", and switching to English re-rendered with no reload.
  - **Lint.** oxlint runs `eslint-plugin-formatjs` through its JS-plugin support (alpha). In the spike it caught three real hard-coded literals.
  - **Typed message IDs.** A global `FormatjsIntl.Message` declaration gives agents compile errors on unknown keys.
- **Lingui 6.**
  - **Smaller runtime.**
  - **Source-string-first by design.** Macros put the message text in the code. Explicit IDs are possible, but they are not the main path. AGENTS.md wants English code with Ukrainian living in locale files.
  - **Build step.** It needs a macro transform: Babel or SWC, or the native transformer since 6.9.
  - **Agent familiarity.** Less training data.
  - **Verdict.** Second choice.
- **i18next.** Its default format is not ICU, so `i18n.md` rule 2 would rest on a plugin that turns off half of i18next.
- **Paraglide JS 3.** The reload default conflicts with `i18n.md` rule 5 (switch without losing the session). The project also moved to a new GitHub org with no v3 changelog found, which is a maintenance risk.

### 10. Lint and format

| Option | Latest | Type-aware on TS 7 | Boundary rules | Notes |
|---|---|---|---|---|
| **oxlint + oxlint-tsgolint** | 1.96.0 / 7.0.2009 (2026-11) | **Yes**, stable since 2026-07-22, about 60 type-aware rules | `no-restricted-imports` with patterns, plus per-path `overrides` (spike) | 886 rules. JS plugins (alpha) run ESLint plugins such as `eslint-plugin-formatjs` (spike). |
| ESLint 10 + typescript-eslint 8 | 10.16.0 / 8.74.0 | **No.** Needs TS 6 alongside; TS 7.1 support is WIP | The most mature (`no-restricted-imports`, eslint-plugin-boundaries 7.4.5) | Possible later through a TS 6 shim, but that doubles the compilers. |
| Biome 2 (lint + format) | 2.6.10 (2026-12-03) | Its own partial inference (`noFloatingPromises` was about 75% of typescript-eslint's coverage at v2.0) | `noRestrictedImports`; per-path scoping **unverified** | One tool for lint and format; GritQL plugins can't see file paths. |
| **Prettier** (format) | 3.10.2 (2026-12-03) | n/a | n/a | The de facto standard, stable. |
| **oxfmt** (format) | 0.81.0 (2026-11-30) | n/a | n/a | Prettier-compatible formatter from the same Oxc project as oxlint. Details below. |
| dependency-cruiser | 18.9.0 | n/a | Graph-level rules | Optional extra check (task-11). |

**What oxfmt is.** A code formatter written in Rust by the Oxc project, the same team and toolchain as oxlint, Rolldown and the Oxc transform inside Vite 8 and Vitest. It does Prettier's job: it rewrites code into one canonical style, so diffs never contain style noise and agents never argue about formatting. It reads `.prettierignore` and migrates a Prettier config with `oxfmt --migrate=prettier`.

| | oxfmt 0.81 | Prettier 3.10 |
|---|---|---|
| Speed (vendor benchmark) | "about 30× faster than Prettier, 2× faster than Biome" | baseline |
| Speed (spike, 26 files) | 0.24 s | 0.35 s (no practical difference at this size) |
| Output | "about 99% of files match Prettier exactly" on a real-world conformance suite. **Spike: identical to Prettier on every code file** after `--migrate=prettier`. | the reference |
| Built in | Import sorting, `package.json` field sorting, Tailwind class sorting, embedded CSS-in-JS and GraphQL | Each needs a plugin |
| Plugins | Prettier plugins **not supported** | Large plugin ecosystem |
| Editor | `oxc.oxc-vscode`: one extension for oxlint and oxfmt, through `oxfmt --lsp` | Its own extension |
| Maturity | 0.x; no stability label or 1.0 date in the docs. Output may still change between versions, so pin it exactly. | Stable for years; the most agent training data |
| Unsupported Prettier options | `experimentalTernaries`, a `prettier` key in `package.json`, nested `.editorconfig`. Default `printWidth` is 100, not 80. | — |

**Advantages for us:**

- **One toolchain.** oxlint, oxfmt, Vite 8 and Vitest all use Oxc: one vendor, one editor extension and one config style.
- **Built-in import sorting.** Stable import order cuts merge conflicts between parallel agent branches.
- **Speed.** It matters only once the monorepo is large.

**Risks:**

- It is 0.x: an upgrade can reformat files. Pin the exact version in the catalog and upgrade it in its own commit.
- We use no Prettier plugins, so losing plugin support costs nothing today.

**Switching cost.** Low in either direction: one config migration and one formatting-only commit.

**Verdict.** Either works. The spike showed identical output, so the case for staying on Prettier is now only maturity. Recommended: **oxfmt, pinned exactly, with Prettier as the documented fallback.**

### 11. Testing

| Level (`engineering.md`) | Option | Latest | Notes |
|---|---|---|---|
| Unit, simulation, contract, integration | **Vitest 5** | 5.1.2 (5.0 on 2026-09-03) | Oxc transform, so no TS needed. `projects` for the monorepo. V8 coverage with AST remapping (Istanbul-equivalent reports). `coverage.autoAttachSubprocess` covers child processes (bots). Alternatives: `node:test` (stable, but coverage is still experimental) and Jest 30.5. |
| Property-based | **fast-check 4 + @fast-check/vitest** | 4.11.0 (5.0 in beta) / 0.6.1 | `test.prop` inside Vitest (spike). |
| Mutation | **StrykerJS 10 + vitest-runner** | 10.1.1 (2026-10-23) | `--incremental` for PRs. Under TS 7 it needs (a) the scoped TS 6 API shim through pnpm `packageExtensions` and (b) an explicit `plugins` entry under pnpm (spike: 100% score). `@stryker-mutator/typescript-checker` has an *experimental* TS 7 mode; leave it off. |
| Bots | **Plain Node scripts using our own client package** (`ws` and `node-datachannel` in Node) | — | They reuse the real protocol, codec and simulation, and run inside Vitest integration tests and as a CLI for the deploy-during-game test. k6 2.4 and Artillery 2.0.34 can't import our client and lack WebRTC, so they are not chosen. |
| End-to-end | **Playwright + @axe-core/playwright** | 1.65.2 / 4.14.1 | One `browser.newContext()` per player in one test. Chromium, Firefox and WebKit (spike). `@playwright/mcp` 0.0.86 exists for agents (task-9). Cypress 16.5 makes multi-user flows awkward; WebdriverIO 10.2 costs more to set up. |

### 12. Storage

There is no database in the stack for now.

- **Rooms.** Rooms live in the memory of their process (ADR-0005: one process per room).
- **Snapshots.** Room snapshots for reconnect and migration are binary blobs that the room runtime (task-13) moves between versions.
- **Persistent data.** The shell reaches anything persistent through a port, so the service can be added later without touching the core. Examples: a room-code registry shared across processes, or accounts later. Task-3 picks the Google Cloud service; the expected candidate is Firestore's free tier.

## Comparison: the proposed stack against the alternatives that came closest

| Criterion | **Proposed** (TS 7, Node 26, pnpm 12 + Turborepo, React 19, PixiJS 8, custom ws/WebRTC server, FormatJS, Zod 4, oxlint + oxfmt, Vitest, fast-check, Stryker, Playwright) | Phaser 4 or Colyseus in place of Pixi or the custom server | Godot client | Rust server + WASM simulation |
|---|---|---|---|---|
| One simulation on server and client | ✓ (same TS, hash-identical on 3 engines) | ✓ | ✗ (rewrite) | ✓ (via WASM) |
| ADR-0005 netcode (256 Hz, own codec, WebRTC + WS) | ✓ (task-14 already ran it) | Colyseus: no WebRTC; Predict is model 1 | n/a | ✓ |
| HTML overlay for menus and HUD | ✓ | ✓ | Awkward | ✓ |
| Runtime locale switch | ✓ (spike) | ✓ | Separate system | ✓ |
| Core free of I/O, enforced | ✓ (3 layers, spike) | ✓ | — | ✓ (crate boundaries) |
| Works on TS 7 today | ✓ (one scoped shim for Stryker) | ✓ | n/a | n/a |
| AI-agent friendliness | High | High | Medium | Medium |
| Extra monthly cost | $0 | $0 | $0 | $0 (but more CI minutes) |

## Why the alternatives were rejected

One line of reasoning per rejected option. The tables above hold the facts.

**Language (server and shared simulation)**

- **Rust (+ WASM in the browser).**
  - Not rejected but deferred (task-16).
  - task-1 measured no latency gain: a 256 Hz tick for 8 players costs microseconds, and lag is network plus tick waiting.
  - The cost is a second language, toolchain, CI path and WASM–JS boundary, for a solo developer.
  - It becomes worth it only if a task-16 trigger fires (CPU per room, GC pauses, heavy physics).
- **Go.**
  - Pion is excellent WebRTC, but the browser must run the same simulation.
  - Go reaches the browser only as a multi-megabyte WASM with its own GC, so in practice we would write the rules twice, in Go and TS, and they would drift.
- **Elixir/Phoenix.**
  - Great for lobbies.
  - The BEAM is built for many light processes, not a 256 Hz numeric loop.
  - It cannot share the simulation with the browser at all.
- **C#/.NET.**
  - SignalR has no WebRTC (UDP).
  - The only path to the browser is Blazor WASM (heavy).
  - Godot 4 cannot export C# to the web, so even a Godot client couldn't share it.

**Runtime**

- **Bun, Deno.** The owner chose Node. Also, `node-datachannel` is a native Node addon, and its support on Bun or Deno is unverified.

**Monorepo tooling**

- **Yarn Berry (PnP).**
  - Plug'n'Play breaks tools that expect `node_modules`.
  - pnpm gives the same strictness without that friction (owner's note).
- **Nx.**
  - Generators, plugins and a project-graph model we don't need.
  - Its cloud cache is metered beyond the free tier.
  - Turborepo does the part we need (task graph, cache, affected) with one small JSON file.
- **Plain `pnpm -r`.** No cache: every CI run rebuilds and retests everything, which spends free CI minutes we need to save.

**Platform UI**

- **Preact 11.**
  - About 60 KB lighter, but React Aria Components' compatibility through `preact/compat` is unverified.
  - Agents write React more reliably.
  - Kept as the fallback if the KB budget bites (owner chose React).
- **Svelte 5.**
  - Smaller and pleasant.
  - Its accessibility libraries are thinner (Melt UI stalled), FormatJS has no official Svelte binding, and the runes syntax post-dates much agent training data.
- **SolidJS 2.** 2.0.0 was released 2026-11-17, three weeks ago. Too fresh to bet a foundation on.
- **Vue 3.** TS 7.0 cannot type-check `.vue` templates yet: no API for Volar. That conflicts with the owner's TS 7 requirement.

**Game rendering**

- **Phaser 4.**
  - A full engine: it owns the frame loop (variable step), scenes, input and physics.
  - We already own the 256 Hz fixed step, physics and input actions (ADR-0005, VISION), so we'd fight or bypass most of Phaser.
  - It also carries about 4× Pixi's bytes.
- **Raw Canvas 2D / WebGL2.**
  - Not rejected: it's the fallback.
  - For a real game we'd reimplement sprite batching, texture atlases, text and effects that Pixi already gives us.
- **Godot 4.7 web export.**
  - It cannot run our TypeScript simulation. The rules would have to be rewritten in GDScript, or in Rust or C++, which breaks "one `step()` on server and client".
  - C# web export is unsupported.
  - The download is megabytes of WASM.
  - The HUD would live in Godot's canvas instead of accessible HTML.
- **Excalibur, Kaplay.** Same objection as Phaser: engines with their own loop and physics.
- **Three.js.** A 3D engine; unnecessary for 2D.

**Game server**

- **Colyseus 0.18.**
  - **No WebRTC/UDP transport**, while ADR-0005 makes UDP the primary channel.
  - Its client prediction (`Predict`) is the own-player-only model the owner rejected in task-1.
  - Without those, all that's left is rooms, matchmaking and reconnect, which task-13 designs for both realtime and event-driven games anyway.
- **geckos.io.** WebRTC for Node, but one release in 2026 and it pins an old `node-datachannel`. We use `node-datachannel` directly instead, which task-14 already ran live.
- **uWebSockets.js.** Faster WebSocket, but published only on GitHub, not npm, so it bypasses lockfile and registry protections. At about 8 players per room, `ws` is nowhere near a bottleneck.
- **socket.io.** Adds its own protocol layer, with JSON-first events and fallbacks, on top of WebSocket. We need raw binary frames.

**Validation**

- **Valibot.**
  - Smaller, but validation runs mostly on the server, where bytes don't matter.
  - Agents know Zod far better.
- **TypeBox.** Good when JSON Schema or OpenAPI output is needed. We don't need it now.
- **ArkType 3.** The major version is three days old, and the package is large.

**i18n**

- **Lingui 6.**
  - Smaller runtime, but it is built around writing the source text in code via macros.
  - We want English code and Ukrainian text in locale files under explicit IDs.
  - It needs a compile step, and agents know it less (owner chose FormatJS).
- **i18next.**
  - Its native format isn't ICU: it uses `_one/_few` key suffixes and `{{var}}`.
  - ICU comes only through a plugin that switches off i18next's own plurals for those keys.
  - That gives two syntaxes and weaker CI checks.
- **Paraglide 3.**
  - Switching locale reloads the page by default, which risks the "switch without losing the session" rule.
  - The project just moved organisations, with no v3 changelog.
- **MessageFormat 2.** The browser standard is at TC39 Stage 1, too early.

**Lint and format**

- **ESLint + typescript-eslint.**
  - Not compatible with TS 7: type-aware rules need the TS 6 API, and TS 7.1 support is WIP with no date.
  - Using it would mean running two compilers.
- **Biome.**
  - Its type-aware rules use its own partial inference, not the real TS checker.
  - Per-folder import bans for the core are unverified.
  - oxlint runs the real TS 7 checker.

**Tests**

- **`node:test`.** Stable, but coverage is still experimental, and it has no ecosystem for property-based or mutation testing.
- **Jest 30.** Slower, and needs its own TS transform.
- **k6, Artillery (bots).**
  - They run scripts in their own runtimes, so they can't import our client, protocol and simulation packages.
  - Neither speaks WebRTC.
- **Cypress.** One browser per test makes multi-player flows awkward.
- **WebdriverIO.** More setup for no extra benefit.

## Recommendation

Adopt the proposed stack (details in ADR-0006):

1. **Language.** TypeScript 7 everywhere, erasable syntax only, `strict` and `noUncheckedIndexedAccess`. Move to 7.1 when it is stable (expected mid-December 2026).
2. **Runtime.** Node 26 LTS. The server runs its `.ts` sources directly, with no server build step.
3. **Monorepo.** pnpm 12 workspaces with catalogs and supply-chain defaults on, plus Turborepo 2 for the task graph, caching and `--affected`.
4. **Platform UI.** React 19 with React Aria Components, on Vite 8 as a static SPA. The router is chosen in task-12.
5. **Game rendering.** PixiJS 8 as a pure renderer behind a thin render port. The game loop, fixed step and physics are ours. Menus and HUD are React/HTML over the canvas. The game bundle is lazy-loaded.
6. **Game server.** A custom room server on Node, UDP-first: WebRTC DataChannel via `node-datachannel`, with WebSocket via `ws` as the fallback, behind the transport port (ADR-0005). No game-server framework.
7. **Shared code.** TS-source workspace packages. Core packages are pure and enforced by pnpm strictness, `types: []` and oxlint overrides.
8. **Validation.** Zod 4 at shell boundaries. The game channel uses a hand-written binary codec fuzzed with fast-check.
9. **i18n.** FormatJS with ICU MessageFormat: `react-intl` in UI, `@formatjs/intl` in game and canvas code, `@formatjs/cli verify` in CI, and `eslint-plugin-formatjs` through oxlint.
10. **Lint and format.** oxlint with tsgolint type-aware rules. Formatter: oxfmt pinned exactly, with Prettier as the fallback (open question 4).
11. **Tests.** Vitest 5, fast-check 4, StrykerJS 10 (TS 6 API shim scoped to Stryker), Node bot scripts reusing the client package, and Playwright with axe.
12. **Storage.** None now; anything persistent goes behind a port, and task-3 picks the service.

## Open questions for the owner

1. **React or Preact for the platform UI.** React costs about 60 KB gzip more but has the best accessibility library and the most agent fluency. Preact 11 is the fallback if the shell's KB budget (task-11) is tight.
   - **Owner (2026-12-05):** React, as recommended.
2. **FormatJS (recommended) or Lingui.** FormatJS keeps explicit message IDs with Ukrainian copy in locale files. Lingui is smaller at runtime but source-string-first.
   - **Owner (2026-12-05):** FormatJS, as recommended.
3. **The scoped TS 6 shim for Stryker.** Is the TS 6 API shim scoped to Stryker acceptable, given that the repo's `tsc` stays TS 7? It is removed when Stryker supports the TS 7.1 API. The alternative is to skip mutation testing until then.
   - **Owner (2026-12-05):** acceptable if it fits easily. It does: one `packageExtensions` entry in `pnpm-workspace.yaml` plus a `plugins` line in the Stryker config, verified in the spike.
4. **Formatter.** oxfmt (recommended after the spike showed output identical to Prettier) or Prettier? See "What oxfmt is" in section 10.
   - **Owner (2026-12-05):** asked what oxfmt is and what it offers. Explanation added. Owner then chose oxfmt, as recommended.

## Notes for later tasks

- **task-3.**
  - The server runs `.ts` with no build step, so the container image needs the sources and `node_modules` (pnpm `deploy`).
  - `node-datachannel` needs the `linux-x64-gnu` prebuild, so avoid Alpine/musl images or pick the musl prebuild.
- **task-4.**
  - The Turborepo cache in CI is either GitHub Actions cache or Vercel's free remote cache (a third party; it needs a token in CI secrets).
  - Stryker's incremental file must be persisted between runs.
- **task-8.** Playwright runs all three engines. WebKit on Linux CI needs its system dependencies (`playwright install --with-deps`).
- **task-11.** Turn the spike's checks into rules:
  - the core import and global bans, including a ban on `Math.sin`, `Math.exp`, `**` and `Math.random` in core;
  - the formatjs rules;
  - `formatjs verify` in CI;
  - coverage and mutation thresholds;
  - the shell's KB budget (the spike's shell is ≈ 86 KB gzip without Pixi);
  - whether to add dependency-cruiser.
- **task-12.**
  - Router choice.
  - The `tsconfig` base: `emitDeclarationOnly` + `outDir` for project references, because `noEmit` is refused for referenced projects.
  - pnpm `allowBuilds` for any dependency with a build script.
- **Revisit when:**
  - typescript-eslint ships TS 7.1 support (only if a rule oxlint lacks is needed);
  - Stryker's TS 7 checker leaves experimental (drop the shim);
  - oxfmt reaches 1.0;
  - Pixi 9 appears.

## Sources

All accessed 2026-12-05.

- **npm registry** (versions and publish dates for every package named above): `https://registry.npmjs.org/<package>`
- **TypeScript**
  - https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
  - https://devblogs.microsoft.com/typescript/announcing-typescript-7-1-rc/
  - https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/
  - https://github.com/microsoft/typescript-go/releases
- **typescript-eslint**
  - https://typescript-eslint.io/users/dependency-versions/
  - https://github.com/typescript-eslint/typescript-eslint/issues/10940
  - https://github.com/typescript-eslint/typescript-eslint/issues/12518
- **oxc (oxlint, tsgolint, oxfmt)**
  - https://oxc.rs/blog/2026-07-22-type-aware-linting-stable
  - https://oxc.rs/docs/guide/usage/linter/type-aware.html
  - https://oxc.rs/docs/guide/usage/linter/js-plugins.html
  - https://oxc.rs/docs/guide/usage/linter/rules.html
  - https://oxc.rs/docs/guide/usage/formatter.html
  - https://oxc.rs/docs/guide/usage/formatter/unsupported-features.html
  - https://oxc.rs/docs/guide/usage/formatter/editors.html
  - https://github.com/oxc-project/bench-formatter
  - https://github.com/oxc-project/tsgolint
- **Biome**
  - https://biomejs.dev/blog/biome-v2/
  - https://biomejs.dev/linter/plugins/
  - https://biomejs.dev/linter/rules/no-restricted-imports/
- **ESLint**
  - https://eslint.org/docs/latest/use/migrate-to-10.0.0
- **Node**
  - https://nodejs.org/api/typescript.html
  - https://nodejs.org/en/about/previous-releases
  - https://github.com/nodejs/Release
  - https://nodejs.org/api/test.html
- **pnpm**
  - https://github.com/pnpm/pnpm/releases
  - https://pnpm.io/catalogs
  - https://pnpm.io/supply-chain-security
- **Turborepo and Nx**
  - https://github.com/vercel/turborepo/releases
  - https://turborepo.dev/docs/core-concepts/remote-caching
  - https://github.com/nrwl/nx/releases
  - https://nx.dev/pricing
- **Vite and Vitest**
  - https://vite.dev/blog/announcing-vite8
  - https://vitest.dev/blog/vitest-5
  - https://vitest.dev/guide/coverage.html
  - https://vitest.dev/guide/browser/
- **React and UI libraries**
  - https://react.dev/blog
  - https://github.com/solidjs/solid/releases
- **i18n**
  - https://github.com/lingui/js-lingui/releases
  - https://lingui.dev/introduction
  - https://paraglidejs.com
  - https://www.i18next.com/misc/json-format
  - https://github.com/i18next/i18next-icu
  - https://github.com/tc39/proposal-intl-messageformat
  - `@formatjs/cli verify --help` and the `eslint-plugin-formatjs` rule list (installed 6.23.2 / 8.5.0)
- **Schema validation**
  - https://zod.dev/packages/mini
  - https://valibot.dev/guides/comparison/
- **PixiJS and Phaser**
  - https://github.com/pixijs/pixijs/releases
  - https://github.com/phaserjs/phaser/releases/tag/v4.0.0
  - https://docs.phaser.io/api-documentation/class/core-timestep
- **Bundle sizes**: `https://bundlephobia.com/api/size?package=<pkg>` (whole-package figures; the spike's Vite build is the better measure)
- **Godot**
  - https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html
  - https://godotengine.org/download/archive/
  - https://github.com/JohannesDeml/Godot-Web-LoadingTest
- **WebGPU**
  - https://web.dev/blog/webgpu-supported-major-browsers
  - https://caniuse.com/webgpu
- **Colyseus**
  - https://docs.colyseus.io/netcode/client-prediction
  - https://docs.colyseus.io/netcode/server-input
  - https://docs.colyseus.io/room
  - https://docs.colyseus.io/room/reconnection
  - https://docs.colyseus.io/server/transport
- **Realtime libraries**
  - https://github.com/murat-dogan/node-datachannel
  - https://github.com/uNetworking/uWebSockets.js
  - https://github.com/geckosio/geckos.io
- **Non-TypeScript servers**
  - https://github.com/pion/webrtc
  - https://crates.io/crates/str0m
  - https://crates.io/crates/webrtc
  - https://hex.pm/packages/ex_webrtc
  - https://hex.pm/packages/phoenix
- **Mutation testing**
  - https://github.com/stryker-mutator/stryker-js/releases
  - https://github.com/stryker-mutator/stryker-js/pull/6099
  - https://stryker-mutator.io/docs/stryker-js/incremental/
- **Playwright**
  - https://playwright.dev/docs/release-notes
  - https://playwright.dev/docs/browser-contexts
  - https://github.com/microsoft/playwright-mcp
- **Load-testing tools**
  - https://github.com/grafana/k6/releases
  - https://grafana.com/docs/k6/latest/using-k6/javascript-typescript-compatibility-mode/
  - https://www.artillery.io/docs/reference/engines/websocket
- **Spike output** (including the oxfmt vs Prettier comparison): [`prototypes/stack-spike/README.md`](https://github.com/AndriiZakopets/pet-game/blob/45c737adffdd824b1009a4b44d1a9772504aff8e/prototypes/stack-spike/README.md)
