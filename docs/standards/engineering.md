# Engineering

## Architecture: functional core, imperative shell

See ADR-0014.

1. **Functional core**: all business and game logic is pure functions over plain data — `(state, input) → newState (+ effects as data)`. No I/O, no clock, no randomness without a seeded RNG passed in, no mutation of inputs, no framework imports.
2. **Imperative shell**: thin code that does I/O — network, timers, storage, rendering, logging — and calls the core. Shell code makes decisions only about *how* to perform effects, never *what* the rules are.
3. **Ports and adapters at the shell edge**: the shell talks to the outside world through small interfaces (ports) with swappable implementations (adapters), so real infrastructure can be replaced by in-memory fakes in tests.
4. **Platform core is game-agnostic.** It knows rooms, players, identity, lobby, i18n, settings — nothing about any specific game. Games are packages implementing the game contract (shape in ADR-0017, in code in `packages/game-contract` with its conformance kit, [#43](https://github.com/AndriiZakopets/pet-game/issues/43)) and opt into one sync kit (event-driven or realtime tick); realtime-only infrastructure is never a platform requirement.
5. **Game simulation is deterministic**: fixed timestep, same inputs ⇒ same state, on server, client and in tests.
6. **Input is read as actions** (jump, left, interact), mapped from devices in one place, so new devices plug in without touching game logic.
7. Dependencies point inward: shell → core, never core → shell.

### Core paths

The functional core is a fixed set of paths. They carry the purity rules below and the coverage and mutation gates (Testing). Paths follow the package layout of ADR-0017 as amended by ADR-0007; the list itself comes from ADR-0011 (Accepted 2026-12-06).

| Core path (glob) | What |
|---|---|
| `packages/room-core/src/**` | room state machine, membership, host rules |
| `packages/room-protocol/src/**` | platform wire protocol and its codec |
| `packages/game-contract/src/core/**` | pure parts of the game contract |
| `packages/release-manifest/src/core/**` | the release manifest's shape and the drain and hand-off decisions |
| `apps/realtime-supervisor/src/core/**` | the realtime supervisor's decisions: containers, port blocks, routes, idle stop, cost guards (VM-hour cap, egress, brake) |
| `packages/sync-*/src/core/**` | pure parts of the sync kits (`sync-event`, `sync-realtime`) |
| `games/*/core/src/**` | each game's rules and simulation |
| `games/*/definition/src/codec/**` | each game's pure snapshot and message codecs |

- A package that mixes pure and shell code keeps the pure part under `src/core/` (decided by agent, 2026-12-06; confirmed by the owner 2026-12-06).
- Test files (`*.test.ts`, `*.property.test.ts`) and fixtures inside core paths are not core code; they may import test libraries.
- Pure utilities live in a core path; there is no "utils" exception.

### Purity rules for core paths

1. **Imports:** only other core paths (relative imports or workspace core packages). A core package's `package.json` has no runtime `dependencies` outside `workspace:` core packages; a third-party pure library needs an allowlist entry with its reason in the lint config.
2. **No Node or browser modules:** `node:*` and the bare Node built-ins, `react`, `react-dom`, `pixi.js`, `ws`, `node-datachannel`, `zod` (Zod validates at the shell boundary, ADR-0006), and anything under `apps/` or a game's `client`, `manifest` or `definition` (except the codec path above).
3. **No ambient effects:** the globals `Date`, `performance`, `setTimeout`, `setInterval`, `setImmediate`, `queueMicrotask`, `requestAnimationFrame`, `fetch`, `WebSocket`, `XMLHttpRequest`, `localStorage`, `sessionStorage`, `indexedDB`, `window`, `document`, `navigator`, `globalThis`, `process`, `console` and `crypto` are banned. Time, randomness and IDs come in as inputs.
4. **Deterministic math:** `Math.random` is banned. The `Math` functions the ECMAScript spec leaves implementation-approximated are banned, because they may differ between engines: `acos`, `acosh`, `asin`, `asinh`, `atan`, `atanh`, `atan2`, `cbrt`, `cos`, `cosh`, `exp`, `expm1`, `hypot`, `log`, `log1p`, `log10`, `log2`, `pow`, `sin`, `sinh`, `tan`, `tanh`. Allowed: exactly specified ones such as `abs`, `floor`, `ceil`, `round`, `trunc`, `sign`, `min`, `max`, `sqrt`, `fround`, `imul`, `clz32`. Simulation math is integer or fixed-point (ADR-0006); `**` on non-integers is review-only.
5. **Types:** core packages compile with `types: []` (no Node or DOM types), so an accidental global fails `tsc -b`.

### Package boundaries

From ADR-0017 (as amended by ADR-0007) and ADR-0015:

| Package | May not import |
|---|---|
| any `packages/*` (the platform) | any `games/*` |
| `games/<id>/manifest` | the game's `core`, `definition` or `client`; any sync kit's runtime |
| `games/<id>/core` | the game's `manifest`, `definition`, `client`; `packages/room-server`; transports |
| `games/*` | `apps/*`, `packages/room-server`, `transport-*` |
| any package | a game's `games/<id>/levels` (the Tiled converter, an authoring tool that no bundle may hold) |
| any package except `apps/room-server-realtime` (and the in-process test of `apps/bots`, which runs that server) | `transport-webrtc` |
| `apps/web` | a game's `core` or `definition` directly (it imports `manifest` and the lazy `client`) |
| any package | `prototypes/**` |

### Lint and format

- **oxlint** with `--type-aware` (tsgolint) and **oxfmt**, versions pinned exactly (ADR-0006). One root config; per-path rules through `overrides`.
- Rule sets on: `correctness` (error), `suspicious` (error), the `typescript`, `react`, `jsx-a11y`, `import`, `vitest` and `promise` plugins, plus the `eslint-plugin-formatjs` rules through oxlint JS plugins (`i18n.md`). The rule-by-rule list lives in the config; [#98](https://github.com/AndriiZakopets/pet-game/issues/98) writes it.
- **Disabling a rule inline** needs a comment with the reason (`// oxlint-disable-next-line <rule> -- <reason>`); a bare disable fails review.
- Test hygiene: no focused tests (`.only`) anywhere; a skipped test (`.skip`, `.fixme`) names an issue (`#N`) in its title or comment.

## Testing

Everything is tested: business logic, game rules, utilities, protocol, UI flows.

1. Every behaviour change ships with tests at the lowest level that can catch its failure. Bugs get a failing regression test before the fix.
2. Levels:
   - **Unit** — the functional core and utilities, exhaustively. Example-based tests plus **property-based tests** for invariants (e.g. "players never overlap solid tiles", "serialize ∘ deserialize = identity").
   - **Deterministic simulation** — recorded input sequences replayed must produce identical states.
   - **Contract** — protocol messages and snapshots, current and N-1.
   - **Integration** — the shell with in-memory adapters, then with real infrastructure where cheap.
   - **Bots** — N headless players play a level against a real server.
   - **End-to-end** — real browsers, several player tabs, accessibility and locale checks.
   - **Release** — deploy-during-game and rollback drill (see `live-compatibility.md`).

   Where each level runs (local, pre-commit, PR, staging, production, weekly), the probe game and the release harness: [ADR-0011](../adr/0011-environments-testing.md).
3. **Coverage gates** (Vitest V8 coverage, thresholds per core-path glob, `perFile: true`): core paths **100% lines, functions and statements, ≥ 95% branches**. An ignore comment (`/* v8 ignore next */`) carries its reason. Shell code is reported, not gated; it is covered by integration and e2e tests rather than mock-heavy unit tests. Rests on ADR-0011 (Accepted 2026-12-06); raise branches to 100% once the first core packages are stable (owner decision, see task-11 Notes).
4. **Mutation testing** (StrykerJS, vitest runner) on core paths: `thresholds: { high: 90, low: 80, break: 80 }`. PRs run incrementally on affected core packages; a weekly full run (`--force`) catches what incremental mode misses (test-only changes). A surviving mutant in a changed line is killed or explained in the PR. Rests on ADR-0011 (Accepted 2026-12-06).
5. **Tests are deterministic.** A random test prints its seed; Vitest never retries. Playwright retries once in CI only (`retries: 1`, `forbidOnly` in CI); a test that passes on retry is reported as flaky, and the PR author fixes it or quarantines it (`test.fixme` with a task id) and creates that task the same day.

## Documentation stays current

1. Documentation is part of the change. A PR that changes behaviour, architecture, commands, configuration or a decision updates every document that describes it, in the same PR.
2. **Propagation sweep.** When a change replaces a value (a number, term, name, status, path, price or rule), search the whole repository for the old value (`git grep`, skipping `node_modules`) and fix every hit in a living document: AGENTS.md, README, VISION, ROADMAP, standards, runbooks, ADR indexes, prototype READMEs, open issues (search them with `gh issue list --search "<old value> in:body is:open"`), `backlog/README.md`, skills in `.claude/skills/` and the PR template. Record the searches and their result in the PR body. Accepting or revising an ADR always triggers a sweep. Procedure: skill `docs-sweep`.
3. **Decisions.** A superseded decision gets a new ADR; the old one is marked `Superseded by`. A decision that changes part of an accepted ADR names it in a `Changes` line, and the older ADR's status line gets `Amended by`; when the amending ADR is accepted, the older ADR's Decision (and Consequences, if affected) is updated to the current rule with a dated note (see `docs/adr/README.md`; earlier amendments backfilled in [#155](https://github.com/AndriiZakopets/pet-game/issues/155)). Accepted ADRs are never silently edited.
4. **Follow-ups land where they are needed.** Each ADR follow-up is copied into the issue it names (Notes or a comment) in the same PR. "When accepted, also update …" lists in an issue are done before the issue is closed, not left behind.
5. **History stays history.** Closed issues, `backlog/completed/`, `backlog/MIGRATED.md`, research reports and an ADR's revision log record what was true then and are not rewritten; living documents must reflect the current decision.
6. Every PR description lists the docs it touched and the sweep searches, or states "no docs affected" with the reason. The PR template (`.github/pull_request_template.md`) has these sections.
7. **Automated drift checks** ([#100](https://github.com/AndriiZakopets/pet-game/issues/100); [#37](https://github.com/AndriiZakopets/pet-game/issues/37)'s docs checks are the first slice and run the first two now in `.github/workflows/ci.yml` → `checks`; locally `sh scripts/checks/all.sh`):
   - relative Markdown links and anchors resolve (lychee, offline): `scripts/checks/links.sh`;
   - every ADR's status line matches its row in `docs/adr/README.md`: `scripts/checks/adr-index.sh`;
   - living docs cite no stale ADR status ("ADR-0011 (Proposed" after it is Accepted);
   - every `pnpm <script>` named in a living doc exists in a `package.json`, and every repository path in backticks or links exists;
   - issue structure: every open non-epic issue has one parent epic, one `priority:` label and a milestone (ADR-0009; replaces the task-file lint);
   - instruction budgets and skill lint (`ai-agents.md`);
   - the PR body has every template heading;
   - missing or unused locale keys (`i18n.md`).

## Netcode (summary)

Realtime games follow ADR-0005 through the `sync-realtime` kit (ADR-0017): one authoritative server simulation per room at a 256 Hz fixed tick, inputs scheduled ahead by an adaptive input delay (≈ RTT + 1 tick, capped at 100 ms), exact binary snapshots every tick, whole-world client re-simulation with an adaptive smoothing buffer, UDP (WebRTC DataChannel) first with WebSocket fallback. Event-driven games use `sync-event`: no ticks, no prediction.

**Wire size is a requirement** (owner, 2026-12-06). Egress is the main running cost of realtime play (ADR-0007), so every message on the game data path is optimized for size:

- compact binary encoding, no JSON on the hot path;
- quantized values;
- delta snapshots against the last acknowledged state;
- nothing sent that the client cannot use.

Budget: **at most 0.5 GB per 8-player room-hour**. At that rate five 8-player rooms for 2 hours every evening stay inside Standard tier's 200 GiB of free egress. Full snapshots measured 1.7 GB in task-14.

**Wire-size check** ([#102](https://github.com/AndriiZakopets/pet-game/issues/102)): a deterministic test plays a recorded 8-player session through `sync-realtime`'s encoder and fails if the projected egress exceeds 0.5 GB per room-hour. It writes bytes per tick to the job summary; a change that grows them by more than 5% against `main` says so in its PR (checked by comparing with the stored baseline). The budget counts wire bytes, transport headers included (owner, 2026-12-13, [#69](https://github.com/AndriiZakopets/pet-game/issues/69)). The first game sends snapshots at 128 Hz. Until that check exists, the first game's codecs are measured this way, payload plus estimated headers, in `games/hurtom/core/src/codec/egress.test.ts` (baseline `games/hurtom/core/egress-baseline.json`). The kit's framing is measured in `packages/sync-realtime/src/server/wire-size.test.ts`: 8 scripted clients on the real server shell with a 50 ms round trip, a stand-in game payload of the first game's size, and every byte of the kit's framing, the clock pongs and 93 B of headers a packet. It asserts the framing stays within 8 B a snapshot plus 6 B a seat and prints the room total against the budget. At 128 Hz with 8 players that total is about 0.635 GB, over the budget: the headers alone take 0.346 GB. **Accepted MVP exception** (orchestrator, 2026-12-26, [#300](https://github.com/AndriiZakopets/pet-game/issues/300)): 128 Hz is kept at about 0.635 GB per 8-player room-hour, which stays within the free egress up to about 315 room-hours a month. The room total with the first game's real codecs is measured in `games/hurtom/definition/src/wire-total.test.ts`: 8 scripted bots on the demo level through the real server shell, about 0.64 GB per 8-player room-hour. It holds the total under a ceiling of 0.66 GB, just above that figure, instead of the budget, and fails when the total or a part moves more than 5% from `games/hurtom/definition/wire-baseline.json`, printing the change in the job summary ([#74](https://github.com/AndriiZakopets/pet-game/issues/74)).

## Performance budgets

Measured in task-1 and on the live server in task-14 (256 Hz tick, 256 Hz snapshots, Node on an e2-small in `europe-central2`):

- Client: 60 fps on a mid-range laptop with 8 players on screen; whole-world re-simulation ≈ 1.5% of a core at 256 Hz for 8 players.
- Server: one tick ≈ 0.2 ms; tick-timer lateness p99 under 2 ms. The live server process used about 6% of a core per player-pair, and an 8-player room at 256 Hz measured about 22% of a t2d-standard-1 core in task-20 (ADR-0007: about 4 such rooms per VM). Never busy-wait in the tick loop on shared-core machine types.
- Egress: about 1.7 GB per 8-player room-hour at 256/256 with full snapshots (≈ $4/month at 20 room-hours); delta encoding or 128 Hz snapshots reduce it.
- Own lag on a 39 ms round trip: key press → own frame ≈ 50–66 ms.
- **Platform shell initial load** (`apps/web`, first route, before any game bundle), gzip: **JavaScript ≤ 130 KB, CSS ≤ 20 KB, all critical-path resources ≤ 170 KB.** The stack spike's shell was ≈ 86 KB gzip of JavaScript; web.dev's baseline budget is 170 KB compressed on the critical path. Checked by size-limit in CI ([#102](https://github.com/AndriiZakopets/pet-game/issues/102)). If React cannot meet it, ADR-0006's revisit applies (Preact 11).
- **A game's lazy client bundle** (code only, gzip): **≤ 250 KB**, PixiJS included (≈ 95 KB in the spike). Assets are budgeted per game.

## Browser support

Latest two versions of Chrome, Edge, Firefox, Safari (desktop).

## Observability

- Structured JSON logs with `roomId`, `playerId`, `build`, `env` on every room-related line. Never log the `identityToken`.
- Key metrics: active rooms, players, tick duration, message rate, reconnects, client RTT. Each room server logs one `room server metrics` line a minute per game it holds rooms of or saw activity for (`packages/room-server/src/metrics.ts`: rooms, players, members' messages, reconnects, tick p99); `infra/bootstrap/observability.tf` turns its fields into log-based metrics and dashboard charts, and "lobby busy" lines into the busy count. Client RTT is not collected yet.
- Google Cloud Observability only (ADR-0013): Cloud Logging (30-day retention), Cloud Monitoring, Error Reporting (server and browser via `/api/client-errors`), Cloud Run auto-traces.
- No log line per tick or per message; invalid input is logged as a summary (at most one line per connection per 10 s).
- Metric labels only `env`, `pool`, `build`, `game` (never `roomId` or `playerId`), plus `reason` on the busy count `lobby_busy` (ADR-0013 → Signals: `lobby_busy_total{pool,reason}`); custom metrics stay under 150 MiB a month; at most 3 alert metric references.
- Cost guards (VM-hour cap, egress guard, cost brake, kill switch) follow ADR-0013.
- Times in UTC, ISO 8601.

## Change management

- Conventional Commits; semantic versioning for the product release; protocol version tracked separately.
- Small, focused PRs. Each PR states what it changes, how it was tested, the docs it touched, and the monthly cost of any new paid resource (sections of `.github/pull_request_template.md`).
- Decisions that are costly to reverse get an ADR.

## Enforcement

"Now" exists today; an issue number means specified there and built in Phase B (Bootstrap epic [#22](https://github.com/AndriiZakopets/pet-game/issues/22)); "review-only" means no tool can check it and the `reviewer` subagent and the owner check it on the PR.

| Rule | Check | Runs in | Status |
|---|---|---|---|
| Purity 1–2: core imports | oxlint `no-restricted-imports` and `import/no-nodejs-modules` overrides on core paths; core `package.json` dependency check; pnpm strict dependencies | pre-commit, CI `checks` | Now for `games/hurtom/core` (the `.oxlintrc.json` override, proved by `games/hurtom/core/src/purity.test.ts`, [#64](https://github.com/AndriiZakopets/pet-game/issues/64)); every other core path and the dependency check: [#98](https://github.com/AndriiZakopets/pet-game/issues/98) |
| Purity 3: ambient globals | oxlint `no-restricted-globals` on core paths; `types: []` → `tsc -b` | CI `checks` | Now for `games/hurtom/core` ([#64](https://github.com/AndriiZakopets/pet-game/issues/64)); the rest: [#98](https://github.com/AndriiZakopets/pet-game/issues/98) |
| Purity 4: `Math.random` and approximated `Math` functions | oxlint `no-restricted-properties` on core paths | CI `checks` | Now for `games/hurtom/core` ([#64](https://github.com/AndriiZakopets/pet-game/issues/64)); the rest: [#98](https://github.com/AndriiZakopets/pet-game/issues/98) |
| Architecture 5: determinism | replay tests with golden state hashes, in Node and three browsers: the probe game (`games/probe/core/fixtures/`, `golden.test.ts`, `apps/web/e2e/replay.spec.ts`; Chromium in CI, all three with `pnpm --filter @pet-game/web e2e:all`) and the first game (`games/hurtom/core/replays/`, `src/golden.test.ts`, `e2e/replays.spec.ts`; all three in CI) | CI `checks`, `e2e`, `replays` | Now |
| Package boundaries | `pnpm boundaries:check` (`scripts/checks/package-boundaries.ts`): every workspace `package.json`, packages classified by folder, the web shell's and the standard room server's dependency closures; oxlint `no-restricted-imports` overrides for manifests, platform packages and `apps/web`, proved by lint fixtures (`scripts/checks/boundary-lint.test.ts`) | `pnpm verify`, CI `checks` | Now ([#43](https://github.com/AndriiZakopets/pet-game/issues/43)); per-path import rules for the other rows of the table: [#98](https://github.com/AndriiZakopets/pet-game/issues/98) |
| Lint and format | `oxfmt --check`, `oxlint --type-aware` (pre-commit: `oxlint` without `--type-aware`) | `.githooks/pre-commit` (staged files), CI `checks` | Now ([#98](https://github.com/AndriiZakopets/pet-game/issues/98), [#101](https://github.com/AndriiZakopets/pet-game/issues/101)) |
| Inline disable has a reason; no `.only`; skip names an issue (`#N`) | oxlint (`no-focused-tests`, disable-directive check) + a grep check | CI `checks` | [#98](https://github.com/AndriiZakopets/pet-game/issues/98) |
| Testing 3: coverage | Vitest `coverage.thresholds` per core glob | CI `checks` | Now for `games/hurtom/core` (its `vitest.config.ts`, [#64](https://github.com/AndriiZakopets/pet-game/issues/64)); every core path: [#99](https://github.com/AndriiZakopets/pet-game/issues/99) |
| Testing 4: mutation | StrykerJS `thresholds.break` | CI `mutation`, weekly | `games/hurtom/core` locally (`pnpm --filter @pet-game/hurtom-core mutation`, [#64](https://github.com/AndriiZakopets/pet-game/issues/64)); CI and every core path: [#99](https://github.com/AndriiZakopets/pet-game/issues/99) |
| Testing 5: flaky tests | Playwright `retries: 1`, `forbidOnly`; flaky list in the job summary | CI e2e | Now: `retries: 1`, `forbidOnly` (`apps/web/playwright.config.ts`, [#137](https://github.com/AndriiZakopets/pet-game/issues/137)); flaky list in the job summary: [#28](https://github.com/AndriiZakopets/pet-game/issues/28) (ADR-0011) |
| Testing 1: test at the lowest level; regression test first | — | — | review-only |
| Docs 1–6 | PR template sections; `pr-body` job | GitHub, CI | Now (template), [#100](https://github.com/AndriiZakopets/pet-game/issues/100) |
| Docs 7: drift checks | links and ADR index: `scripts/checks/` in `.github/workflows/ci.yml` → `checks`; the rest of the list above | CI | Now (links, ADR index; [#37](https://github.com/AndriiZakopets/pet-game/issues/37)), [#100](https://github.com/AndriiZakopets/pet-game/issues/100) |
| Wire-size budget | egress projection test | CI `checks` | [#102](https://github.com/AndriiZakopets/pet-game/issues/102) |
| Shell and game KB budgets | size-limit | CI `checks` | [#102](https://github.com/AndriiZakopets/pet-game/issues/102) |
| Other performance budgets (fps, tick time) | bot runs report them; no gate yet | bots | review-only until a gate is specified |
| Change management: Conventional Commits, PR title | `.githooks/commit-msg`, `pr` job (`.github/workflows/pr.yml`), both with `commitlint.config.js` | git, CI | Now ([#101](https://github.com/AndriiZakopets/pet-game/issues/101)) |
| Architecture 1–3 and 6–7 beyond the lint rules; observability fields | — | — | review-only |

## Sources

Accessed 2026-12-06.

- oxlint configuration (`overrides` with `files` globs; `jsPlugins`, alpha): https://oxc.rs/docs/guide/usage/linter/config.html
- oxlint rules (`no-restricted-imports` with `patterns` `group` globs, `no-restricted-globals`, `no-restricted-properties`, `react/no-danger`, `vitest/no-focused-tests`, 36 `jsx-a11y` rules): https://oxc.rs/docs/guide/usage/linter/rules.html
- Vitest coverage thresholds per glob (`coverage.thresholds['glob']`, `perFile`): https://vitest.dev/config/coverage
- StrykerJS configuration (`thresholds` `high`/`low`/`break`, `incremental`, `force`, `mutate` globs): https://stryker-mutator.io/docs/stryker-js/configuration/
- ECMAScript: `**` (Number::exponentiate, 6.1.6.1.3) is implementation-approximated (verified); the list of implementation-approximated `Math` functions (21.3.2) is **unverified** here and re-checked in [#98](https://github.com/AndriiZakopets/pet-game/issues/98): https://tc39.es/ecma262/multipage/numbers-and-dates.html#sec-function-properties-of-the-math-object
- Playwright retries and flaky tests (`retries`, `forbidOnly`, status `flaky`): https://playwright.dev/docs/test-retries, https://playwright.dev/docs/api/class-testconfig
- lychee link checker (`--offline`, `--include-fragments`): https://github.com/lycheeverse/lychee
- size-limit (fails CI over the limit; Brotli by default, `gzip: true`): https://github.com/ai/size-limit
- web.dev, Performance budgets 101 (170 KB compressed critical path baseline): https://web.dev/articles/performance-budgets-101
- Alex Russell, The Performance Inequality Gap, 2026 (critical-path JS budgets of roughly 0.3–0.6 MiB at 3 s): https://infrequently.org/2025/11/performance-inequality-gap-2026/
- Conventional Commits 1.0.0: https://www.conventionalcommits.org/en/v1.0.0/
