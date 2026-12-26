import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { fx } from "./fixed.ts";
import {
  LEVEL_FORMAT_VERSION,
  type LevelData,
  type LevelDataV0,
  type LevelDataV1,
  MAX_ID,
  MAX_OBJECTS,
  TILE,
  compileLevel,
  migrateLevel,
  migrateV0,
  migrateV1,
} from "./level.ts";
import { LEVEL_DATA, compileLevels, levelById } from "./levels/index.ts";
import { MAX_COLS, MAX_SEATS, VIEW_COLS, VIEW_ROWS } from "./world.ts";

/** An open floor `cols` wide: empty rows above a solid bottom row. */
const floor = (cols: number): string[] =>
  Array.from({ length: VIEW_ROWS }, (_, r) => (r === VIEW_ROWS - 1 ? "#" : ".").repeat(cols));

const base: LevelData = {
  formatVersion: 2,
  id: "base",
  tiles: floor(VIEW_COLS),
  spawns: Array.from({ length: MAX_SEATS }, (_, i) => ({ x: 8 + 32 * i, y: 248 })),
  respawns: [],
  exit: { x: 400, y: 200, w: 96, h: 72 },
  objects: [
    { kind: "plate", id: "b1", x: 300, y: 268, w: 24, h: 4, links: ["g1"] },
    { kind: "plate", id: "b2", x: 340, y: 268, w: 24, h: 4, links: ["g1"] },
    { kind: "gate", id: "g1", x: 380, y: 0, w: 16, h: 272 },
  ],
};

const problemsOf = (data: unknown): readonly string[] => {
  const result = compileLevel(data);
  return result.ok ? [] : result.problems;
};

const compiled = (data: unknown) => {
  const result = compileLevel(data);
  if (!result.ok) throw new Error(result.problems.join("; "));
  return result.level;
};

describe("compileLevel on a valid level", () => {
  it("compiles the tiles to a flat grid and every position to Fx", () => {
    const level = compiled(base);
    expect(level.id).toBe("base");
    expect([level.cols, level.rows]).toEqual([VIEW_COLS, VIEW_ROWS]);
    expect(level.tiles).toHaveLength(VIEW_COLS * VIEW_ROWS);
    expect(level.tiles[0]).toBe(TILE.empty);
    expect(level.tiles[(VIEW_ROWS - 1) * VIEW_COLS + 5]).toBe(TILE.solid);
    expect(level.spawns[1]).toEqual({ x: fx(40), y: fx(248) });
    expect(level.exit).toEqual({ x: fx(400), y: fx(200), w: fx(96), h: fx(72) });
    expect(level.objects).toEqual([
      { kind: "plate", id: "b1", box: { x: fx(300), y: fx(268), w: fx(24), h: fx(4) }, links: ["g1"] },
      { kind: "plate", id: "b2", box: { x: fx(340), y: fx(268), w: fx(24), h: fx(4) }, links: ["g1"] },
      { kind: "gate", id: "g1", box: { x: fx(380), y: fx(0), w: fx(16), h: fx(272) }, sources: [0, 1] },
    ]);
  });

  it("compiles a button and lists a gate's sources in level order, whichever links it", () => {
    const level = compiled({
      ...base,
      objects: [
        { kind: "gate", id: "g1", x: 380, y: 0, w: 16, h: 100 },
        { kind: "button", id: "t", x: 300, y: 268, w: 24, h: 4, links: ["g2", "g1"] },
        { kind: "gate", id: "g2", x: 420, y: 0, w: 16, h: 100 },
        { kind: "plate", id: "p", x: 340, y: 268, w: 24, h: 4, links: ["g1"] },
      ],
    });
    expect(level.objects.map((o) => (o.kind === "gate" ? o.sources : o.links))).toEqual([
      [1, 3],
      ["g2", "g1"],
      [1],
      ["g1"],
    ]);
  });

  it("lists the spawn points first among the respawn points", () => {
    const level = compiled({ ...base, respawns: [{ x: 200, y: 100 }] });
    expect(level.respawns).toEqual([...level.spawns, { x: fx(200), y: fx(100) }]);
  });

  it("accepts the widest level, ids of the longest length and objects that touch without overlapping", () => {
    // Each point is in view for 488 px of camera positions; 480 px apart they leave no gap.
    const wide = Array.from({ length: 34 }, (_, i) => ({ x: 400 + i * 480, y: 248 }));
    const level = compiled({
      ...base,
      id: "x".repeat(MAX_ID),
      tiles: floor(MAX_COLS),
      respawns: wide,
      objects: [
        { kind: "plate", id: "y".repeat(MAX_ID), x: 300, y: 268, w: 24, h: 4, links: ["g"] },
        { kind: "gate", id: "g", x: 324, y: 0, w: 16, h: 272 },
      ],
    });
    expect(level.cols).toBe(MAX_COLS);
  });

  it("accepts an exit with room for exactly eight bodies that touches the floor and a gate without overlapping them", () => {
    expect(compiled({ ...base, exit: { x: 396, y: 224, w: 116, h: 48 } }).exit).toEqual({
      x: fx(396),
      y: fx(224),
      w: fx(116),
      h: fx(48),
    });
  });

  it("does not change the data it is given", () => {
    const copy = structuredClone(base);
    compileLevel(copy);
    expect(copy).toEqual(base);
  });

  it("compiles every built-in level, which levelById finds", () => {
    for (const data of LEVEL_DATA) expect(levelById(data.id)).toEqual(compiled(data));
    expect(levelById("nope")).toBeUndefined();
  });

  it("compileLevels names a level that does not compile", () => {
    expect(() => compileLevels([{ ...base, id: "bad", spawns: [] }])).toThrow(/^level bad: spawns: no spawn points/);
  });
});

