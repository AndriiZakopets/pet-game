# `@pet-game/skyline-core`

The first game's functional core (working id `skyline` until [#61](https://github.com/AndriiZakopets/pet-game/issues/61) names the game): its simulation, the fixed-point math it runs on and the golden replay harness that proves it is deterministic. Pure code only ([engineering.md → Purity rules for core paths](../../../docs/standards/engineering.md#purity-rules-for-core-paths)); the game's rules are in its [design document](../../../docs/games/skyline/design.md).

| File | What |
|---|---|
| `src/fixed.ts` | Q16.16 fixed-point numbers |
| `src/sim.ts` | State, `step` (one 256 Hz tick), `hashState`. Until [#65](https://github.com/AndriiZakopets/pet-game/issues/65) and [#66](https://github.com/AndriiZakopets/pet-game/issues/66) `step` is a placeholder with no game rules |
| `src/replay.ts` | The replay format, its file encoding and `runReplay` |
| `src/golden.ts` | Golden replay files: record, read, play and compare |
| `replays/` | The golden replays and `record.ts`, which writes them |
| `e2e/replays.spec.ts` | The goldens in Chromium, Firefox and WebKit |
| `lint-fixtures/` | Files that must fail the core lint rules (`src/purity.test.ts`) |

## Commands

From the repository root:

- `pnpm --filter @pet-game/skyline-core test`: unit, property and golden replay tests on Node, with the coverage gate (100% lines, functions and statements per file, ≥ 95% branches, 100% branches for `src/fixed.ts`).
- `pnpm --filter @pet-game/skyline-core e2e`: the golden replays in the three browsers (install them once with `pnpm run setup --all`). CI runs it in the `replays` job of `.github/workflows/ci.yml` when this package is affected; the job summary lists each replay's final hash per browser next to the one recorded on Node.
- `pnpm --filter @pet-game/skyline-core mutation`: StrykerJS on `src/`, failing below a score of 80 ([engineering.md → Testing 4](../../../docs/standards/engineering.md#testing)); the HTML report is `reports/mutation/index.html`. CI does not run it yet ([#99](https://github.com/AndriiZakopets/pet-game/issues/99)). Stryker cannot rerun a fast-check property test (its name carries the seed), so what a property checks needs an example test too for Stryker to count it.

## Fixed point

Simulation numbers are `Fx`: **Q16.16 in a signed 32-bit integer**, so a value `v` means `v / 65536`. That gives −32,768 to 32,767.99998 (a level up to 32,768 px wide) in steps of 1/65,536 px; at 256 Hz an acceleration of 1,800 px/s² is exactly 1,800 units per tick².

- Make values with `fx(3)`, `ratio(3, 2)` (1.5) or `fromRaw(n)` and convert per-second constants once with `perTick`; never cast a number to `Fx`.
- Rounding is floor (toward minus infinity); overflow wraps to 32 bits, as integer arithmetic does. Keep values in range rather than relying on the wrap.
- `mul` and `div` are exact: they split the operands so every intermediate stays below 2^53, where doubles are exact.
- Use `toNumber` only for drawing, never as simulation input.
- Plain `+`, `-` and `*` on `Fx` give a `number`, so the types catch most slips; use `add`, `sub`, `mulInt`.

## Replays

A replay is `{ simVersion, levelId, seats, inputs }`, where `inputs[t - 1][seat]` holds the input bits (`left` 1, `right` 2, `jump` 4, `interact` 8) that seat holds during tick `t`. On disk it is `ReplayData`: JSON with only the ticks where a seat's input changes, as `[tick, seat, input]`, and a `format` number for the file layout. `decodeReplay` accepts only the one canonical form and throws `ReplayError` on anything else.

A **golden replay** is a replay file plus `name` and `expected`: the state hash after the last tick and after every 256th tick (`checkpoints`, which show roughly where two runs start to differ). Every file in `replays/` is played on Node (`src/golden.test.ts`) and in the three browsers (`e2e/replays.spec.ts`); a hash that differs fails the test and names the replay.

### Add a replay from a local game as a golden

1. Play the situation you want to keep in a local game. The game runs locally once it is registered on the realtime pool ([#74](https://github.com/AndriiZakopets/pet-game/issues/74)); that task adds the dump of a room's inputs as a `ReplayData` file. Until then, write the file by hand or with a script (`record.ts scripted` shows how).
2. Turn it into a golden: `node games/skyline/core/replays/record.ts add <replay.json> "<name>"`. It plays the replay on Node and writes `replays/<name as a slug>.json` with the hashes.
3. `pnpm format`, then run `pnpm --filter @pet-game/skyline-core test` and `pnpm --filter @pet-game/skyline-core e2e` and commit the file.

### When the simulation changes

A change to what any replay plays to is a new `SIM_VERSION` (in `src/sim.ts`): replays recorded for another version refuse to play. Bump it, run `node games/skyline/core/replays/record.ts rerecord` to re-record every golden with the same inputs, and say in the PR why the hashes changed. A golden whose hashes change without a version bump is a determinism bug.
