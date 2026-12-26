/**
 * The shell around `buildLevel`: reads every `maps/*.tmj` (the Tiled sources), writes the level
 * data the game reads, and checks that what is committed is what the converter makes (#292).
 * A map `maps/<id>.tmj` becomes `data/<id>.json` in the game's core, next to the test levels.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildLevel } from "./build.ts";

export interface LevelPaths {
  /** The folder of the Tiled maps. */
  readonly maps: string;
  /** The folder of the generated level data. */
  readonly data: string;
}

export const LEVEL_PATHS: LevelPaths = {
  maps: fileURLToPath(new URL("../maps", import.meta.url)),
  data: fileURLToPath(new URL("../../core/src/levels/data", import.meta.url)),
};

/** A level id is the map's file name: what a URL, a replay and a file name can all carry. */
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

const FIX = "run `pnpm levels:generate` and commit the result";

const namesWith = (folder: string, extension: string): string[] => {
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  return names.filter((name) => name.endsWith(extension)).toSorted();
};

/** What the maps make: the data text by level id, or the problems of the maps that do not convert. */
function build(paths: LevelPaths): { readonly files: ReadonlyMap<string, string>; readonly problems: string[] } {
  const files = new Map<string, string>();
  const problems: string[] = [];
  for (const name of namesWith(paths.maps, ".tmj")) {
    const id = name.slice(0, -".tmj".length);
    if (!ID.test(id)) {
      problems.push(`maps/${name}: the file name is the level id: lowercase letters, digits and hyphens, at most 64`);
      continue;
    }
    const built = buildLevel(readFileSync(join(paths.maps, name), "utf8"), id);
    if (built.ok) files.set(id, built.text);
    else problems.push(...built.problems.map((problem) => `maps/${name}: ${problem}`));
  }
  return { files, problems };
}

/**
 * Writes `data/<id>.json` for every map and deletes the data files no map makes. Writes nothing
 * if any map has a problem; returns the problems (empty when it wrote).
 */
export function generateLevels(paths: LevelPaths): string[] {
  const { files, problems } = build(paths);
  if (problems.length > 0) return problems;
  mkdirSync(paths.data, { recursive: true });
  for (const [id, text] of files) writeFileSync(join(paths.data, `${id}.json`), text);
  for (const name of namesWith(paths.data, ".json")) {
    if (!files.has(name.slice(0, -".json".length))) rmSync(join(paths.data, name));
  }
  return [];
}

/** Writes nothing; lists what is wrong: a map that does not convert, data that differs from the maps, data with no map. */
export function checkLevels(paths: LevelPaths): string[] {
  const { files, problems } = build(paths);
  if (problems.length > 0) return problems;
  const found: string[] = [];
  const committed = new Set(namesWith(paths.data, ".json").map((name) => name.slice(0, -".json".length)));
  for (const id of [...committed].filter((name) => !files.has(name))) {
    found.push(`data/${id}.json: no map maps/${id}.tmj; delete it or restore the map`);
  }
  for (const [id, text] of files) {
    if (!committed.has(id)) found.push(`data/${id}.json: missing; ${FIX}`);
    else if (readFileSync(join(paths.data, `${id}.json`), "utf8").replaceAll("\r\n", "\n") !== text) {
      found.push(`data/${id}.json: out of date; ${FIX}`);
    }
  }
  return found;
}