describe("compileLevel refuses an invalid level and names the problem", () => {
  const row = (r: number, text: string) => base.tiles.map((t, i) => (i === r ? text : t));
  const objects = (...list: unknown[]) => ({ ...base, objects: list });
  const button = { kind: "plate", id: "b1", x: 300, y: 268, w: 24, h: 4, links: ["g"] };
  const gate = { kind: "gate", id: "g", x: 1, y: 1, w: 4, h: 4 };

  it.each<[string, unknown, string]>([
    ["no spawn points", { ...base, spawns: [] }, "spawns: no spawn points; a level has 8, one per seat"],
    ["seven spawn points", { ...base, spawns: base.spawns.slice(1) }, "spawns: 7 spawn points; a level has 8"],
    ["no exit", { ...base, exit: undefined }, "exit: no exit zone"],
    ["an exit that is not a rectangle", { ...base, exit: { x: 1, y: 2 } }, "exit: a rectangle is { x, y, w, h }"],
    ["an empty exit", { ...base, exit: { x: 1, y: 2, w: 0, h: 5 } }, "exit: a rectangle is at least 1 px"],
    ["an exit outside the level", { ...base, exit: { x: 500, y: 200, w: 64, h: 72 } }, "exit: outside the level"],
    [
      "an exit narrower than a body",
      { ...base, exit: { x: 400, y: 200, w: 23, h: 72 } },
      "exit: 23 × 72 px holds 0 bodies (24 × 24 px, side by side or stacked); it holds all 8",
    ],
    ["an exit lower than a body", { ...base, exit: { x: 400, y: 249, w: 64, h: 23 } }, "exit: 64 × 23 px holds 0"],
    ["an exit for seven bodies", { ...base, exit: { x: 400, y: 104, w: 47, h: 168 } }, "exit: 47 × 168 px holds 7"],
    ["an exit over a solid tile", { ...base, exit: { x: 400, y: 200, w: 64, h: 73 } }, "exit: overlaps a solid tile"],
    ["an exit over a gate", { ...base, exit: { x: 370, y: 200, w: 64, h: 72 } }, "exit: overlaps gate g1"],
    [
      "an unknown tile kind",
      { ...base, tiles: row(3, `${".".repeat(9)}~${".".repeat(22)}`) },
      'tiles[3]: unknown tile kind "~" at column 9',
    ],
    [
      "a one-way tile (not in launch scope, #278)",
      { ...base, tiles: row(3, `-${".".repeat(31)}`) },
      'unknown tile kind "-"',
    ],
    ["a short row", { ...base, tiles: row(4, ".".repeat(31)) }, "tiles[4]: 31 columns, the first row has 32"],
    ["too few rows", { ...base, tiles: base.tiles.slice(1) }, "tiles: 17 rows; a level is 18 rows high"],
    ["too narrow", { ...base, tiles: floor(VIEW_COLS - 1) }, "tiles: 31 columns; a level is 32 to 1024 columns wide"],
    ["too wide", { ...base, tiles: floor(MAX_COLS + 1) }, "tiles: 1025 columns"],
    ["no rows", { ...base, tiles: [] }, "tiles: a non-empty list of rows"],
    ["rows that are not strings", { ...base, tiles: [[0, 1]] }, "tiles: a non-empty list of rows"],
    ["no id", { ...base, id: "" }, "id: a string of 1 to 64 characters"],
    ["a long id", { ...base, id: "x".repeat(MAX_ID + 1) }, "id: a string"],
    ["spawns that are not a list", { ...base, spawns: {} }, "spawns: a list"],
    [
      "a fractional spawn point",
      { ...base, spawns: [{ x: 1.5, y: 0 }, ...base.spawns.slice(1)] },
      "spawns[0]: a point is { x, y } in whole pixels",
    ],
    [
      "a spawn point in a tile",
      { ...base, spawns: [{ x: 8, y: 260 }, ...base.spawns.slice(1)] },
      "spawns[0]: overlaps a solid tile",
    ],
    [
      "a spawn point outside the level",
      { ...base, spawns: [{ x: -1, y: 0 }, ...base.spawns.slice(1)] },
      "spawns[0]: outside the level",
    ],
    [
      "a spawn point in a gate",
      { ...base, spawns: [...base.spawns.slice(1), { x: 370, y: 248 }] },
      "spawns[7]: overlaps gate g1",
    ],
    [
      "spawn points that overlap",
      { ...base, spawns: [...base.spawns.slice(1), { x: 50, y: 240 }] },
      "spawns[7]: overlaps spawns[0]",
    ],
    ["respawns that are not a list", { ...base, respawns: null }, "respawns: a list"],
    ["a respawn point in a tile", { ...base, respawns: [{ x: 8, y: 260 }] }, "respawns[0]: overlaps a solid tile"],
    ["a respawn point in a gate", { ...base, respawns: [{ x: 380, y: 100 }] }, "respawns[0]: overlaps gate g1"],
    ["objects that are not a list", { ...base, objects: "none" }, "objects: a list"],
    ["an object that is not an object", objects(7), "objects[0]: an object is { kind, id, x, y, w, h }"],
    ["an unknown object kind", objects({ ...button, kind: "crate" }), 'objects[0]: unknown object kind "crate"'],
    [
      "more objects than a level has",
      objects(...Array.from({ length: MAX_OBJECTS + 1 }, (_, i) => ({ ...gate, id: `g${i}`, x: 1 + 5 * i }))),
      "objects: 65; a level has at most 64",
    ],
    ["an object without an id", objects({ ...button, id: 3 }), "objects[0]: id is a string of 1 to 64 characters"],
    [
      "an object without a size",
      objects({ kind: "gate", id: "b", x: 1, y: 1 }),
      "objects[0]: a rectangle is { x, y, w, h }",
    ],
    ["an object outside the level", objects({ ...button, y: 287 }), "objects[0] (b1): outside the level"],
    ["an object in a tile", objects({ ...button, y: 270 }), "objects[0] (b1): overlaps a solid tile"],
    [
      "objects that overlap",
      objects(button, { ...button, id: "b2", x: 310 }),
      "objects[1] (b2): overlaps objects[0] (b1)",
    ],
    ["an id used twice", objects(button, { ...button, x: 100 }), "objects[1] (b1): id is used twice"],
    ["a plate without links", objects(gate, { ...button, links: [] }), "objects[1] (b1): links nothing"],
    ["a button without links field", objects(gate, { ...button, kind: "button", links: undefined }), "links is a list"],
    ["a plate with a bad link", objects(gate, { ...button, links: [5] }), "objects[1]: links is a list of object ids"],
    [
      "a plate that links a missing id",
      objects(gate, { ...button, links: ["b9"] }),
      'objects[1] (b1): links "b9", which is not an object',
    ],
    [
      "a plate that links a plate",
      objects(gate, button, { ...button, id: "b2", x: 340, links: ["b1"] }),
      "objects[2] (b2): links b1, a plate, not a gate",
    ],
    [
      "a plate that links itself",
      objects(gate, { ...button, links: ["b1"] }),
      "objects: the links form a cycle: b1 → b1",
    ],
    [
      "links in a cycle",
      objects(
        gate,
        { ...button, links: ["g", "b2"] },
        { ...button, kind: "button", id: "b2", x: 340, links: ["b3"] },
        { ...button, id: "b3", x: 380, links: ["b1"] },
      ),
      "objects: the links form a cycle: b1 → b2 → b3 → b1",
    ],
    ["a gate nothing links", objects(gate), "objects[0] (g): no plate or button links this gate"],
    ["a level that is not an object", [base], "a level is an object"],
    [
      "no formatVersion",
      { ...base, formatVersion: undefined },
      "formatVersion: undefined is not a known version (0 to 2)",
    ],
    ["a future formatVersion", { ...base, formatVersion: 3 }, "formatVersion: 3 is not a known version"],
    ["a formatVersion as text", { ...base, formatVersion: "1" }, 'formatVersion: "1" is not a known version'],
  ])("%s", (_, data, problem) => {
    expect(problemsOf(data).some((p) => p.includes(problem))).toBe(true);
  });

  it.each<[string, unknown, string]>([
    ["a misspelt level field", { ...base, respwans: [] }, 'unknown field "respwans"'],
    ["an unknown point field", { ...base, respawns: [{ x: 200, y: 100, z: 1 }] }, 'respawns[0]: unknown field "z"'],
    ["an unknown exit field", { ...base, exit: { ...base.exit, depth: 1 } }, 'exit: unknown field "depth"'],
    [
      "a plate with a version 1 field",
      objects(gate, { ...button, buttons: ["b1"] }),
      'objects[1]: unknown field "buttons"',
    ],
    ["an unknown gate field", objects(button, { ...gate, open: true }), 'objects[1]: unknown field "open"'],
    ["a gate with links", objects(button, { ...gate, links: ["b1"] }), 'objects[1]: unknown field "links"'],
  ])("names %s", (_, data, problem) => {
    expect(problemsOf(data)).toEqual([problem]);
  });

  it("lists every problem, not only the first", () => {
    const problems = problemsOf({ ...base, id: "", spawns: "x", objects: [1, 2] });
    expect(problems).toEqual([
      "id: a string of 1 to 64 characters",
      "spawns: a list",
      "objects[0]: an object is { kind, id, x, y, w, h }",
      "objects[1]: an object is { kind, id, x, y, w, h }",
    ]);
  });

  it("names every unknown tile of a row", () => {
    expect(problemsOf({ ...base, tiles: row(0, `?${".".repeat(30)}?`) })).toEqual([
      'tiles[0]: unknown tile kind "?" at column 0',
      'tiles[0]: unknown tile kind "?" at column 31',
    ]);
  });

  test.prop([fc.jsonValue()])("never throws on any JSON value", (value) => {
    expect(compileLevel(value).ok).toBe(false);
  });

  test.prop([fc.dictionary(fc.constantFrom(...Object.keys(base)), fc.jsonValue())])(
    "never throws when fields of a valid level are replaced by any JSON",
    (patch) => {
      expect(typeof compileLevel({ ...base, ...patch }).ok).toBe("boolean");
    },
  );
});

