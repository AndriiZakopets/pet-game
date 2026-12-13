# 018: How levels are authored

- Issue: #63
- Date: 2026-12-13
- Outcome: [ADR-0019](../adr/0019-level-authoring.md), Accepted 2026-12-13. **Owner decision: option B, Tiled from the start**, not the recommendation below (hand-written for the demo, Tiled later); the analysis stays as written. The issue's deliverable list calls this file `065-level-authoring.md` (its old task number); the next free number is 018, per [`README.md`](README.md).
- Prototype: [`prototypes/level-authoring/`](../../prototypes/level-authoring/README.md) (throwaway; [#292](https://github.com/AndriiZakopets/pet-game/issues/292) builds the real converter from it and deletes it)

## Question

Are the first game's levels hand-written data, made in an existing free map editor and converted, or made in our own in-browser editor? And, if an editor is involved, which authored file format does the converter turn into the runtime level format?

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| The MVP is one demo level with a button and a gate | [ROADMAP](../ROADMAP.md) → MVP demo, [#263](https://github.com/AndriiZakopets/pet-game/issues/263) | Whatever we choose must not delay the demo; #263 already says "for the demo, hand-written data". |
| The runtime format exists | `games/hurtom/core/src/level.ts` ([#65](https://github.com/AndriiZakopets/pet-game/issues/65)) | `LevelData` v1: ASCII tile rows, integer-pixel rectangles, `button` and `gate` objects with links by id; `compileLevel` reports every problem and unknown fields. 16 px tiles, 24 × 24 px bodies, a 32 × 18 tile view. Crates ([#68](https://github.com/AndriiZakopets/pet-game/issues/68)) and moving platforms ([#72](https://github.com/AndriiZakopets/pet-game/issues/72)) are not in it yet. |
| Deterministic simulation, functional core | [ADR-0014](../adr/0014-functional-core-imperative-shell.md), [`engineering.md`](../standards/engineering.md) | The simulation reads only compiled `Level` data. Any editor or converter stays outside the simulation, and its output must be reproducible. |
| Budget ≤ $10/month besides the AI subscription | [VISION](../VISION.md) | Nothing paid. |
| Permissive dependencies only | [ADR-0023](../adr/0023-license-policy.md) | Applies to dependencies "bundled or run", development tools included; see Open questions for how an editor on a contributor's machine fits. |
| No user-generated content | [VISION](../VISION.md) → Non-goals | An editor is for us and our friends, never shipped to players. |
| Solo developer, AI agents do most of the work | [AGENTS.md](../../AGENTS.md) | Agents read and write text well and cannot drive a GUI. Level changes must be reviewable in a pull request. |
| Launch levels, moving platforms and a key come later | [#80](https://github.com/AndriiZakopets/pet-game/issues/80), [#72](https://github.com/AndriiZakopets/pet-game/issues/72), [#71](https://github.com/AndriiZakopets/pet-game/issues/71) | The choice must not block them; the decision can be taken in two steps. |

## The example level

One small level with every object of the issue's example: 8 spawn points, a crate, two buttons (`b1` opens the gate `g1`, `b2` lifts the platform `lift`), a gate, a moving platform with a two-point path, and an exit. One view wide (32 × 18 tiles).

- Hand-written form: [`levels/small.hand.json`](../../prototypes/level-authoring/levels/small.hand.json), 37 lines, the runtime format plus a `crate` and a `platform` that the runtime does not know yet.
- Tiled form: [`levels/small.tmj`](../../prototypes/level-authoring/levels/small.tmj), 277 lines; the converter [`src/tmj.ts`](../../prototypes/level-authoring/src/tmj.ts) is 81 lines of plain TypeScript with no dependency.
- What the script [`src/run.ts`](../../prototypes/level-authoring/src/run.ts) shows (run on 2026-12-13 with the repository's Node 26):
  1. `compileLevel` on the whole hand-written file fails with `unknown object kind "crate"` and `"platform"`: the validator already tells an author what the runtime cannot hold. With those two objects split off, it compiles.
  2. The Tiled file converts with no problem, and the converted data is deep-equal to the hand-written file (`deepStrictEqual`), so both routes reach the same `compileLevel` input.
  3. A map with no button reaches `compileLevel` as `a gate links a non-empty list of button ids`; a button whose link points at nothing stops in the converter as `b1: opens is not a link to a gate or platform`.

**What was not measured.** The issue asks for the time each option took. An agent cannot draw in Tiled's or LDtk's window, and its own typing time is not a human's. The Tiled file above was written by a script that follows the documented map format and the layout of Tiled's JSON writer (4-space indent, `data` wrapped once per map row; [`json.cpp`](https://github.com/mapeditor/tiled/blob/master/src/plugins/json/qjsonparser/json.cpp), accessed 2026-12-13); it is not a file Tiled saved, and it references a tileset file that the prototype does not include, so it does not open in Tiled as it is. No LDtk file was made at all: its file is mostly editor-managed definitions that a hand-made sample would not prove anything about. Any claim below about GUI speed is therefore an estimate (**unverified**). Open question 3 offers a 15-minute time-box for the owner.

## Options

### Option A: hand-written data, validated by `compileLevel`

What it is: the level is the runtime `LevelData`, a TypeScript module (or JSON file) under `games/hurtom/core/src/levels/`, as `test-room.ts` and `test-steps.ts` already are. No format, converter or tool is added. Tiles are ASCII rows, so the picture of the level is the diff. Objects are pixel rectangles. A level can use small pure helpers (for example a rectangle in tile units) without becoming a new format.

- **Fit:** exists and is tested today; `levels/index.ts` compiles every level at import and a bad level fails every test. Links are ids (`gate.buttons`), checked by `compileLevel` (a link to a non-button, a duplicate id, an object on a solid tile, no respawn point in view at some camera position). New object kinds (crates, platforms with `path`, a key) are added by extending `LevelData` and `compileLevel` once, which every option needs anyway.
- **Weak points:** the author converts tiles to pixels by hand (the gate above is `x: 320, y: 0, w: 16, h: 272`); no picture of objects; a long level is a wall of text. A moving-platform path is a list of pixel points, readable but easy to get wrong without a preview. The game's own renderer ([#75](https://github.com/AndriiZakopets/pet-game/issues/75)) and `pnpm dev` are the preview.
- **Cost:** $0. **Time to the MVP:** none added; #263 starts at once.
- **Agent friendliness:** the best of the four: plain text, exact validator output naming the field.
- **Contributor workflow:** edit a text file, run the tests, look at it in `pnpm dev`. A friend who does not code cannot make a level.

### Option B: Tiled, plus a converter

What it is: [Tiled](https://www.mapeditor.org/) is a free desktop map editor. A level is a `.tmj` map (JSON) with a tile layer and an object layer; a pure converter turns it into `LevelData`, which then goes through `compileLevel`.

Facts (all accessed 2026-12-13):

- Latest stable 1.12.2, released 2026-05-27; the newest commits on the default branch are 2026-11 and 2026-12, so it is maintained ([releases API](https://api.github.com/repos/mapeditor/tiled/releases/latest), [commits API](https://api.github.com/repos/mapeditor/tiled/commits?per_page=3)).
- Free and open source, with a request for donations. Windows, macOS, Linux; no browser version found (**unverified**: the pages do not mention one) ([mapeditor.org](https://www.mapeditor.org/), [README](https://github.com/mapeditor/tiled)).
- Licenses are per component: the editor (`src/tiled`) and its plugins are **GPL**; `libtiled` and the Java library are BSD 2-clause ([COPYING](https://raw.githubusercontent.com/mapeditor/tiled/master/COPYING)). The map-format page states no license of its own (**unverified**).
- Format: layers `tilelayer`, `objectgroup`, `imagelayer`, `group`; tile data as `csv` (a plain JSON array of tile ids) or `base64` with optional compression; objects carry `id`, `x`, `y`, `width`, `height`, `point`, `polygon`, `polyline` (points relative to the object) and `properties`; property types include `int`, `string`, `bool`, `file`, `class` and `object` (a reference to another object by id, since 1.4) ([JSON map format](https://doc.mapeditor.org/en/stable/reference/json-map-format/), [custom properties](https://doc.mapeditor.org/en/stable/manual/custom-properties/)). The fields `x`, `y`, `width`, `height` were not quoted from the page (**unverified**); the prototype relies on them.
- Diffability: the writer is pretty-printed unless "minimized" is set, with 4-space indent and arrays wrapped at the map width, so a csv tile layer is one row of ids per line ([`jsonplugin.cpp`](https://raw.githubusercontent.com/mapeditor/tiled/master/src/plugins/json/jsonplugin.cpp), [`json.cpp`](https://github.com/mapeditor/tiled/blob/master/src/plugins/json/qjsonparser/json.cpp)). That diffs by row, but as numbers, not as the ASCII picture. Whether ids and key order stay stable across saves and Tiled versions is **unverified**.
- A command line export exists (`--export-map`, headless scripts with `--evaluate`; on Linux it still needs an X server) ([export](https://doc.mapeditor.org/en/stable/manual/export/), [scripting](https://doc.mapeditor.org/en/stable/manual/scripting/)). Tiled does not need to run in CI if the converted file is committed.
- Importer packages: `@kayahr/tiled` is MIT but 0.0.1, last published 2024-01-28 ([npm](https://registry.npmjs.org/@kayahr/tiled)), so it is not worth a dependency; the prototype reads the plain JSON in 81 lines.

Fit and weak points, from the prototype:

- Links: an `object` property holds **one** object id, so "button opens X" is natural, but a button that opens two things needs two buttons or a different encoding (a list property may exist in 1.12; **unverified**). Several buttons for one gate work (each points at it), as the design needs. A moving platform's path is a `polyline` object that the platform points at.
- Tiles need a tileset, and a tileset needs an image: a small placeholder PNG (binary, under the file policy's limits) for the two tile kinds.
- Every new object kind needs a Tiled "class" definition (in the project file) so a mistyped class is caught; the converter must also reject unknown classes and properties, as `compileLevel` does for unknown fields.
- Two sources of truth if a level may be edited by hand or in Tiled; the rule must be one source per level, with the converted `LevelData` committed and a CI check that it is current.
- **Cost:** $0. **Time to the MVP:** a Tiled project, tileset, class definitions, the converter with tests, a freshness check and a README: **estimate** 1–2 days of agent work (unverified), all on the path before #263 if chosen now.
- **Agent friendliness:** reads and validates well, but an agent cannot draw in the editor, and a hand-edited tile layer is 576 numbers. For agents the committed `LevelData` stays the readable form.
- **Contributor workflow:** install Tiled, open the project, draw, save, run the converter. A non-coding friend can make a level.
- **Licence note:** Tiled is a program on the author's machine, never in the repository, the lockfile or the bundle. Whether [ADR-0023](../adr/0023-license-policy.md) ("dependencies … run, development tools included") means such a program is the owner's call; my reading is that it does not, because the rule protects what we distribute, and the converted data is ours. This is not legal advice.

### Option C: LDtk, plus a converter

What it is: [LDtk](https://ldtk.io/) is a free desktop level editor, built around grids, entities and fields.

Facts (accessed 2026-12-13):

- Editor under MIT ([license API](https://api.github.com/repos/deepnight/ldtk/license)); free "without any limitation", pay-what-you-want ([ldtk.io](https://ldtk.io/)). Desktop (Windows, Linux, macOS, an Electron app); no browser version found (**unverified**).
- **The latest release is 1.5.3 of 2024-01-15**, with the previous ones in 2023–2024; nothing since, almost three years ([releases API](https://api.github.com/repos/deepnight/ldtk/releases?per_page=5)). Commits continue in 2026 (the newest 2026-10-06; the fetch did not name the repository, so **unverified**). A slow release cadence is a risk for a tool we would build on, but the format is documented and frozen at version 1.5.3 in the published JSON schema.
- Format: one `.ldtk` JSON (`__header`, `jsonVersion`, `worldLayout`, `defs`, `levels`) or, with "Save levels separately", a project file and one `.ldtkl` per level ([JSON overview](https://ldtk.io/docs/game-dev/json-overview/), [JSON_DOC.md](https://raw.githubusercontent.com/deepnight/ldtk/master/docs/JSON_DOC.md)). Tile-like data is an `intGridCsv`, a flat list of ints, left to right then top to bottom, which needs no tileset image; field types include `Point` (`{cx, cy}` in grid units) and `EntityRef` (`{entityIid, layerIid, levelIid, worldIid}`) ([JSON schema](https://raw.githubusercontent.com/deepnight/ldtk/master/docs/JSON_SCHEMA.json)), and an array of either is a natural encoding of a button's several targets and a platform's path. The documents do not say whether the file is pretty-printed or how it diffs (**unverified**).
- Importer: the `ldtk` npm package is 0.8.7 of 2021-01 ([npm](https://registry.npmjs.org/ldtk)), so we would write types from the published schema, or read the plain JSON as in B.
- **Cost:** $0. **Time to the MVP:** as B (**estimate** 1–2 days). **Agent friendliness:** as B. **Contributor workflow:** as B.
- Compared with Tiled: the links and paths are a better native fit (arrays of entity references and points, no tileset image); the editor has not had a release for almost three years, and its file holds large editor-managed `defs` that change when the editor's version changes (**unverified** for diffs).

### Option D: our own in-browser editor

What it is: a level editor page in the web app (paint tiles, place objects, link them, save `LevelData`), built on the same `compileLevel`.

- **Fit:** exact: the editor writes the runtime format and shows `compileLevel`'s problems live; it can play the level in place with the real simulation, which no other option does. It is a platform-UI feature, so the repository's i18n and accessibility rules need an answer (an editor shipped in the web app is platform UI; a separate tool is not), and the VISION's non-goal "user-generated content" means it would be hidden or developer-only.
- **Cost:** $0 in money. **Time:** **estimate** 1–3 weeks of agent work for a usable editor with undo, selection, link tools and a tested format round trip (unverified), plus lasting upkeep every time the format changes. **Time to the MVP:** far past it.
- **Agent friendliness:** the same as the format it writes; an agent cannot use the UI either.
- Not recommended before the other options hurt.

## Comparison

| | A: hand-written | B: Tiled + converter | C: LDtk + converter | D: own editor |
|---|---|---|---|---|
| Money | $0 | $0 | $0 | $0 |
| Added work before #263 | none | 1–2 days (estimate) | 1–2 days (estimate) | 1–3 weeks (estimate) |
| Authoring speed for one small level | tile art in text; pixel rectangles by hand | draw it; the quickest of the text-free ways (estimate) | draw it; as B (estimate) | draw and play it in place |
| Diff in a pull request | ASCII picture plus object lines: the best | rows of ids plus object JSON; good | big file with editor-managed definitions (unverified) | the format it writes (as A) |
| Validation | `compileLevel` directly | converter checks, then `compileLevel` | the same | the same, live |
| Links and paths | ids and point lists, checked | `object` property (single target) and polyline | `EntityRef` and `Point` arrays (best native) | built in |
| Determinism | trivially | converter is pure; commit its output and check it is current | the same | trivially |
| Agent can author | yes | the converted data yes; the editor no | the same as B | no |
| A non-coding friend can author | no | yes | yes | yes, if it ships |
| Maintenance risk | none | editor maintained (2026-05 release, 2026-12 commits) | editor's last release 2024-01 | ours, forever |
| Licence | none | editor GPL (a tool, not a dependency; owner to confirm) | editor MIT | ours |

## Recommendation

> **Owner decision (2026-12-13):** option B, Tiled now. The converter (#292) comes before the demo level (#263), the GPL editor on a contributor's machine is allowed under ADR-0023, and the 15-minute try is moot. The recommendation below is the agent's original one and is kept as the record; ADR-0019 states what was decided.

Two steps, so the demo does not wait for a tool.

1. **Now, through the MVP demo ([#263](https://github.com/AndriiZakopets/pet-game/issues/263)) and until a trigger fires: Option A.** The authored format is the runtime `LevelData` itself, hand-written, validated by `compileLevel`. Nothing to build; nothing between the author and the validator. This is also what #263 already assumes.
2. **Later, when a trigger fires: Option B, Tiled with a pure converter and committed output.** Triggers (the first one): the first level that uses moving platforms or crates reaches the drawing board ([#72](https://github.com/AndriiZakopets/pet-game/issues/72), [#68](https://github.com/AndriiZakopets/pet-game/issues/68)), the launch levels start ([#80](https://github.com/AndriiZakopets/pet-game/issues/80)), or the owner finds hand-writing too slow. Tiled over LDtk because it has been released this year while LDtk's last release is almost three years old; LDtk's better native links and paths do not outweigh that, and the link encoding is the part the converter solves. The decision between B and C can be reopened in the follow-up if the owner's own 15-minute try (open question 3) says otherwise.
3. **Do not build an editor (Option D)** for launch. Reopen only if levels become user-generated, which VISION lists as a non-goal.

This keeps the owner's earlier lean ("author in Tiled, convert with a pure, tested converter; no in-game editor", issue notes of 2026-12-06) as the destination and changes only when the work happens.

The follow-up is [#292](https://github.com/AndriiZakopets/pet-game/issues/292) (see the ADR).

## Open questions for the owner

Answered 2026-12-13 on PR #293: (1) option B, Tiled now; (2) yes, an editor on a contributor's machine is allowed under ADR-0023; (3) moot, Tiled is chosen.

1. **Now or later for Tiled?** A now (recommended), B now, A only with no editor planned, or D. See the PR's Owner questions.
2. **Is an editor on a contributor's machine a "dependency … run" under ADR-0023?** My reading: no, the rule covers what the repository, the lockfile and the bundle contain. If you read it the other way, Tiled (GPL) is out and LDtk (MIT) is the editor of the later step.
3. **Try it yourself?** Draw the small level in Tiled (and in LDtk if you wish) for 15 minutes and note the time and what annoyed you. An agent cannot do this, and it is the one criterion of the issue this report could not measure. It decides B against C in the follow-up.

## Sources

All accessed 2026-12-13.

- Tiled: [home](https://www.mapeditor.org/), [repository](https://github.com/mapeditor/tiled), [COPYING](https://raw.githubusercontent.com/mapeditor/tiled/master/COPYING), [latest release](https://api.github.com/repos/mapeditor/tiled/releases/latest), [commits](https://api.github.com/repos/mapeditor/tiled/commits?per_page=3), [JSON map format](https://doc.mapeditor.org/en/stable/reference/json-map-format/), [custom properties](https://doc.mapeditor.org/en/stable/manual/custom-properties/), [export](https://doc.mapeditor.org/en/stable/manual/export/), [scripting](https://doc.mapeditor.org/en/stable/manual/scripting/), [projects](https://doc.mapeditor.org/en/stable/manual/projects/), the JSON writer ([`jsonplugin.cpp`](https://raw.githubusercontent.com/mapeditor/tiled/master/src/plugins/json/jsonplugin.cpp), [`json.cpp`](https://raw.githubusercontent.com/mapeditor/tiled/master/src/plugins/json/qjsonparser/json.cpp)), npm [`@kayahr/tiled`](https://registry.npmjs.org/@kayahr/tiled).
- LDtk: [home](https://ldtk.io/), [repository](https://github.com/deepnight/ldtk), [releases](https://api.github.com/repos/deepnight/ldtk/releases?per_page=5), [license](https://api.github.com/repos/deepnight/ldtk/license), [JSON overview](https://ldtk.io/docs/game-dev/json-overview/), [JSON_DOC.md](https://raw.githubusercontent.com/deepnight/ldtk/master/docs/JSON_DOC.md), [JSON_SCHEMA.json](https://raw.githubusercontent.com/deepnight/ldtk/master/docs/JSON_SCHEMA.json), [Super Simple Export](https://ldtk.io/docs/game-dev/super-simple-export/), npm [`ldtk`](https://registry.npmjs.org/ldtk).
- Ogmo Editor 3 CE: MIT, latest release 3.4.0 of 2020-12-31, last push 2024-06-19 ([repository API](https://api.github.com/repos/Ogmo-Editor-3/OgmoEditor3-CE), [latest release](https://api.github.com/repos/Ogmo-Editor-3/OgmoEditor3-CE/releases/latest), accessed 2026-12-13). Not considered further: no release in almost six years, less maintained than either.
- This repository: `games/hurtom/core/src/level.ts`, `games/hurtom/core/src/levels/`, [`design.md`](../games/hurtom/design.md), [ADR-0014](../adr/0014-functional-core-imperative-shell.md), [ADR-0023](../adr/0023-license-policy.md).
