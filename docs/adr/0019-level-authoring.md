# ADR-0019: Level authoring: Tiled with a pure converter and committed output

- **Status:** Accepted (2026-12-13)
- **Date:** 2026-12-13
- **Research:** [docs/research/018-level-authoring.md](../research/018-level-authoring.md); prototype `prototypes/level-authoring/` (deleted by [#292](https://github.com/AndriiZakopets/pet-game/issues/292), which built the real converter in `games/hurtom/levels/`)
- **Changes:** none. A one-line clarification of [ADR-0023](0023-license-policy.md) (an editor on a contributor's machine is not a dependency) is recorded in its revision log.

## Context

The first game's levels need to be quick to make and change, reviewable in a pull request, and validated before they reach players ([#63](https://github.com/AndriiZakopets/pet-game/issues/63)). The runtime format already exists: `LevelData` version 1, ASCII tile rows plus integer-pixel rectangles with links by id, checked by `compileLevel` (`games/hurtom/core/src/level.ts`, [#65](https://github.com/AndriiZakopets/pet-game/issues/65)). The MVP is one demo level ([#263](https://github.com/AndriiZakopets/pet-game/issues/263)); launch levels ([#80](https://github.com/AndriiZakopets/pet-game/issues/80)), crates ([#68](https://github.com/AndriiZakopets/pet-game/issues/68)) and moving platforms ([#72](https://github.com/AndriiZakopets/pet-game/issues/72)) come later. Budget ≤ $10/month, the simulation stays deterministic and pure, agents cannot drive an editor window, and user-generated content is a non-goal.

## Options considered

1. **Hand-written data, validated by `compileLevel`** — the runtime format is the authored format. $0, nothing to build, best for diffs and agents; pixel rectangles by hand, no picture of objects, and a friend who does not code cannot make a level. This was the agent's recommendation for the demo, with Tiled later; the owner chose Tiled from the start.
2. **Tiled plus a pure converter** — `.tmj` (JSON) drawn in the free Tiled editor (maintained: release 1.12.2 of 2026-05, commits in 2026-12; editor GPL), converted to `LevelData`. $0; about 1–2 days of work (estimate); a non-coding friend can draw a level. **Chosen.**
3. **LDtk plus a converter** — MIT editor with native entity references and point arrays, but its last release is 1.5.3 of 2024-01. $0; the same work as 2. Kept as the fallback if Tiled stops being maintained.
4. **Our own in-browser editor** — exact, can play in place; 1–3 weeks (estimate) and lasting upkeep, and VISION's non-goal makes it developer-only. $0 in money.

## Decision

Levels are drawn in Tiled and converted to the runtime format by a pure converter; the converted data is committed. Built by [#292](https://github.com/AndriiZakopets/pet-game/issues/292), which comes before the demo level ([#263](https://github.com/AndriiZakopets/pet-game/issues/263)) and blocks it.

1. **Authored format:** a Tiled map saved as `.tmj` with `csv` tile data: one tile layer (the two tile kinds) and one object layer whose objects have a `class` per kind of `LevelData` object. Links are `object` properties that point at another object (a button's `opens`); moving-platform paths are `polyline` objects that the platform points at. The map's tile size is 16 px and its size is the level's size. Level sources live under one folder of the game.
2. **Converter:** a pure function from the parsed JSON to the `LevelData` shape (about 80 lines in the prototype, no library). It reports every unknown class, unknown property and dangling link, naming the object. Its output goes through `compileLevel` like any level; `compileLevel` stays the single validator of the runtime format.
3. **Committed output:** the converted `LevelData` is committed, and a CI check fails when it differs from what the converter makes of the source, so the runtime never reads an editor file and the build and the tests need no editor.
4. **One source per level:** a product level is drawn in Tiled and never edited by hand in its converted form. Test fixtures in `games/hurtom/core/src/levels/` (`test-room`, `test-steps`) stay hand-written `LevelData`, since tests should not need the editor.
5. **Settled by #292** (2026-12-26; the contributor guide is `games/hurtom/levels/README.md`): the sources are `games/hurtom/levels/maps/<id>.tmj` and the data is `games/hurtom/core/src/levels/data/<id>.ts` (a module that types the level as `LevelData`, so registering it is one import), and the file name is the level id. One plate or button opens up to four gates: its Tiled class has four `object` slots, `opens`, `opens2`, `opens3` and `opens4` (the editor lists them, an empty one is no link, the converter reads them in that order), because a property name is unique on an object and an `object` property holds one id. The placeholder tileset is one solid tile (`maps/tiles.tsj`, gid 1; gid 0 is empty), the class definitions live in the Tiled project (`hurtom-levels.tiled-project`), and `.tmj`, `.tsj` and the project file are text with LF line endings that the formatter ignores. Any file in `maps/` that is not a `.tmj` map or the tileset is refused, so a map saved as TMX is not silently left out. **Not yet settled:** no map has been saved by the Tiled editor itself (an agent cannot run it), so Tiled's real file layout and id stability are unchecked; [#300](https://github.com/AndriiZakopets/pet-game/issues/300) lists the check for the owner.
6. **No in-game or in-browser editor** for launch. Reopen only if user-generated levels become a goal.
7. **The editor is not a dependency.** Tiled's editor is GPL; installed on a contributor's machine and never in the repository, the lockfile or the client bundle, it is allowed under [ADR-0023](0023-license-policy.md). The data it writes is ours.

Decided by agent (2026-12-13), owner to confirm: one source per level with test fixtures staying hand-written (item 4); committing the converted output with a CI freshness check (item 3).

## Consequences

- #292 is on the MVP path: it blocks #263, and the first demo level is drawn in Tiled. The estimate is 1–2 days of agent work (unverified) before the demo level can start.
- A friend who does not code can make a level. Contributors install Tiled; agents read and review the converted `LevelData` (ASCII rows and rectangles) but cannot draw, so an agent-made level change goes through the `.tmj` text or waits for the owner's drawing.
- Every new object kind (crate, platform with `path`, key) costs one change to `LevelData`, `compileLevel` and its tests, plus a Tiled class definition and a converter case.
- Follow-ups:
  - [#292](https://github.com/AndriiZakopets/pet-game/issues/292): the Tiled project, the converter with tests, the freshness check, the formatter and file-policy check for `.tmj`, deletion of `prototypes/level-authoring/`, contributor README. Done 2026-12-26 (see Decision item 5).
- Revisit if Tiled stops being maintained (fall back to LDtk, MIT, or write the converter against another editor), or if levels become user-generated.

## Owner's verdict

Accepted (2026-12-13), answered on [PR #293](https://github.com/AndriiZakopets/pet-game/pull/293) and recorded on [#63](https://github.com/AndriiZakopets/pet-game/issues/63) and [#292](https://github.com/AndriiZakopets/pet-game/issues/292):

1. **Option 2, Tiled from the start**, not the agent's recommended hand-written demo with Tiled later: the converter (#292) comes before the demo level (#263).
2. **The GPL reading is confirmed:** the Tiled editor on a contributor's machine is acceptable under ADR-0023.
3. **The 15-minute try of Tiled against LDtk is moot**, because Tiled is chosen.

## Revision log

- 2026-12-13, accepted with the owner's change: the agent proposed hand-written data now and Tiled later (triggers: moving platforms or crates, the launch levels, or hand-writing too slow); the owner chose Tiled now. Decision, Consequences and Options rewritten to the owner's choice; the research report keeps the original analysis and recommendation.
- 2026-12-26, built by [#292](https://github.com/AndriiZakopets/pet-game/issues/292): Decision item 5 now records what it settled (four link slots per plate or button, the folders, the tileset); the decision itself is unchanged. The prototype folder is deleted.