describe("compileLevel: a respawn point in view at every camera position (design.md → Falling out)", () => {
  // Two views wide: the camera's left edge runs from 0 to 512 px. Spawn points in view from 0 to
  // 8 + 32 × 7 = 232 px (the last one's left edge).
  const wide = { ...base, tiles: floor(2 * VIEW_COLS) };

  it("refuses a level with a stretch of camera positions without one, naming it", () => {
    expect(problemsOf(wide)).toEqual([
      "respawns: no respawn point in view while the camera's left edge is between 232 and 512 px",
    ]);
    expect(problemsOf({ ...wide, respawns: [{ x: 900, y: 248 }] })).toEqual([
      "respawns: no respawn point in view while the camera's left edge is between 232 and 412 px",
    ]);
  });

  it("names the stretch from 0 when no point is in view at the start", () => {
    const right = { ...wide, spawns: base.spawns.map((p) => ({ ...p, x: p.x + 600 })) };
    expect(problemsOf(right)).toEqual([
      "respawns: no respawn point in view while the camera's left edge is between 0 and 120 px",
    ]);
  });

  it("accepts ranges that only touch", () => {
    // The point at 720 is in view for left edges 232 to 512, starting where the spawn points stop.
    expect(problemsOf({ ...wide, respawns: [{ x: 720, y: 248 }] })).toEqual([]);
  });

  it("refuses a gap of one pixel", () => {
    expect(problemsOf({ ...wide, respawns: [{ x: 721, y: 248 }] })).toEqual([
      "respawns: no respawn point in view while the camera's left edge is between 232 and 233 px",
    ]);
  });
});

