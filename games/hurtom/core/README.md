# `@pet-game/hurtom-core`

The first game's functional core (the game is Гуртом / Hurtom, id `hurtom`): its simulation, the fixed-point math it runs on, the runtime level format and the golden replay harness that proves it is deterministic. Pure code only ([engineering.md → Purity rules for core paths](../../../docs/standards/engineering.md#purity-rules-for-core-paths)); the game's rules are in its [design document](../../../docs/games/hurtom/design.md).

| File | What |
|---|---|
| `src/fixed.ts` | Q16.16 fixed-point numbers |
| `src/world.ts` | Fixed dimensions: tile, body, view, seats |
| `src/level.ts` | The runtime level format, its migrations and `compileLevel` |
| `src/levels/` | The levels as data, compiled by id (`levelById`): three hand-written test levels and the levels converted from Tiled maps by `games/hurtom/levels` into `data/`, of which the demo level `demo` is registered ([#263](https://github.com/AndriiZakopets/pet-game/issues/263), its tests in `src/levels/demo.test.ts`) and `steps`, the converter's reference map, is not |
| `src/collide.ts` | Bodies against solid tiles: `moveBody`, `overlapsSolid` |
| `src/contact.ts` | Bodies against tiles and each other: `moveAmong`, `standsOn` |
| `src/input.ts` | The input bits: `left`, `right`, `jump`, `interact` |
| `src/tuning.ts` | Every movement and camera constant in one per-second table (`TUNING`) and its per-tick conversion (`tickTuning`) |
| `src/objects.ts` | Plates, buttons and gates: their tick (`stepObjects`), the gates' solid parts (`gateBox`, `gateBoxes`) and the cues for the renderer and audio (`objectCues`) |
| `src/movement.ts` | The bodies' tick (`stepBodies`; `stepBody` for one alone): running, jumping, falling, the jump assists and stacking |
| `src/camera.ts` | The shared camera: `initCamera`, `stepCamera`, `viewSpan` |
| `src/sim.ts` | State, `step` (one 256 Hz tick on a level: every body, respawn, the objects, the camera, the exit), the level's flow (`startLevel`, `seatVacated`, `seatTaken`, `levelResult`, `nextLevel`, `isSafePoint`), `hashState` |
| `src/replay.ts` | The replay format, its file encoding and `runReplay` |
| `src/golden.ts` | Golden replay files: record, read, play and compare |
| `src/codec/bytes.ts` | The codecs' byte pieces: bounded writer, reader, varints, zigzag, `DecodeError` |
| `src/codec/input.ts` | The input codec: one display frame's inputs, bit-packed (`encodeInputs`, `decodeInputs`) |
| `src/codec/snapshot.ts` | The snapshot codec: keyframes and deltas (`encodeSnapshot`, `decodeSnapshot`, `SEAT_FIELDS`) |
| `src/codec/egress.test.ts`, `egress-baseline.json` | The egress test and the bytes it compares with |
| `fixtures/codec/` | The codecs' fixtures, per codec and version (`snapshot/v<k>/`, `input/v<k>/`), `record.ts`, which writes them, and `released.json`, the SHA-256 of every shipped snapshot fixture |
| `replays/` | The golden replays and `record.ts`, which writes them |
| `e2e/replays.spec.ts` | The goldens in Chromium, Firefox and WebKit |
| `bench/tick.ts` | The 8-player tick benchmark |
| `lint-fixtures/` | Files that must fail the core lint rules (`src/purity.test.ts`) |

## Commands

From the repository root:

- `pnpm --filter @pet-game/hurtom-core test`: unit, property and golden replay tests on Node, with the coverage gate (100% lines, functions and statements per file, ≥ 95% branches, 100% branches for `src/fixed.ts`).
- `pnpm --filter @pet-game/hurtom-core e2e`: the golden replays in the three browsers (install them once with `pnpm run setup --all`). CI runs it in the `replays` job of `.github/workflows/ci.yml` when this package is affected; the job summary lists each replay's final hash per browser next to the one recorded on Node.
- `pnpm --filter @pet-game/hurtom-core bench`: the mean time of one 8-player tick (#67's budget: 0.2 ms).
- `pnpm --filter @pet-game/hurtom-core mutation`: StrykerJS on `src/`, failing below a score of 80 ([engineering.md → Testing 4](../../../docs/standards/engineering.md#testing)); the HTML report is `reports/mutation/index.html`. CI does not run it yet ([#99](https://github.com/AndriiZakopets/pet-game/issues/99)). Stryker cannot rerun a fast-check property test (its name carries the seed), so what a property checks needs an example test too for Stryker to count it.

## Fixed point

Simulation numbers are `Fx`: **Q16.16 in a signed 32-bit integer**, so a value `v` means `v / 65536`. That gives −32,768 to 32,767.99998 (a level up to 32,768 px wide) in steps of 1/65,536 px; at 256 Hz an acceleration of 1,800 px/s² is exactly 1,800 units per tick².

- Make values with `fx(3)`, `ratio(3, 2)` (1.5) or `fromRaw(n)` and convert per-second constants once with `perTick`; never cast a number to `Fx`.
- Rounding is floor (toward minus infinity); overflow wraps to 32 bits, as integer arithmetic does. Keep values in range rather than relying on the wrap.
- `mul` and `div` are exact: they split the operands so every intermediate stays below 2^53, where doubles are exact.
- Use `toNumber` only for drawing, never as simulation input.
- Plain `+`, `-` and `*` on `Fx` give a `number`, so the types catch most slips; use `add`, `sub`, `mulInt`.

## Levels

A level reaches the core as `LevelData`, plain JSON-shaped data with a `formatVersion` (now 2). Levels are drawn in Tiled and converted into this format by `games/hurtom/levels` ([#63](https://github.com/AndriiZakopets/pet-game/issues/63), ADR-0019, [#292](https://github.com/AndriiZakopets/pet-game/issues/292); its README says how); the converted data is committed in `src/levels/data/` as one typed module per level, never edited by hand, and registering one is an import and an entry in `LEVEL_DATA`, and test fixtures in `src/levels/` stay hand-written. `compileLevel(data)` takes it as `unknown`, migrates an older version (`migrateLevel`; version 0 is the first draft layout, version 1 had held buttons listed by their gates) and returns `{ ok: true, level }` or `{ ok: false, problems }` with every problem it found, each naming its field.

- **Coordinates:** whole pixels, y down, (0, 0) at the top-left. A point is a body's top-left corner. Tiles are 16 px, bodies 24 × 24 px, the view 32 × 18 tiles (`src/world.ts`).
- **`tiles`:** rows top to bottom, one character per tile: `.` empty, `#` solid. Exactly 18 rows (a level is as high as the view) and 32 to 1,024 columns. The sides and top are walls; the bottom is open.
- **`spawns`:** exactly 8, one per seat, which double as respawn points, all inside one view (from the leftmost body's left edge to the rightmost's right edge at most 512 px), since players cannot leave the camera's view; **`respawns`:** more respawn points. At every camera position one of them must be in view (design.md → Falling out).
- **`exit`:** the exit zone, a rectangle inside the level, off solid tiles and gates, with room for all 8 bodies wholly inside it, side by side or stacked (`⌊w / 24⌋ × ⌊h / 24⌋` at least 8).
- **`objects`:** at most 64, as rectangles with unique ids, inside the level, off solid tiles and not overlapping each other: `plate` (on while a body overlaps it), `button` (toggled by `interact`) and `gate` (a solid body). A plate or button lists in `links` the ids of the gates it opens, at least one; in Tiled the links are the `object` properties `opens`, `opens2`, `opens3` and `opens4` of the plate or button, so one object opens up to four gates (ADR-0019). Every gate is linked by something, every link names a gate, and the links form no cycle. The rules are under Plates, buttons and gates below.

A field the format does not know (a misspelt `respwans`, say) is a problem too, at every level of the data.

A change to the layout is a new `formatVersion` with a pure migration from the one before (`MIGRATIONS` in `src/level.ts`) and a test from a fixture of the old version.

Collision (`moveBody`) moves a body along x, then y, visiting every tile column or row its leading edge enters and stopping it flush against the first solid one, so no speed tunnels through a tile. It takes moves of at most one view width a tick on each axis (`MAX_MOVE`) and throws a `RangeError` on a longer one. Property tests check that a body never overlaps a solid tile and that no fall speed passes a one-tile floor (`src/collide.test.ts`).

## Movement and the camera

Each tick `step` runs every body in play (`stepBodies`), then respawn (Level flow, below), then the plates, buttons and gates (`stepObjects`, below), then the camera (`stepCamera`), then the exit check. The rules are in [design.md → Movement and jump](../../../docs/games/hurtom/design.md#movement-and-jump) and [→ Camera](../../../docs/games/hurtom/design.md#camera); the order inside a body's tick is in the comment at the top of `src/movement.ts`.

- **Constants:** only in `TUNING` (`src/tuning.ts`), in px/s, px/s², px and ms; `tickTuning(hz)` converts them once (`TICK_TUNING` at 256 Hz). A test runs a jump at 128 and 256 Hz and finds the apex within 1 px, so a tick-rate change is a `SIM_VERSION` bump and a re-tune.
- **Timers in state:** a seat's `coyote` and `buffer` count ticks, so a snapshot carries them and every screen agrees.
- **Camera:** `state.camera.x` is the view's left edge. It heads for the mean x of the bodies in play at a capped speed, inside the level and never so far that one leaves the view; they are held between `viewSpan(camera)`'s bounds.
- **Stacking:** bodies are solid to each other ([design.md → Stacking](../../../docs/games/hurtom/design.md#stacking)). Each body decides its intent from where every body stands at the start of the tick; then they move one at a time, lowest first (y descending, then x ascending), each against the tiles and the others where they stand by then, so no two bodies ever overlap. Two bodies cannot tie on that order, so the result does not depend on the order of the seats (a property test permutes them). A body whose feet are exactly on another's head, sharing some width, is its rider: it is carried by its carrier's sideways move and falls with it, from the positions alone, so the state has no support fields.

## Level flow

The rules are in [design.md → Win](../../../docs/games/hurtom/design.md#win) and [→ Falling out, respawn and restart](../../../docs/games/hurtom/design.md#falling-out-respawn-and-restart) ([#73](https://github.com/AndriiZakopets/pet-game/issues/73)); the order is in the comment at the top of `src/sim.ts`.

- **State:** each seat has `seated` (1 while a player holds it, 0 when vacant: `VACANT_SEAT`, no body), `fallen` (ticks since its body fell out, 0 while it plays) and `respawns` (falls this level); the state has `startTick` and `doneTick` (0 while the level is played). The snapshot carries them and `hashState` covers them.
- **Falling out:** a body whose top passes the level's bottom is out of play at once (`inPlay` false): it no longer collides, presses plates or holds the camera, and its seat counts a respawn. After `respawnTicks` (`respawnMs`, 1,000 ms) it reappears at rest on `respawnPoint` (in view, nearest the camera's centre) on the first tick no body in play covers that point. Several ready at once go longest wait first, then lowest, then leftmost, so the result does not depend on seat order (a property test permutes the seats); only two seats in the very same state (taken on one tick) go in seat order.
- **Exit:** the level is complete on the tick every seated body is in play and wholly inside the exit zone; a vacant seat does not count, and with nobody seated it never completes. From then on `step` only counts the tick and `isSafePoint(state)` is true; `levelResult(state)` gives the round's summary: the level, its time in ticks and each seated player's respawns (the seated bodies in play, which on the completing tick is every seated player).
- **Seats:** `seatVacated(state, seat)` removes the body. `seatTaken(level, state, seat)` before the level's first tick puts the body on the seat's own spawn point and centres the camera again, so players seated one by one at the start (the kit's `addPlayer` after `initState(level, 0)`) start together; later it brings the body in at the respawn point when it is free, without counting a respawn. A seat taken after the level is complete stays without a body until a restart (a finished level's `step` only counts ticks), and `levelResult` leaves it out; a seat vacated afterwards drops out of it too, so read it on the completing tick.
- **Restart and the next level:** `startLevel(level, state)` starts `level` from its spawn points with the state's seats and tick: the same level for the host's restart, the next one after a completed level. `nextLevel(sequence, levelId)` names it, `undefined` after the last. The sequence itself and when to call these are the definition's (`games/hurtom/definition`: the one level `LEVEL_ID` for now; the host's restart is the kit's `restart` hook, `startLevel(levelOf(state), state)`, [#301](https://github.com/AndriiZakopets/pet-game/issues/301)).

## Plates, buttons and gates

The rules are in [design.md → Button and gate](../../../docs/games/hurtom/design.md#button-and-gate); the order inside their tick is in the comment at the top of `src/objects.ts`.

- **State:** `state.objects[i]` belongs to `level.objects[i]`: a plate or button is 1 while on, 0 while off; a gate holds how far open it is in ticks, 0 to `TICK_TUNING.gateTicks` (`gateMs`, 500 ms). The snapshot carries it and `hashState` covers it.
- **Tick:** after the bodies move (and respawn), a plate is on while any body overlaps it; a button toggles once when any seat whose body overlaps it presses `interact`; a gate moves one tick toward open while any plate or button linked to it is on, toward closed otherwise. No rule reads a seat's index, so the result does not depend on seat order (a property test permutes the seats).
- **Solid parts:** a gate keeps its top edge and moves its bottom edge, so its solid part is its top `h - ⌊h × opening / gateTicks⌋` px (`gateBox`). A body standing on a gate stays put while it opens and falls once it is fully open, when nothing of it is left. Bodies collide with the solid parts as they stand at the start of the tick (`stepBodies`' `obstacles`) and can stand on one; step-up and corner correction do not apply to them.
- **Never crushes:** a closing step that would overlap a body is not taken, so the gate waits flush above the body and closes on once it has left; no body ever overlaps a gate (a property test).
- **Cues:** `objectCues(level, before, after, gateTicks)` lists what happened between two consecutive states: a plate or button `on` / `off`, a gate `opening` / `closing` (its sources changed) and `open` / `closed` (it got there). It reads the states alone, so a client derives the cues from the snapshots it plays. A cue for a gate stopped by a body needs a third state and is left to the renderer and audio tasks.
- **Crates** ([#68](https://github.com/AndriiZakopets/pet-game/issues/68)) press plates once they are bodies.

## Wire codecs

What the game sends between client and server ([engineering.md → Netcode](../../../docs/standards/engineering.md#netcode-summary): compact binary, delta against the last acknowledged state, at most 0.5 GB per 8-player room-hour). Both decoders take any bytes and return `{ ok: true, value }` or `{ ok: false, error }` with a `DecodeError` (`too-long`, `truncated`, `trailing`, `version`, `malformed`, `range`, `base`); they never throw and refuse bytes longer than the format's largest message before reading them. Every message has one encoding, so a decoded message re-encodes to the same bytes (fuzzed with fast-check in `src/codec/*.test.ts`).

- **Input codec** (`src/codec/input.ts`): one message per display frame: the codec version, the first tick, the count (1 to 64) and the 4-bit inputs two to a byte, at most `MAX_INPUT_BYTES` (39). It is not on the wire: clients send the `sync-realtime` kit's own input message, one byte per seat per tick masked by the game's `inputMask`. Client → server traffic is ingress, which the egress budget does not count, and a packed format would need a new room protocol version (decided by agent, 2026-12-26, [#300](https://github.com/AndriiZakopets/pet-game/issues/300)). It stays as the bounded format and its fixtures, should that change.
- **Snapshot codec** (`src/codec/snapshot.ts`): a keyframe (the whole state; also the room snapshot's bytes, `migrateSnapshot`), or a delta against a base state the caller names. The kit carries it as the game's delta codec (`RealtimeGame.delta`, wired in `games/hurtom/definition`). A delta carries the gap in ticks, a change mask over the camera, the seats, the objects and the level's ticks, per changed seat a field mask and each field's difference from its prediction, the changed objects with their differences, and the level's changed ticks. Values are exact, never rounded: the client re-simulates from the snapshot and its state hash must match. The layout is in the comment at the top of the file. Its predictions and field bounds read `TICK_TUNING`, so a delta decoded under other tuning gives a wrong state without an error. This is safe because any tuning change bumps `SIM_VERSION`, and the kit's client refuses the snapshot stream of a room whose `simVersion` differs from the game's, never decoding it (status `outdated` or `roomOutdated`, `packages/sync-realtime/src/client/index.ts`).
- **Egress:** `src/codec/egress.test.ts` plays 8 scripted bots for 60 s on `test-steps` (whose plate by the spawn points they press, so its gate opens and closes: the test checks it) with snapshots at 128 Hz (every second tick; owner, 2026-12-13, [design.md → Owner decisions](../../../docs/games/hurtom/design.md#owner-decisions)), counts the bytes per channel, projects them to a room-hour, prints a table (and writes it to the CI job summary) and fails when the snapshots with their estimated transport headers (93 B a packet) pass 0.5 GB per room-hour or a channel moves more than 5% either way from `egress-baseline.json`. A change that moves them updates the baseline and states the change in its PR. The `sync-realtime` framing is not counted here: the room's total on the wire, with the kit's framing, the clock pongs and the headers, is `games/hurtom/definition/src/wire-total.test.ts` (baseline `games/hurtom/definition/wire-baseline.json`).

### How a mechanic adds state without breaking N-1

The keyframe is also the room snapshot (`migrateSnapshot`), so a new layout follows expand/contract ([live-compatibility.md](../../../docs/standards/live-compatibility.md) rule 6: version N must still read what N+1 writes, so a rollback can restore the room; #57's release suite checks that N restores a snapshot N+1 wrote). Rule 2 (the wire protocol accepts N-1) applies to the netcode messages too. So it takes two releases:

1. **Release 1, read the new version:** add the field (a seat's field is a row of `SEAT_FIELDS`: its key, range and prediction, if any, from fields above it; other state is a new part of the keyframe and of the delta's change mask, after the existing ones; keep `hashState` covering it) and teach `decodeSnapshot` and `migrateSnapshot` to read the new codec version, while every encoder still writes the current one.
2. **Release 2, write it:** bump `SNAPSHOT_CODEC_VERSION` so the encoders write the new layout, and bump `SIM_VERSION` with it: a change to what the game's delta codec writes changes what every client must read, so a client on the old version refuses the room's snapshots instead of misreading them ([live-compatibility.md](../../../docs/standards/live-compatibility.md) rule 3). Release 1 needs no bump, because it only reads more. The decoder keeps reading the old version (the field takes the value it had before the mechanic existed) for as long as a room or a peer on it may exist.
3. In each release, record the fixtures (`node games/hurtom/core/fixtures/codec/record.ts`, then `pnpm format`) and run `src/codec/fixtures.test.ts`, which decodes every committed version. A snapshot version's files never change once it has shipped. **Snapshot codec version 1 ships with the game's registration ([#74](https://github.com/AndriiZakopets/pet-game/issues/74)), so its layout is frozen from then on:** its fixtures are listed in `fixtures/codec/released.json` with their SHA-256, as the release suite freezes its own (`tests/release`): the test fails on a changed or missing file, and CI's `checks` job (`tests/release/src/fixtures/frozen.ts`, `FIXTURE_SETS`) fails a file edited together with its hash, against the PR's base. A new version adds its folder and its files' hashes there.
4. Run the egress test, update `egress-baseline.json` and state the change in the PR.

The input codec follows the same two steps with `INPUT_CODEC_VERSION` and its own fixture folder, should it ever go on the wire (today it does not, above).

A change to the rules also bumps `SIM_VERSION` (below), even when the codec's version stays.

## Replays

A replay is `{ simVersion, levelId, seats, inputs }`, where `inputs[t - 1][seat]` holds the input bits (`left` 1, `right` 2, `jump` 4, `interact` 8) that seat holds during tick `t`. On disk it is `ReplayData`: JSON with only the ticks where a seat's input changes, as `[tick, seat, input]`, and a `format` number for the file layout. `decodeReplay` accepts only the one canonical form and throws `ReplayError` on anything else. A replay plays on the built-in level its `levelId` names; `runReplay` throws `ReplayError` for a level this build does not know.

A **golden replay** is a replay file plus `name` and `expected`: the state hash after the last tick and after every 256th tick (`checkpoints`, which show roughly where two runs start to differ). Every file in `replays/` is played on Node (`src/golden.test.ts`) and in the three browsers (`e2e/replays.spec.ts`); a hash that differs fails the test and names the replay.

### Add a replay from a local game as a golden

1. Play the situation you want to keep in a local game (`pnpm dev`, then open Hurtom on the home page and create a room). Dumping a local room's inputs as a `ReplayData` file is [#306](https://github.com/AndriiZakopets/pet-game/issues/306); until then, write the file by hand or with a script (`record.ts scripted` shows how).
2. Turn it into a golden: `node games/hurtom/core/replays/record.ts add <replay.json> "<name>"`. It plays the replay on Node and writes `replays/<name as a slug>.json` with the hashes.
3. `pnpm format`, then run `pnpm --filter @pet-game/hurtom-core test` and `pnpm --filter @pet-game/hurtom-core e2e` and commit the file.

### When the simulation changes

A change to what any replay plays to is a new `SIM_VERSION` (in `src/sim.ts`): replays recorded for another version refuse to play. Bump it, run `node games/hurtom/core/replays/record.ts rerecord` to re-record every golden with the same inputs, and say in the PR why the hashes changed. A golden whose hashes change without a version bump is a determinism bug.
