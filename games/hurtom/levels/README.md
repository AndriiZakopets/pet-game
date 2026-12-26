# Hurtom levels: Tiled maps and the converter

Levels are drawn in [Tiled](https://www.mapeditor.org/) and converted to the runtime level format (`LevelData`, `games/hurtom/core/src/level.ts`) by a pure, tested converter; the converted data is committed. The decision is [ADR-0019](../../../docs/adr/0019-level-authoring.md), the task [#292](https://github.com/AndriiZakopets/pet-game/issues/292).

> **Not yet checked against the editor.** The map `maps/steps.tmj`, the tileset and the project file were written from Tiled's documented JSON format, in the layout of Tiled's writer, by a script. Tiled itself was not run (an agent cannot drive it), so no map saved by the editor has been through the converter yet. The converter reads the documented fields (`type` or `class` for an object's class, `object` properties, CSV tile data); if a map saved by Tiled is refused, the message names what it did not expect, and that is the thing to fix here. The check that is left for a person is on [#300](https://github.com/AndriiZakopets/pet-game/issues/300).

| Path | What it is |
|---|---|
| `hurtom-levels.tiled-project` | The Tiled project: the `maps` folder and the class of every object kind |
| `maps/<id>.tmj` | One level, as Tiled saves it. The file name is the level id: lowercase letters, digits and hyphens |
| `maps/tiles.tsj`, `maps/tiles.png` | The placeholder tileset: one solid tile (gid 1; gid 0 is empty) |
| `src/convert.ts` | The pure converter, `convertTiledMap(map, id)` |
| `src/build.ts` | One map to one level file: convert, `compileLevel`, format |
| `src/generate.ts`, `src/generate-cli.ts` | Writes and checks `games/hurtom/core/src/levels/data/<id>.json` |
| `src/fixture.ts` | Test support: the Tiled map a level would be drawn as |

The package is an authoring tool. Nothing depends on it (`pnpm boundaries:check` enforces it), so neither the client nor the server bundle holds it, and neither Tiled (GPL) nor any file of Tiled's is in the repository: only our own maps, tileset and project ([ADR-0023](../../../docs/adr/0023-license-policy.md)).

## Draw a level

1. Install Tiled (1.10 or later; free, [mapeditor.org](https://www.mapeditor.org/)) on your machine. It is never added to the repository.
2. **Project → Open Project…** and pick `games/hurtom/levels/hurtom-levels.tiled-project`. The classes below appear in the Properties panel.
3. Start from a copy of an existing map (`maps/steps.tmj`, saved under the new level's name), or make a new map with **Orientation** orthogonal, **Tile layer format** CSV, **Map size** fixed, 18 tiles high and 32 to 1,024 wide, **tile size** 16 × 16 px, and add the tileset `maps/tiles.tsj` (not embedded). Keep one tile layer and one object layer, nothing else.
4. Draw the walls with the solid tile on the tile layer. The sides and top of a level are walls anyway; the bottom is open (a body that falls out respawns).
5. Turn on **View → Snap to Grid** (or Snap to Fixed Grid) and place objects on the object layer, giving each the **Class** from the table. Positions and sizes must be whole pixels.
6. Save (Ctrl+S).

| Class | Drawn as | Needs |
|---|---|---|
| `spawn` | a point at a body's top-left corner (a body is 24 × 24 px) | exactly 8 of them, all within one view (512 px) |
| `respawn` | a point, as a spawn | enough, with the spawns, that one is in view at every camera position |
| `exit` | a rectangle | exactly one |
| `plate` | a rectangle (held while a body overlaps it) | a **name**, which is its id; at least one link |
| `button` | a rectangle (toggled by `interact`) | a name; at least one link |
| `gate` | a rectangle | a name; some plate or button must link it |

**Links.** A plate or button has four properties, `opens`, `opens2`, `opens3` and `opens4`. Each is an object reference: click its value and pick the gate in the map. Leave the ones you do not need empty. One object opens up to four gates; the converter lists them in that order. (A property name is unique on a Tiled object and an object property holds one id, so a fixed set of slots in the class is the way the editor itself offers more than one link, and a name cannot be misspelt.)

## Convert and check

```sh
pnpm levels:generate    # maps/<id>.tmj -> games/hurtom/core/src/levels/data/<id>.json (and removes data with no map)
pnpm levels:check       # writes nothing; exits 1 when the committed data is not what the converter makes
```

Commit the map and the generated data together. Never edit the data by hand: the next `generate` overwrites it. CI runs the check as part of `pnpm test` (`src/generate.test.ts`), so a map changed without regenerating, or data edited by hand, fails the build.

The converter reports every problem it finds, naming the object, so you can fix them in one go:

```text
maps/mine.tmj: plate "p1" (object #11): opens points at object #99, which is not in the map
maps/mine.tmj: object "g2" (object #14): unknown class "door"; the classes are spawn, respawn, exit, plate, button, gate
maps/mine.tmj: the level does not compile: objects[1] (g1): no plate or button links this gate
```

It refuses an unknown class or property, a link to nothing or to something that is not a gate, two slots that open one gate, a nameless plate, button or gate, a rotated, elliptical, polygon, text or tile-image object, a fractional position, an infinite map, tiles other than 16 px, a tile that is not in the project's tileset, tile data that is not CSV, a moved layer, any map, layer or class property the format does not use, and an extra layer. What the map reads as is then checked by `compileLevel` like any level (overlaps, spawn count, respawn cover, links, a gate nobody opens), so the rules of the format live in one place.

## Line endings and formatting

`.tmj`, `.tsj` and `.tiled-project` are JSON text kept with LF line endings (`.gitattributes`); Git converts a CRLF file Tiled writes on Windows when you commit, and the converter and the freshness check read CRLF and a byte order mark all the same. The formatter ignores the maps, the project and the generated data (`.oxfmtrc.json`), so they stay as Tiled and the generator write them.

## Using a level in the game

`steps` is the test level `test-steps` redrawn in Tiled: a test shows that it compiles to the same `Level` as the hand-written one. It is the reference map for the converter; nothing registers it. The demo level ([#263](https://github.com/AndriiZakopets/pet-game/issues/263)) is drawn here and its generated JSON is added to the core's level list. Test fixtures (`test-room`, `test-steps` in `games/hurtom/core/src/levels/`) stay hand-written, so the core's tests need no editor.

## Add an object kind

A new kind (a crate, a platform with a path, a key) changes `LevelData` and `compileLevel` first. Then: an entry in `OBJECT_CLASSES` and a case in `readObjects` in `src/convert.ts`, a class in `hurtom-levels.tiled-project` (a test compares the two), and tests.
