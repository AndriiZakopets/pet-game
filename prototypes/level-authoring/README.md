# level-authoring (throwaway spike for #63)

Answers: can a level drawn in Tiled reach the game's real `compileLevel`, and what do the authored forms look like? Not product code: nothing imports it, and `.oxlintrc.json` and `.oxfmtrc.json` ignore it. [#292](https://github.com/AndriiZakopets/pet-game/issues/292) builds the real converter from `src/tmj.ts` and then deletes this folder. Findings: `docs/research/018-level-authoring.md`; decision: `docs/adr/0019-level-authoring.md`.

- `levels/small.hand.json`: the small level (8 spawns, a crate, two buttons, a gate, a moving platform with a path, an exit) as hand-written runtime data.
- `levels/small.tmj`: the same level in the Tiled map format. **Not saved by Tiled**: `src/make-tmj.ts` writes it from the hand-written file, following the documented format and the layout of Tiled's JSON writer. It names a tileset file (`tiles.tsj`) that is not included, so Tiled cannot open it as is.
- `src/tmj.ts`: the pure converter, `.tmj` → the shape of `LevelData`, with no dependency.
- `src/run.ts`: converts, compiles both forms with `compileLevel` and compares them. The crate and the platform are split off before compiling, because the runtime format learns them in #68 and #72.

Run from the repository root (Node 26, no install needed beyond the repository's):

```sh
node prototypes/level-authoring/src/make-tmj.ts   # rewrites levels/small.tmj
node prototypes/level-authoring/src/run.ts
```

Last run 2026-12-13: the whole hand-written file is rejected for the unknown kinds `crate` and `platform`; with them split off both forms compile and are deep-equal; a gate with no button and a link to nothing are reported by name.
