/**
 * One map to one level file: the converter, then `compileLevel` (the single validator of the
 * runtime format), then the text that is committed. Pure; `generate.ts` does the file I/O.
 */
import { type LevelData, compileLevel } from "@pet-game/hurtom-core";
import { type TiledIds, convertTiledMap } from "./convert.ts";

export type Built =
  | { readonly ok: true; readonly level: LevelData; readonly text: string }
  | { readonly ok: false; readonly problems: readonly string[] };

const compact = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(compact).join(", ")}]`;
  if (typeof value === "object" && value !== null) {
    const fields = Object.entries(value).map(([key, field]) => `${JSON.stringify(key)}: ${compact(field)}`);
    return `{ ${fields.join(", ")} }`;
  }
  return JSON.stringify(value);
};

/**
 * The text of a level file: JSON with one tile row, one point and one object to a line, so a
 * change to a level reads as a change to a row or an object in a pull request. LF line endings
 * and a final newline, whatever the platform.
 */
export function formatLevel(level: LevelData): string {
  const lines = Object.entries(level).map(([key, value]) => {
    const name = JSON.stringify(key);
    if (!Array.isArray(value) || value.length === 0) return `  ${name}: ${compact(value)}`;
    return `  ${name}: [\n${value.map((item) => `    ${compact(item)}`).join(",\n")}\n  ]`;
  });
  return `{\n${lines.join(",\n")}\n}\n`;
}

/**
 * The text of a level module for the game's core (`core/src/levels/data/<id>.ts`): the level typed as
 * `LevelData`, so the compiler checks it and the core's level list takes it with one import.
 */
export function levelModule(level: LevelData): string {
  return [
    `// Generated from maps/${level.id}.tmj by games/hurtom/levels (#292). Do not edit: run \`pnpm levels:generate\`.`,
    `import type { LevelData } from "../../level.ts";`,
    "",
    `const level: LevelData = ${formatLevel(level).trimEnd()};`,
    "",
    "export default level;",
    "",
  ].join("\n");
}

/** Adds the Tiled object a problem about `spawns[i]`, `respawns[i]` or `objects[i]` is about. */
function withTiledId(problem: string, ids: TiledIds): string {
  const found = /^(spawns|respawns|objects)\[(\d+)\]/.exec(problem);
  const byKind = new Map([
    ["spawns", ids.spawns],
    ["respawns", ids.respawns],
    ["objects", ids.objects],
  ]);
  const id = found === null ? undefined : byKind.get(found[1] ?? "")?.[Number(found[2])];
  return id === undefined ? problem : `${problem} (Tiled object #${JSON.stringify(id)})`;
}

/** Reads the text of a `.tmj` file (a byte order mark and CRLF line endings are fine) into the level `id`. */
export function buildLevel(mapText: string, id: string): Built {
  let map: unknown;
  try {
    map = JSON.parse(mapText.replace(/^\uFEFF/, ""));
  } catch (error) {
    return { ok: false, problems: [`not JSON: ${error instanceof Error ? error.message : String(error)}`] };
  }
  const converted = convertTiledMap(map, id);
  if (!converted.ok) return converted;
  const compiled = compileLevel(converted.level);
  if (!compiled.ok) {
    return {
      ok: false,
      problems: compiled.problems.map(
        (problem) => `the level does not compile: ${withTiledId(problem, converted.tiledIds)}`,
      ),
    };
  }
  return { ok: true, level: converted.level, text: levelModule(converted.level) };
}
