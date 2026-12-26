import type { LevelData } from "@pet-game/hurtom-core";
import { describe, expect, it } from "vitest";
import { buildLevel, formatLevel, levelModule } from "./build.ts";
import { levelNamed, mapFromLevel } from "./fixture.ts";

const testSteps = levelNamed("test-steps");
const STEPS_TEXT = JSON.stringify(mapFromLevel(testSteps), null, 4);

describe("formatLevel", () => {
  it("writes the level as JSON that reads back to the same level", () => {
    expect(JSON.parse(formatLevel(testSteps))).toEqual(testSteps);
  });

  it("keeps one tile row, one point and one object to a line, with LF line endings and a final newline", () => {
    const text = formatLevel(testSteps);
    expect(text).toContain('    "#.............................#................#",\n');
    expect(text).toContain('    { "x": 24, "y": 248 },\n');
    expect(text).toContain(
      '    { "kind": "plate", "id": "p1", "x": 560, "y": 268, "w": 24, "h": 4, "links": ["g1"] },\n',
    );
    expect(text).toContain('  "exit": { "x": 640, "y": 208, "w": 96, "h": 64 },\n');
    expect(text).not.toContain("\r");
    expect(text.endsWith("}\n")).toBe(true);
  });

  it("writes an empty list on one line and quotes what needs quoting", () => {
    const level: LevelData = { ...testSteps, id: 'a"b', respawns: [], objects: [] };
    const text = formatLevel(level);
    expect(text).toContain('  "respawns": [],\n');
    expect(text).toContain('  "objects": []\n');
    expect(JSON.parse(text)).toEqual(level);
  });
});

describe("levelModule", () => {
  const text = levelModule(testSteps);

  it("is a TypeScript module that types the level as LevelData and exports it, under a header that says it is generated", () => {
    expect(text.split("\n").slice(0, 4)).toEqual([
      "// Generated from maps/test-steps.tmj by games/hurtom/levels (#292). Do not edit: run `pnpm levels:generate`.",
      'import type { LevelData } from "../../level.ts";',
      "",
      "const level: LevelData = {",
    ]);
    expect(text.endsWith("};\n\nexport default level;\n")).toBe(true);
  });

  it("holds the level as a literal that reads back to the same level", () => {
    const literal = text.slice(text.indexOf("{\n"), text.lastIndexOf("};") + 1);
    expect(JSON.parse(literal)).toEqual(testSteps);
    expect(text).not.toContain("\r");
  });
});

describe("buildLevel", () => {
  it("converts, compiles and formats a map", () => {
    expect(buildLevel(STEPS_TEXT, "test-steps")).toEqual({ ok: true, level: testSteps, text: levelModule(testSteps) });
  });

  it("reads a map that Windows tools saved with a byte order mark and CRLF line endings", () => {
    const text = "\uFEFF" + STEPS_TEXT.replaceAll("\n", "\r\n");
    expect(buildLevel(text, "test-steps")).toMatchObject({ ok: true, level: testSteps });
  });

  it("reports text that is not JSON", () => {
    const result = buildLevel("{ not json", "x");
    expect(result).toEqual({ ok: false, problems: [expect.stringMatching(/^not JSON: /)] });
  });

  it("reports the converter's problems and does not compile a level it could not read", () => {
    const text = STEPS_TEXT.replace('"type": "respawn"', '"type": "door"');
    expect(buildLevel(text, "x")).toEqual({
      ok: false,
      problems: [
        'object "respawn0" (object #9): unknown class "door"; the classes are spawn, respawn, exit, plate, button, gate',
      ],
    });
  });

  it("names a gate nobody opens, a plate that links nothing and a link to nothing", () => {
    const unlinked: LevelData = {
      ...testSteps,
      objects: testSteps.objects.map((o) => (o.id === "p1" ? { ...o, links: [] } : o)),
    };
    const result = buildLevel(JSON.stringify(mapFromLevel(unlinked)), "x");
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? [] : result.problems).toEqual([
      expect.stringMatching(/^the level does not compile: objects\[0\] \(p1\): links nothing.*\(Tiled object #11\)$/),
      expect.stringMatching(
        /^the level does not compile: objects\[1\] \(g1\): no plate or button links this gate \(Tiled object #12\)$/,
      ),
    ]);
  });

  it("gives the Tiled object of a spawn point the level refuses", () => {
    const crowded: LevelData = {
      ...testSteps,
      spawns: testSteps.spawns.map((p, i) => (i === 1 ? { ...p, x: 30 } : p)),
    };
    const result = buildLevel(JSON.stringify(mapFromLevel(crowded)), "x");
    expect(result.ok ? [] : result.problems).toEqual([
      "the level does not compile: spawns[1]: overlaps spawns[0] (Tiled object #2)",
    ]);
  });

  it("reports a level the runtime refuses: too few spawn points", () => {
    const map = mapFromLevel({ ...testSteps, spawns: testSteps.spawns.slice(0, 7) });
    const result = buildLevel(JSON.stringify(map), "x");
    expect(result.ok ? [] : result.problems).toEqual([expect.stringContaining("spawns: 7 spawn points")]);
  });
});
