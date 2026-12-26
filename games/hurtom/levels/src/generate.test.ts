import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type LevelData, compileLevel } from "@pet-game/hurtom-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { levelModule } from "./build.ts";
import { levelNamed, mapFromLevel } from "./fixture.ts";
import { LEVEL_PATHS, type LevelPaths, checkLevels, generateLevels } from "./generate.ts";

const testSteps = levelNamed("test-steps");
const testRoom = levelNamed("test-room");
const mapText = (level: LevelData) => JSON.stringify(mapFromLevel(level), null, 4) + "\n";

let dir: string;
let paths: LevelPaths;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "levels-"));
  paths = { maps: join(dir, "maps"), data: join(dir, "data") };
  mkdirSync(paths.maps);
  mkdirSync(paths.data);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const put = (folder: string, name: string, text: string) => writeFileSync(join(folder, name), text);
const listing = (folder: string) => readdirSync(folder).toSorted();

describe("generateLevels", () => {
  it("writes the data of every map, named after the map, and nothing else", () => {
    put(paths.maps, "steps.tmj", mapText({ ...testSteps, id: "ignored" }));
    put(paths.maps, "room.tmj", mapText(testRoom));
    put(paths.maps, "tiles.tsj", "{}");
    put(paths.maps, "tiles.png", "not a map");
    expect(generateLevels(paths)).toEqual([]);
    expect(listing(paths.data)).toEqual(["room.ts", "steps.ts"]);
    expect(readFileSync(join(paths.data, "steps.ts"), "utf8")).toBe(levelModule({ ...testSteps, id: "steps" }));
  });

  it("writes the same bytes twice, with LF line endings", () => {
    put(paths.maps, "steps.tmj", mapText(testSteps));
    generateLevels(paths);
    const first = readFileSync(join(paths.data, "steps.ts"), "utf8");
    generateLevels(paths);
    expect(readFileSync(join(paths.data, "steps.ts"), "utf8")).toBe(first);
    expect(first).toBe(levelModule({ ...testSteps, id: "steps" }));
    expect(first).not.toContain("\r");
  });

  it("deletes a data file whose map is gone, and leaves other files alone", () => {
    put(paths.maps, "steps.tmj", mapText(testSteps));
    put(paths.data, "old.ts", "{}");
    put(paths.data, "README.md", "keep");
    generateLevels(paths);
    expect(listing(paths.data)).toEqual(["README.md", "steps.ts"]);
  });

  it("names the map file of each problem, writes nothing and keeps the old data", () => {
    put(paths.maps, "good.tmj", mapText(testSteps));
    put(paths.maps, "bad.tmj", mapText(testSteps).replace('"type": "respawn"', '"type": "door"'));
    put(paths.data, "bad.ts", "old");
    const problems = generateLevels(paths);
    expect(problems).toEqual([expect.stringMatching(/^maps\/bad\.tmj: object "respawn0" .*unknown class "door"/)]);
    expect(listing(paths.data)).toEqual(["bad.ts"]);
    expect(readFileSync(join(paths.data, "bad.ts"), "utf8")).toBe("old");
  });

  it.each(["Steps", "two words", "-x", "a_b", "x".repeat(65)])(
    "refuses the map file name %j, which is the level id",
    (name) => {
      put(paths.maps, `${name}.tmj`, mapText(testSteps));
      expect(generateLevels(paths)).toEqual([expect.stringContaining("the file name is the level id")]);
    },
  );

  it.each(["steps.tmx", "steps.json", "STEPS.TMJ", "steps.TMJ", "notes.txt", "steps.tmj.bak"])(
    "refuses the file %s in the maps folder, which would be silently left out",
    (name) => {
      put(paths.maps, "good.tmj", mapText(testSteps));
      put(paths.maps, name, "x");
      expect(generateLevels(paths)).toEqual([
        `maps/${name}: not a level map and not the tileset; save level maps as JSON map files (*.tmj), in lower case`,
      ]);
      expect(listing(paths.data)).toEqual([]);
      expect(checkLevels(paths)).toEqual(generateLevels(paths));
    },
  );

  it("creates the data folder when it is missing", () => {
    rmSync(paths.data, { recursive: true });
    put(paths.maps, "steps.tmj", mapText(testSteps));
    expect(generateLevels(paths)).toEqual([]);
    expect(listing(paths.data)).toEqual(["steps.ts"]);
  });
});

describe("checkLevels", () => {
  it("passes when the data is what the converter makes of the maps", () => {
    put(paths.maps, "steps.tmj", mapText(testSteps));
    generateLevels(paths);
    expect(checkLevels(paths)).toEqual([]);
  });

  it("passes a data file that Git checked out with CRLF line endings", () => {
    put(paths.maps, "steps.tmj", mapText(testSteps));
    generateLevels(paths);
    const file = join(paths.data, "steps.ts");
    writeFileSync(file, readFileSync(file, "utf8").replaceAll("\n", "\r\n"));
    expect(checkLevels(paths)).toEqual([]);
  });

  it("reads a map saved with CRLF line endings as the same map", () => {
    put(paths.maps, "steps.tmj", mapText(testSteps));
    generateLevels(paths);
    put(paths.maps, "steps.tmj", mapText(testSteps).replaceAll("\n", "\r\n"));
    expect(checkLevels(paths)).toEqual([]);
  });

  it("fails a data file that was edited by hand", () => {
    put(paths.maps, "steps.tmj", mapText(testSteps));
    generateLevels(paths);
    const file = join(paths.data, "steps.ts");
    writeFileSync(file, readFileSync(file, "utf8").replace('"x": 560', '"x": 561'));
    expect(checkLevels(paths)).toEqual([
      "data/steps.ts: out of date; run `pnpm levels:generate` and commit the result",
    ]);
  });

  it("fails a map that changed since the data was generated", () => {
    put(paths.maps, "steps.tmj", mapText(testSteps));
    generateLevels(paths);
    put(paths.maps, "steps.tmj", mapText({ ...testSteps, exit: { ...testSteps.exit, x: 624 } }));
    expect(checkLevels(paths)).toEqual([expect.stringContaining("data/steps.ts: out of date")]);
  });

  it("fails a map with no data and data with no map", () => {
    put(paths.maps, "steps.tmj", mapText(testSteps));
    put(paths.data, "old.ts", "{}");
    expect(checkLevels(paths)).toEqual([
      "data/old.ts: no map maps/old.tmj; delete it or restore the map",
      "data/steps.ts: missing; run `pnpm levels:generate` and commit the result",
    ]);
  });

  it("fails a map that does not convert, naming it", () => {
    put(paths.maps, "bad.tmj", "{");
    expect(checkLevels(paths)).toEqual([expect.stringMatching(/^maps\/bad\.tmj: not JSON/)]);
  });

  it("does not write anything", () => {
    put(paths.maps, "steps.tmj", mapText(testSteps));
    checkLevels(paths);
    expect(listing(paths.data)).toEqual([]);
  });
});

describe("the repository's levels", () => {
  it("have committed data that is what the converter makes of the Tiled maps", () => {
    expect(checkLevels(LEVEL_PATHS)).toEqual([]);
  });

  it("have a map that compiles", () => {
    for (const file of readdirSync(LEVEL_PATHS.data).filter((name) => name.endsWith(".json"))) {
      const data: unknown = JSON.parse(readFileSync(join(LEVEL_PATHS.data, file), "utf8"));
      expect(compileLevel(data)).toMatchObject({ ok: true });
    }
  });
});
