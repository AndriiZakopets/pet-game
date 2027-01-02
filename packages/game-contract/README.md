# `@pet-game/game-contract`

The game contract: what a game is to the platform ([ADR-0017 → Game contract](../../docs/adr/0017-platform-room-runtime.md#game-contract), as amended by [ADR-0007 → Deploy only what changed](../../docs/adr/0007-runtime-and-deploys.md)), and the conformance kit every game runs in its own tests. The platform never imports a game: games implement these types and are listed in one registry per entry app.

## The three entry points

A game is four packages, `games/<id>/{core,manifest,definition,client}`, and may have an authoring tool beside them (`games/<id>/levels`, the Tiled converter of Hurtom; no package depends on it). Three of the four are entry points of the contract (`src/index.ts`):

| Type | Package | What it holds | Imported by |
|---|---|---|---|
| `GameManifest` | `games/<id>/manifest` | `id`; `versions` (`simVersion`, `gameProtocol`, `snapshot`); `players` (`min`, `max`, `seatHoldMs`); `settings` (schema, defaults, the settings section's message keys); `messages` (the schema of the game's control messages); `hosting.pool`; `catalog` (`hidden`, title and description keys, and the optional `howToPlayKeys` and `controlsKeys` the game's own page lists); `i18n` (the namespace, which is the id, and one lazy catalog per locale) | the web shell and the standard room server (every manifest), the definition, the client |
| `GameDefinition<S, Sync>` | `games/<id>/definition` | `manifest`; `sync`, the kit's game shape (for the realtime kit `RealtimeGame<S>` from `@pet-game/sync-realtime`), with `isSafePoint` and, optionally, the host's `restart` ([#301](https://github.com/AndriiZakopets/pet-game/issues/301)); `snapshot { encode, decode, migrate }` | the room server of the game's pool, the bots, the game's client |
| `GameClientModule` | `games/<id>/client` | `gameId` and `texts(locale)` (the field's label, the controls and, optionally, `resultValue`: the name of the number the results show per player); optionally `seatColour(seat)`, the colour the game draws a seat in, for the shell's player list in the in-game menu ([#262](https://github.com/AndriiZakopets/pet-game/issues/262)); a kit extends it with how the game mounts (`RealtimeGameClient` in `@pet-game/sync-realtime/client`, whose `mount` reports each `RoundResult`: the round's time and that number per player, [#301](https://github.com/AndriiZakopets/pet-game/issues/301)) | the web shell, as a lazy chunk |

Rules the types alone cannot hold, checked by the kit and the boundary checks:

- The manifest imports neither the game's `core`, `definition` or `client` nor a sync kit, so the standard room server and the web shell never load a simulation or a renderer. Schemas use Zod's core type (`$ZodType`), so a manifest can build them with `zod/mini`: the probe manifests add about 4 KB gzip to the shell's bundle with it.
- The definition is shell glue and holds no logic: every function it references is pure ([research 013 → section 4](../../docs/research/013-platform-room-runtime.md#4-the-game-contract-sketch)).
- `snapshot.decode` returns `null` for bytes that are not a state and never throws. `snapshot.migrate(from, bytes)` lifts bytes of any older snapshot version to the current one, returns the bytes themselves at the current version and `null` for a version the game never had.
- `players.min` and `players.max` are the only player limits: `room-core` refuses a start with fewer than `min` connected seated players and seats at most `max`; past it a member joins without a seat. There is no platform-wide cap ([VISION](../../docs/VISION.md): about 8 is a sizing guideline).
- Message IDs are `<id>.<area>.<name>`, and the uk and en catalogs have the same IDs ([i18n.md](../../docs/standards/i18n.md) rule 8).

Not in the contract yet (MVP demo scope, [#43](https://github.com/AndriiZakopets/pet-game/issues/43)): `players.joinInProgress`, and the HUD and settings section of `GameClientModule` ([#279](https://github.com/AndriiZakopets/pet-game/issues/279); the results are the shell's, from the `RoundResult` a game reports, [#301](https://github.com/AndriiZakopets/pet-game/issues/301)); the settings form and the server's validation of settings against `settings.schema` ([#44](https://github.com/AndriiZakopets/pet-game/issues/44)); `migrate` on the resume path ([#280](https://github.com/AndriiZakopets/pet-game/issues/280)); validating `messages` at the shell edge ([#49](https://github.com/AndriiZakopets/pet-game/issues/49), [#59](https://github.com/AndriiZakopets/pet-game/issues/59)).

## The conformance kit

`@pet-game/game-contract/testing` (Vitest and fast-check; `src/testing/`). In a game's tests:

```ts
import { describeGameConformance } from "@pet-game/game-contract/testing";

describeGameConformance({
  manifest: myGame,
  definition: {
    definition: myGameDefinition,
    states, // fast-check arbitrary of valid states, for the snapshot round trip
    olderSnapshots: [], // one { version, bytes } sample per snapshot version older than the current
    inputs, // fast-check arbitrary of inputs to `play`, for example a script of ticks
    play, // runs the sync functions on an input and returns what they produced
  },
});
```

A game with no definition yet calls `describeManifestConformance(manifest)`. The kit fails a game when:

- the manifest: the id is not lowercase letters, digits and `-`; a version is not a whole number of at least 1; `players.min` is below 1 or above `players.max`; the settings defaults fail the schema; the namespace is not the id;
- the catalogs: the uk and en catalogs differ in IDs; an ID is outside the namespace or has no text; the title, the description, a how-to-play, a controls or a settings message key is missing in a locale;
- the definition: it names another manifest; `sync.simVersion` or `sync.maxPlayers`, where the kit's shape has them, differ from the manifest; `decode(encode(state))` is not the state; `decode` throws on random bytes; `migrate` changes bytes at the current version or accepts a version the game never had; an older snapshot version has no sample or its sample does not migrate to a state;
- the sync functions: `play` gives a different result for the same input, or changes its input.

The checks are functions that return the problems they find (`checkManifest`, `checkCatalogs`, `checkDefinition`; the first and the last are async, because fast-check 5 runs a property through a promise); `src/testing/checks.test.ts` breaks a fixture game one way at a time to prove each fails.

## Boundaries

Two checks hold the package boundaries ([engineering.md → Package boundaries](../../docs/standards/engineering.md#package-boundaries)):

- `pnpm boundaries:check` (`scripts/checks/package-boundaries.ts`, in `pnpm verify` and CI `checks`) reads every workspace `package.json` and classifies packages by folder: no platform package depends on a game or an app; a manifest depends on no game `core`, `definition`, `client` or sync kit; `apps/web` depends on no game `core` or `definition` and reaches one only through a game's `client`; `apps/room-server-standard` reaches no `client`; no package depends on a game's `levels` authoring tools.
- oxlint `no-restricted-imports` overrides in `.oxlintrc.json` refuse the same imports in source, proved by the fixtures in `games/probe/manifest/lint-fixtures/` and `lint-fixtures/` here (`scripts/checks/boundary-lint.test.ts`). The platform and web rules match game packages by name (`@pet-game/probe-*`, `@pet-game/hurtom-*`), so a new game adds its name there ([#279](https://github.com/AndriiZakopets/pet-game/issues/279) weighs a scope for game packages instead).

## How to add a game

1. **Name and design.** The id is the game's working id (lowercase, `-`), also its message namespace; the design document is `docs/games/<id>/design.md`.
2. **Core** (`games/<id>/core`): the pure simulation ([engineering.md → Purity rules](../../docs/standards/engineering.md#purity-rules-for-core-paths)); its `SIM_VERSION`.
3. **Manifest** (`games/<id>/manifest`): export a `GameManifest`. Dependencies: `@pet-game/game-contract` and `zod` only (build schemas with `zod/mini`). Put the catalogs in `src/messages/{uk,en}.json` with the title and description keys, and, for a game the home page lists (`catalog.hidden: false`), the `howToPlayKeys` and `controlsKeys` its own page shows, one short message each (the kit checks the keys it finds exist in both locales but does not require them: a reviewer checks that a listed game has them) (a manifest package with two games, like `games/probe/manifest`, uses one folder per id: `src/messages/<id>/{uk,en}.json`), load them with `() => import("./messages/uk.json", { with: { type: "json" } })`, and export `"./messages/*"` if the client bundles them. Copy `versions.simVersion` from the core.
4. **Definition** (`games/<id>/definition`): export a `GameDefinition` whose `manifest` is the manifest, whose `sync` is the kit's game shape built from the core and whose `snapshot` is the state codec; `migrate` passes the current version through.
5. **Client** (`games/<id>/client`): export the kit's client module (`RealtimeGameClient<HTMLCanvasElement>` for the realtime kit); its strings come from the manifest's catalogs. Show each player's nickname over their player: the realtime link's `nicknameOf(seat)` gives it as the member list has it now, and the game draws it as text only (canvas `fillText`, never markup).
6. **Conformance:** call `describeGameConformance` in the definition's tests, with a `play` that runs the sync functions; run `pnpm --filter @pet-game/<id>-definition test`.
7. **Register it**, once per entry app:
   - `apps/web/src/games.ts`: `{ manifest, loadClient: async () => (await import("@pet-game/<id>-client")).<client> }`, and the manifest and client in `apps/web/package.json`;
   - `apps/room-server-standard/src/games.ts`: the manifest in `MANIFESTS` (every game, since every lobby runs on the standard pool) and, for a standard-pool game, its definition;
   - `apps/room-server-realtime/src/games.ts`: `realtimeEntry(<definition>)` in `REALTIME_GAMES` for a realtime-pool game;
   - each app's `package.json` and `tsconfig.json` references.
8. **Lint:** add `@pet-game/<id>-*` to the platform and `@pet-game/<id>-core` to the web shell's `no-restricted-imports` groups in `.oxlintrc.json`, and the new packages to the root `tsconfig.json` references.
9. **Check:** `pnpm verify` (it runs `pnpm boundaries:check`), then `pnpm dev` and open the game's page, `/uk/games/<id>` (or `/uk/?game=<id>`), and create a room there; the home page lists it unless `catalog.hidden` is true.
