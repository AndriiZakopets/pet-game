# Hurtom levels: Tiled maps and the converter

Levels are drawn in [Tiled](https://www.mapeditor.org/) and converted to the runtime level format (`LevelData`, `games/hurtom/core/src/level.ts`) by a pure, tested converter; the converted data is committed. The decision is [ADR-0019](../../../docs/adr/0019-level-authoring.md), the task [#292](https://github.com/AndriiZakopets/pet-game/issues/292).

> **Not yet checked against the editor.** The maps `maps/steps.tmj` and `maps/demo.tmj` ([#263](https://github.com/AndriiZakopets/pet-game/issues/263)), the tileset and the project file were written from Tiled's documented JSON format, in the layout of Tiled's writer, by a script. Tiled itself was not run (an agent cannot drive it), so no map saved by the editor has been through the converter yet. The converter reads the documented fields (`type` or `class` for an object's class, `object` properties, CSV tile data); if a map saved by Tiled is refused, the message names what it did not expect, and that is the thing to fix here. The menu names and shortcuts in this guide are from Tiled's manual, not from a session in the editor, so a wrong one is likely to be among the first things that check finds. The check that is left for a person is on [#300](https://github.com/AndriiZakopets/pet-game/issues/300).

| Path | What it is |
|---|---|
| `hurtom-levels.tiled-project` | The Tiled project: the `maps` folder and the class of every object kind |
| `maps/<id>.tmj` | One level, saved as a JSON map file (`*.tmj`). The file name is the level id: lowercase letters, digits and hyphens. Any other file in `maps/` except the tileset is refused |
| `maps/tiles.tsj`, `maps/tiles.png` | The placeholder tileset: one solid tile (gid 1; gid 0 is empty) |
| `src/convert.ts` | The pure converter, `convertTiledMap(map, id)` |
| `src/build.ts` | One map to one level file: convert, `compileLevel`, format |
| `src/generate.ts`, `src/generate-cli.ts` | Writes and checks `games/hurtom/core/src/levels/data/<id>.ts`, a typed module per level |
| `src/fixture.ts` | Test support: the Tiled map a level would be drawn as |

The package is an authoring tool. Nothing depends on it (`pnpm boundaries:check` enforces it), so neither the client nor the server bundle holds it, and neither Tiled (GPL) nor any file of Tiled's is in the repository: only our own maps, tileset and project ([ADR-0023](../../../docs/adr/0023-license-policy.md)).

## Draw a level

The quickest start is a copy of a level that exists: in Tiled, open `maps/steps.tmj`, **File → Save As…** under the new level's name (`maps/<id>.tmj`, type "JSON map files (*.tmj)"), then change it. To start from nothing:

1. Install Tiled (1.10 or later; free, [mapeditor.org](https://www.mapeditor.org/)) on your machine. It is never added to the repository.
2. **Project → Open Project…** and pick `games/hurtom/levels/hurtom-levels.tiled-project`. The classes below are defined in it.
3. **File → New → New Map…**: **Orientation** Orthogonal, **Tile layer format** CSV, **Tile render order** Right Down, **Map size** Fixed, **Width** 32 to 1,024 tiles and **Height** 18 tiles (the view is 32 × 18), **Tile size** 16 × 16 px. Save it in `maps/` as a **JSON map file (`*.tmj`)**: Tiled offers TMX first, and the converter refuses a `.tmx` or `.json` file in that folder.
4. Add the external tileset `maps/tiles.tsj` (**Map → Add External Tileset…**, then choose the file; do not embed it or make a new one).
5. **Layer → New → Object Layer.** The map has two layers, the tile layer Tiled made and this object layer, and no others.

Draw the walls with the solid tile on the tile layer (select the tile in the Tilesets panel, then the Stamp tool, **B**). The sides and top of a level are walls anyway and the bottom is open: a body that falls out respawns.

Place the objects on the object layer. **Positions must be whole pixels**, and a plate is only 4 px high, so use **View → Snapping → Snap to Pixels** (not Snap to Grid, which puts everything on 16 px corners). The map shows pixels in the status bar and the **Properties** panel has the exact numbers.

- A rectangle: the **Insert Rectangle** tool (**R**), drag it out, then type the exact **X**, **Y**, **Width**, **Height** in the Properties panel.
- A point: the **Insert Point** tool (**I**), click, then type **X** and **Y**.
- Name and class: select the object; **Name** and **Class** are at the top of the Properties panel. Pick the class from the list (the project defines it).

| Class | Drawn as | Needs |
|---|---|---|
| `spawn` | a point at a body's top-left corner (a body is 24 × 24 px) | exactly 8 of them, all within one view (512 px). **Their order in the layer is the seats' order**: the first one you placed is seat 0 |
| `respawn` | a point, as a spawn | enough, with the spawns, that one is in view at every camera position |
| `exit` | a rectangle | exactly one, with room for all 8 bodies |
| `plate` | a rectangle (held while a body overlaps it) | a **name**, which is its id; at least one link |
| `button` | a rectangle (toggled by `interact`) | a name; at least one link |
| `gate` | a rectangle | a name; some plate or button must link it |

Names of plates, buttons and gates must be different from each other.

**Standing things on the floor.** A body that stands on the floor has its top-left corner 24 px above the floor's top: `y` = floor top − 24. Floor top is `row × 16` (the bottom row, 17, starts at y 272), so a spawn on the bottom row is at `y` 248. A plate lying on the same floor is 4 px high, so its `y` is 272 − 4 = 268. `x` is any pixel; the 8 spawns need 24 px each.

**Links.** A plate or button has four properties, `opens`, `opens2`, `opens3` and `opens4`. Each is an object reference: click its value, then click the gate in the map (or pick it from the list). Leave the ones you do not need empty. One object opens up to four gates; the converter lists them in that order. (A property name is unique on a Tiled object and an object property holds one id, so a fixed set of slots in the class is how one object links several gates, and a name cannot be misspelt.)

Save (Ctrl+S).

## Convert and check

```sh
pnpm levels:generate    # maps/<id>.tmj -> games/hurtom/core/src/levels/data/<id>.ts (and removes data with no map)
pnpm levels:check       # writes nothing; exits 1 when the committed data is not what the converter makes
```

Each `data/<id>.ts` is a typed module: the level as a `LevelData` literal under a header that says it is generated, so the compiler checks it. Commit the map and the generated data together. Never edit the data by hand: the next `generate` overwrites it. CI runs the check as part of `pnpm test` (`src/generate.test.ts`), so a map changed without regenerating, or data edited by hand, fails the build.

The converter reports every problem it finds, naming the object (and, for a level the format refuses, its Tiled object number), so you can fix them in one go:

```text
maps/mine.tmj: plate "p1" (object #11): opens points at object #99, which is not in the map
maps/mine.tmj: object "g2" (object #14): unknown class "door"; the classes are spawn, respawn, exit, plate, button, gate
maps/mine.tmj: the level does not compile: objects[1] (g1): no plate or button links this gate (Tiled object #12)
```

It refuses an unknown class or property, a link to nothing or to something that is not a gate, two slots that open one gate, a nameless plate, button or gate, a rotated, elliptical, polygon, text or tile-image object, a fractional position, an infinite map, tiles other than 16 px, a tile that is not in the project's tileset, tile data that is not CSV, a moved layer, a map or layer class or property, an extra layer, and any file in `maps/` that is not a `.tmj` map, `tiles.tsj` or `tiles.png`. What the map reads as is then checked by `compileLevel` like any level (overlaps, spawn count, respawn cover, links, a gate nobody opens), so the rules of the format live in one place.

## Line endings and formatting

`.tmj`, `.tsj` and `.tiled-project` are JSON text kept with LF line endings (`.gitattributes`); Git converts a CRLF file Tiled writes on Windows when you commit, and the converter and the freshness check read CRLF and a byte order mark all the same. The formatter and the linter ignore the maps, the project and the generated data (`.oxfmtrc.json`, `.oxlintrc.json`), so they stay as Tiled and the generator write them. Tiled's per-user `*.tiled-session` file is git-ignored.

## Using a level in the game

The maps are `steps` and `demo`. `steps` is the test level `test-steps` redrawn in Tiled: a test shows that it compiles to the same `Level` as the hand-written one. It is the reference map for the converter; nothing registers it. `demo` is the MVP demo level ([#263](https://github.com/AndriiZakopets/pet-game/issues/263); design.md → Demo level), registered in the core. To add a level to the game, as `demo` was:

1. Draw `maps/<id>.tmj` (above) and run `pnpm levels:generate`, which writes `games/hurtom/core/src/levels/data/<id>.ts`.
2. In `games/hurtom/core/src/levels/index.ts`, import its default export (`import demo from "./data/demo.ts";`; an id with a hyphen needs a camel-case name) and add it to the end of `LEVEL_DATA`. The import is type-checked, and every level in the list must compile, or every test fails on import.
3. Give it tests in the core: its solution replays as goldens (`games/hurtom/core/replays/record.ts`; [the core README](../core/README.md#replays) says how) and a test file that plays them to the exit, as `src/levels/demo.test.ts` does.
4. Commit the map, the data, the list and the tests together. The game definition picks the level it plays by id ([#74](https://github.com/AndriiZakopets/pet-game/issues/74)).

Test fixtures (`test-room`, `test-steps`, `test-pit` in `games/hurtom/core/src/levels/`) stay hand-written, so the core's tests need no editor.

## Add an object kind

A new kind (a crate, a platform with a path, a key) changes `LevelData` and `compileLevel` first. Then: an entry in `OBJECT_CLASSES` and a case in `readObjects` in `src/convert.ts`, a class in `hurtom-levels.tiled-project` (a test compares the two), and tests.