describe("compileLevel: spawn points in one view (design.md → Camera)", () => {
  const wide = { ...base, tiles: floor(2 * VIEW_COLS), respawns: [{ x: 720, y: 248 }] };
  const spreadTo = (x: number) => ({ ...wide, spawns: [...base.spawns.slice(0, 7), { x, y: 248 }] });

  it("accepts spawn points that span exactly one view", () => {
    // The first body's left edge is at 8 px: a last one at 496 px ends at 520 px, 512 px later.
    expect(problemsOf(spreadTo(496))).toEqual([]);
  });

  it("refuses spawn points one pixel wider than the view", () => {
    expect(problemsOf(spreadTo(497))).toEqual([
      "spawns: 513 px from the leftmost body's left edge to the rightmost's right edge; they fit in one view (512 px)",
    ]);
  });
});

describe("formatVersion and migration", () => {
  const v1: LevelDataV1 = {
    ...base,
    formatVersion: 1,
    objects: [
      { kind: "button", id: "b1", x: 300, y: 268, w: 24, h: 4 },
      { kind: "button", id: "b2", x: 340, y: 268, w: 24, h: 4 },
      { kind: "gate", id: "g1", x: 380, y: 0, w: 16, h: 272, buttons: ["b1", "b2"] },
    ],
  };
  const v0: LevelDataV0 = {
    formatVersion: 0,
    id: "base",
    grid: base.tiles.map((r) => r.split("").map((c) => (c === "#" ? 1 : 0))),
    spawns: base.spawns,
    exit: base.exit,
    objects: v1.objects,
  };

  it("the current version is 2", () => {
    expect(LEVEL_FORMAT_VERSION).toBe(2);
    expect(migrateLevel(base)).toBe(base);
  });

  it("migrates a v0 level to v1 with a pure function", () => {
    const copy = structuredClone(v0);
    expect(migrateV0(copy)).toEqual(v1);
    expect(copy).toEqual(v0);
    expect(migrateLevel(v0)).toEqual(base);
  });

  it("migrates a v1 level to v2: buttons become plates that link the gates which listed them", () => {
    const copy = structuredClone(v1);
    expect(migrateV1(copy)).toEqual(base);
    expect(copy).toEqual(v1);
    expect(migrateLevel(v1)).toEqual(base);
  });

  it("compiles v0 and v1 levels to the same level as their v2 form", () => {
    expect(compiled(v0)).toEqual(compiled(base));
    expect(compiled(v1)).toEqual(compiled(base));
  });

  it("links a v1 button listed by two gates to both, in the gates' order", () => {
    const two = migrateV1({
      ...v1,
      objects: [
        { kind: "gate", id: "g2", x: 420, y: 0, w: 16, h: 272, buttons: ["b1"] },
        { kind: "button", id: "b1", x: 300, y: 268, w: 24, h: 4 },
        { kind: "gate", id: "g1", x: 380, y: 0, w: 16, h: 272, buttons: ["b1"] },
      ],
    });
    expect(Reflect.get(two, "objects")).toEqual([
      { kind: "gate", id: "g2", x: 420, y: 0, w: 16, h: 272 },
      { kind: "plate", id: "b1", x: 300, y: 268, w: 24, h: 4, links: ["g2", "g1"] },
      { kind: "gate", id: "g1", x: 380, y: 0, w: 16, h: 272 },
    ]);
  });

  it("leaves a v1 link to a missing button for the v2 checks to report", () => {
    const gate = { kind: "gate", id: "g1", x: 380, y: 0, w: 16, h: 272, buttons: ["b1", "b9"] };
    expect(problemsOf({ ...v1, objects: [v1.objects[0], v1.objects[1], gate] })).toEqual([
      'objects[2] (g1): buttons ["b9"] (version 1 links) name no button',
    ]);
    expect(problemsOf({ ...v1, objects: [v1.objects[1], { ...gate, buttons: ["b9"] }] })).toEqual([
      'objects[1] (g1): buttons ["b9"] (version 1 links) name no button',
    ]);
  });

  it("refuses a v1 button no gate lists: it becomes a plate that links nothing", () => {
    expect(
      problemsOf({ ...v1, objects: [...v1.objects, { kind: "button", id: "b3", x: 200, y: 268, w: 24, h: 4 }] }),
    ).toEqual(["objects[3] (b3): links nothing; a plate links at least one gate"]);
  });

  it("passes malformed v1 objects through for the v2 checks to report", () => {
    expect(problemsOf({ ...v1, objects: "none" })).toEqual(["objects: a list"]);
    expect(problemsOf({ ...v1, objects: [7, { ...v1.objects[2], buttons: "b1" }] })).toEqual([
      "objects[0]: an object is { kind, id, x, y, w, h }",
      'objects[1]: unknown field "buttons"',
    ]);
    expect(problemsOf({ ...v1, objects: [v1.objects[0], { ...v1.objects[2], id: 4, buttons: ["b1"] }] })).toEqual([
      "objects[1]: id is a string of 1 to 64 characters",
    ]);
  });

  it("reports an unknown v0 tile number as an unknown tile kind", () => {
    const grid = v0.grid.map((r, i) => (i === 2 ? [7, ...r.slice(1)] : r));
    expect(problemsOf({ ...v0, grid })).toEqual(['tiles[2]: unknown tile kind "?" at column 0']);
  });

  it("leaves a malformed v0 grid for the v1 checks to report", () => {
    expect(problemsOf({ ...v0, grid: "x" })).toEqual(["tiles: a non-empty list of rows, each a string"]);
    expect(problemsOf({ ...v0, grid: [5] })).toEqual(["tiles: a non-empty list of rows, each a string"]);
  });
});
