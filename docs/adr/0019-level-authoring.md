# ADR-0019: Level authoring: hand-written data now, Tiled with a pure converter later

- **Status:** Proposed
- **Date:** 2026-12-13
- **Research:** [docs/research/018-level-authoring.md](../research/018-level-authoring.md); prototype in `prototypes/level-authoring/` (deleted by [#292](https://github.com/AndriiZakopets/pet-game/issues/292))

## Context

The first game's levels need to be quick to make and change, reviewable in a pull request, and validated before they reach players ([#63](https://github.com/AndriiZakopets/pet-game/issues/63)). The runtime format already exists: `LevelData` version 1, ASCII tile rows plus integer-pixel rectangles with links by id, checked by `compileLevel` (`games/hurtom/core/src/level.ts`, [#65](https://github.com/AndriiZakopets/pet-game/issues/65)). The MVP is one demo level ([#263](https://github.com/AndriiZakopets/pet-game/issues/263)); launch levels ([#80](https://github.com/AndriiZakopets/pet-game/issues/80)), crates ([#68](https://github.com/AndriiZakopets/pet-game/issues/68)) and moving platforms ([#72](https://github.com/AndriiZakopets/pet-game/issues/72)) come later. Budget ≤ $10/month, the simulation stays deterministic and pure, agents cannot drive an editor window, and user-generated content is a non-goal.

## Options considered

1. **Hand-written data, validated by `compileLevel`** — the runtime format is the authored format. $0, nothing to build, best for diffs and agents; pixel rectangles by hand and no picture of objects.
2. **Tiled plus a pure converter** — `.tmj` (JSON) drawn in the free Tiled editor (maintained: release 1.12.2 of 2026-05, commits in 2026-12; editor GPL), converted to `LevelData`. $0; about 1–2 days of work (estimate) before it pays off; a non-coding friend can draw a level.
3. **LDtk plus a converter** — MIT editor with native entity references and point arrays, but its last release is 1.5.3 of 2024-01. $0; the same work as 2.
4. **Our own in-browser editor** — exact, can play in place; 1–3 weeks (estimate) and lasting upkeep, and VISION's non-goal makes it developer-only. $0 in money.

## Decision

Two steps; the demo does not wait for a tool.

1. **Now, and for the MVP demo (#263) until a trigger below fires: hand-written data.** A level is a `LevelData` value, one module per level in `games/hurtom/core/src/levels/`, registered in `levels/index.ts`, which compiles it at import. `compileLevel` is the validator; its tests and the solution replays are the review evidence. A level module may use small pure helpers (a rectangle in tile units, for example) and keeps the format unchanged. No converter, editor or dependency is added. New object kinds (a crate, a platform with a `path`, a key) extend `LevelData` and `compileLevel` in the task that adds the mechanic, as the button and the gate did.
2. **Later, when the first trigger fires: Tiled, with a pure converter and committed output**, built by [#292](https://github.com/AndriiZakopets/pet-game/issues/292). Triggers: the first level using moving platforms or crates is drawn; the launch levels start; or the owner finds hand-writing too slow. The authored format is a Tiled map saved as `.tmj` with `csv` tile data: one tile layer (the two tile kinds) and one object layer whose objects have a `class` per kind of `LevelData` object, links as `object` properties that point at another object (a button's `opens`), and moving-platform paths as `polyline` objects that the platform points at. The converter is a pure function from the parsed JSON to the `LevelData` shape (about 80 lines in the prototype, no library) that reports every unknown class, unknown property and dangling link naming the object; its output goes through `compileLevel` like any level. The converted `LevelData` is committed, and a CI check fails when it differs from what the converter makes of the source, so the runtime never reads an editor file and the build needs no editor. One source per level: a level is either hand-written or drawn, never both. The follow-up also settles what the prototype could not: Tiled's own file layout and id stability, how a button with two targets is written, and the choice between Tiled and LDtk after the owner's 15-minute try.
3. **No in-game or in-browser editor** for launch. Reopen only if user-generated levels become a goal.

Decided by agent (2026-12-13), owner to confirm: the "now" step (it is what #263 already assumes); the triggers; one source per level. Owner decisions: the two-step order and the editor's licence reading (the PR's Owner questions).

## Consequences

- #263 starts at once with no new tooling; the first level is written the way `test-steps.ts` is.
- Until step 2, a friend who does not code cannot make a level, and objects are placed in pixels by hand; the game's own renderer ([#75](https://github.com/AndriiZakopets/pet-game/issues/75)) and `pnpm dev` are the preview.
- Step 2 adds an editor on the author's machine, never in the repository's lockfile or the client bundle; the converted data stays under the repository's own licence. ADR-0023 covers "dependencies … bundled or run, development tools included": this ADR reads an editor installed by a contributor as outside that rule (Tiled is GPL). If the owner reads it the other way, Tiled is out and step 2 uses LDtk (MIT). If the owner confirms the reading, ADR-0023 gets a one-line clarification in its revision log at the accept step (`accept-adr`).
- Each new object kind costs one change to `LevelData`, `compileLevel` and its tests; under step 2 also a Tiled class definition and a converter case.
- Follow-ups:
  - [#292](https://github.com/AndriiZakopets/pet-game/issues/292): the Tiled project, the converter with tests, the freshness check, the formatter and file-policy check for `.tmj`, deletion of `prototypes/level-authoring/`, contributor README.
- Revisit when a trigger fires, when Tiled stops being maintained, or if levels become user-generated.

## Owner's verdict

Pending.
