# Stack spike (task-2, throwaway)

A throwaway spike that checks the stack proposed in [docs/research/002-stack.md](../../docs/research/002-stack.md) and [ADR-0006](../../docs/adr/0006-stack.md) actually works together, on 2026-12-05 versions. Nothing here is production code; ADR-0006 is accepted; [#28](https://github.com/AndriiZakopets/pet-game/issues/28) deletes it when the real skeleton replaces it.

## What it contains

A pnpm 12 workspace with Turborepo and TypeScript 7:

- `packages/sim` — a pure, integer-only `step(state, inputs)` with a state hash and a seeded replay (functional core). Vitest + fast-check tests, Stryker mutation testing.
- `apps/server` — Node runs the shared TypeScript core directly (type stripping, no build step) and prints the golden hash.
- `apps/web` — Vite 8 + React 19 + react-intl + PixiJS 8: Pixi draws the squares as a pure renderer (we own the loop), the HUD is an HTML overlay, uk/en switch at runtime. Playwright e2e on Chromium, Firefox and WebKit with axe.

## Run it

Needs Node 24+ (Node 26 LTS recommended) and network access for the first install.

```sh
cd prototypes/stack-spike
npx pnpm@12.26.0 install
npx pnpm@12.26.0 typecheck        # tsc -b with TypeScript 7.0.2
npx pnpm@12.26.0 lint             # oxlint --type-aware (tsgolint) + boundary rule + formatjs rules
npx pnpm@12.26.0 format:check     # prettier
npx pnpm@12.26.0 format:oxfmt     # oxfmt (config migrated from prettier)
npx pnpm@12.26.0 test             # turbo: vitest (sim) + node apps/server/src/main.ts
npx pnpm@12.26.0 mutation         # stryker on packages/sim
npx pnpm@12.26.0 build            # vite build of apps/web
npx pnpm@12.26.0 exec playwright install chromium firefox webkit   # once
npx pnpm@12.26.0 e2e              # playwright: same hash as Node, locale switch, axe
```

## Results (2026-12-05, Windows 11, Node 24.23.0)

| Check                                                             | Result                                                                                                                                                                            |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tsc -b` (TS 7.0.2, project references)                           | passes, ≈ 1.6 s wall including pnpm start-up                                                                                                                                      |
| `oxlint --type-aware` (1.96.0 + tsgolint 7.0.2009)                | passes; a planted `node:fs` import, `Date.now()` and floating promise in `packages/sim` are all reported                                                                          |
| `eslint-plugin-formatjs` 8.5.0 through oxlint `jsPlugins`         | works; `no-literal-string-in-jsx` caught three real literals in the first draft                                                                                                   |
| Vitest 5.1.2 + fast-check 4.11.0                                  | 9 tests pass                                                                                                                                                                      |
| Node runs `.ts` from a workspace package through the pnpm symlink | works, hash `13319378`, 0.31–0.34 µs per tick for 8 players                                                                                                                       |
| Stryker 10.1.1 + vitest runner                                    | mutation score 100% (59 killed, 2 timeouts, 0 survived), 14 s — needs the two workarounds below                                                                                   |
| Vite 8.4.1 build                                                  | main chunk 159 KB gzip: react-dom ≈ 66, FormatJS ≈ 17, Pixi core ≈ 74; Pixi's WebGL renderer loads lazily (≈ 21 KB + helpers)                                                     |
| Playwright 1.65.2                                                 | 9/9: the browser hash equals Node's in **Chromium 159, Firefox 159 and WebKit 27.2**; locale switch updates ICU plurals and `<html lang>`; zero axe violations (WCAG 2.2 AA tags) |

## Formatter comparison (oxfmt 0.81.0 vs Prettier 3.10.2)

- `oxfmt --migrate=prettier` produced `.oxfmtrc.json`.
- oxfmt then formatted every code file exactly as Prettier did. The only differing file was this README's Markdown table padding; after oxfmt formatted it, both `--check` runs pass on all 27 files.
- Time on 27 files: oxfmt ≈ 0.24 s, Prettier ≈ 0.35 s. At this size there is no practical difference.

## Workarounds found

1. **Stryker needs the TypeScript 6 API.** TS 7.0 has no JavaScript API, and Stryker's sandbox calls `ts.parseConfigFileTextToJson` to rewrite `extends` paths. Fixed without downgrading the repo: `packageExtensions` in `pnpm-workspace.yaml` gives `@stryker-mutator/core` the package `@typescript/typescript6` under the name `typescript`. Everything else still sees TS 7.
2. **Stryker plugins under pnpm.** pnpm's strict layout hides the runner from Stryker's plugin discovery; list it in `plugins` (`stryker.config.json`).

Also: `tsc -b` with project references needs `emitDeclarationOnly` + `outDir` instead of `noEmit`, and pnpm 12 blocks dependency build scripts by default (`allowBuilds`), which this spike never needed.
