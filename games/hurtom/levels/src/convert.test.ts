import { type LevelData, compileLevel } from "@pet-game/hurtom-core";
import { describe, expect, it } from "vitest";
import { type Conversion, convertTiledMap } from "./convert.ts";
import { type Json, levelNamed, mapFromLevel, tiledObject } from "./fixture.ts";

const testRoom = levelNamed("test-room");
const testSteps = levelNamed("test-steps");

/** A copy of `map` that `change` has edited; the maps are plain data, so a deep copy is cheap. */
function edited(map: Json, change: (map: any) => void): Json {
  const copy = structuredClone(map);
  change(copy);
  return copy;
}

const objectsOf = (map: any): Json[] => map.layers[1].objects;
const find = (map: any, name: string): any => objectsOf(map).find((o) => o["name"] === name);
const problemsOf = (result: Conversion): readonly string[] => (result.ok ? [] : result.problems);
const convert = (map: Json) => convertTiledMap(map, "t");

/** `testSteps` drawn in Tiled: two plates, two gates, a respawn point, 8 spawns, the exit. */
const STEPS = mapFromLevel(testSteps);

/** A level with a button, a plate that opens two gates and a button that opens four. */
const MANY: LevelData = {
  formatVersion: 2,
  id: "many",
  tiles: testRoom.tiles,
  spawns: testRoom.spawns,
  respawns: [],
  exit: testRoom.exit,
  objects: [
    { kind: "plate", id: "p", x: 100, y: 268, w: 24, h: 4, links: ["a", "b"] },
    { kind: "button", id: "b4", x: 140, y: 264, w: 8, h: 8, links: ["a", "b", "c", "d"] },
    { kind: "gate", id: "a", x: 160, y: 0, w: 16, h: 200 },
    { kind: "gate", id: "b", x: 180, y: 0, w: 16, h: 200 },
    { kind: "gate", id: "c", x: 200, y: 0, w: 16, h: 200 },
    { kind: "gate", id: "d", x: 220, y: 0, w: 16, h: 200 },
  ],
};

describe("convertTiledMap", () => {
  it.each([testRoom, testSteps, MANY])("turns the map of %s.id back into that level", (level) => {
    expect(convertTiledMap(mapFromLevel(level), level.id)).toMatchObject({ ok: true, level });
  });

  it("reads the converted level as one that compiles to the same Level as the hand-written one", () => {
    const converted = convert(STEPS);
    expect(converted.ok && compileLevel(converted.level)).toEqual(compileLevel({ ...testSteps, id: "t" }));
  });

  it("reads the class from `class` as well as `type` (Tiled 1.9 wrote `class`)", () => {
    const map = edited(STEPS, (m) => {
      for (const o of objectsOf(m)) {
        o["class"] = o["type"];
        delete o["type"];
      }
    });
    expect(convertTiledMap(map, "steps")).toMatchObject({ ok: true, level: { ...testSteps, id: "steps" } });
  });

  it("converts a level with no objects", () => {
    expect(convertTiledMap(mapFromLevel(testRoom), "test-room")).toMatchObject({ ok: true });
  });

  describe("links", () => {
    it("lists the gates in the order of the slots opens, opens2, opens3, opens4", () => {
      const result = convertTiledMap(mapFromLevel(MANY), "many");
      expect(result.ok && result.level.objects.map((o) => (o.kind === "gate" ? [] : o.links))).toEqual([
        ["a", "b"],
        ["a", "b", "c", "d"],
        [],
        [],
        [],
        [],
      ]);
    });

    it("takes the slots in order wherever they sit in the file, and skips an empty one", () => {
      const map = edited(mapFromLevel(MANY), (m) => {
        const plate = find(m, "p");
        plate.properties = [
          { name: "opens3", type: "object", value: find(m, "c").id },
          { name: "opens", type: "object", value: 0 },
          { name: "opens2", type: "object", value: find(m, "a").id },
        ];
      });
      const result = convertTiledMap(map, "many");
      expect(result.ok && result.level.objects[0]).toMatchObject({ links: ["a", "c"] });
    });

    it("names the plate and the slot of a link to an object that is not in the map", () => {
      const map = edited(STEPS, (m) => {
        find(m, "p1").properties = [{ name: "opens", type: "object", value: 99 }];
      });
      expect(problemsOf(convert(map))).toEqual([
        'plate "p1" (object #' + find(map, "p1").id + "): opens points at object #99, which is not in the map",
      ]);
    });

    it("names a link to something that is not a gate", () => {
      const map = edited(STEPS, (m) => {
        find(m, "p1").properties = [{ name: "opens", type: "object", value: find(m, "p2").id }];
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining('opens points at plate "p2"')]);
    });

    it("names two slots that open the same gate", () => {
      const map = edited(STEPS, (m) => {
        const gate = find(m, "g1").id;
        find(m, "p1").properties = [
          { name: "opens", type: "object", value: gate },
          { name: "opens2", type: "object", value: gate },
        ];
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining('opens and opens2 both open gate "g1"')]);
    });

    it("refuses a link that is not a whole object id", () => {
      for (const value of [-1, 1.5, "g1", null]) {
        const map = edited(STEPS, (m) => {
          find(m, "p1").properties = [{ name: "opens", type: "object", value }];
        });
        expect(problemsOf(convert(map))).toEqual([expect.stringContaining("opens is not an object link")]);
      }
    });

    it("refuses a link slot that is not an object property", () => {
      const map = edited(STEPS, (m) => {
        find(m, "p1").properties = [{ name: "opens", type: "int", value: 3 }];
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining("opens is an int property")]);
    });

    it("leaves a plate that opens nothing and a gate nobody opens to compileLevel", () => {
      const map = edited(STEPS, (m) => {
        delete find(m, "p1").properties;
      });
      const result = convert(map);
      expect(result.ok && compileLevel(result.level)).toMatchObject({
        ok: false,
        problems: expect.arrayContaining([
          expect.stringContaining("p1): links nothing"),
          expect.stringContaining("g1): no plate or button links this gate"),
        ]),
      });
    });
  });

  describe("objects", () => {
    it("names an object of an unknown class and lists the known ones", () => {
      const map = edited(STEPS, (m) => {
        find(m, "respawn0").type = "door";
      });
      expect(problemsOf(convert(map))).toEqual([
        `object "respawn0" (object #${find(map, "respawn0").id}): unknown class "door"; the classes are spawn, respawn, exit, plate, button, gate`,
      ]);
    });

    it("names an object with no class", () => {
      const map = edited(STEPS, (m) => {
        find(m, "respawn0").type = "";
      });
      expect(problemsOf(convert(map))).toEqual([
        `object "respawn0" (object #${find(map, "respawn0").id}): has no class; set it to one of spawn, respawn, exit, plate, button, gate`,
      ]);
    });

    it("refuses an object that is not an object", () => {
      const map = edited(STEPS, (m) => m.layers[1].objects.push(7));
      expect(problemsOf(convert(map))).toEqual(["objects layer: an entry is not an object"]);
    });

    it.each([
      ["a plate", "p1", "opens5"],
      ["a gate", "g1", "opens"],
      ["a spawn", "spawn0", "seat"],
      ["the exit", "exit", "opens"],
    ])("refuses an unknown property on %s", (_, name, property) => {
      const map = edited(STEPS, (m) => {
        const o = find(m, name);
        o.properties = [...(o.properties ?? []), { name: property, type: "object", value: 0 }];
      });
      const problems = problemsOf(convert(map));
      expect(problems).toEqual([expect.stringContaining(`unknown property "${property}"`)]);
      expect(problems[0]).toContain(`"${name}"`);
    });

    it("lists the properties of a class that has some in an unknown-property message", () => {
      const map = edited(STEPS, (m) => {
        find(m, "p1").properties.push({ name: "speed", type: "int", value: 1 });
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining("a plate has opens, opens2, opens3, opens4")]);
    });

    it("refuses a gate, a plate or a button with no name, which would be its id", () => {
      const map = edited(STEPS, (m) => {
        find(m, "g1").name = "";
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining("needs a name, which becomes its id")]);
    });

    it("names two objects with one name, which would be one id", () => {
      const map = edited(STEPS, (m) => {
        find(m, "g2").name = "g1";
      });
      const [g1, g2] = [12, 14]; // the Tiled ids of the two gates
      expect(problemsOf(convert(map))).toEqual([
        `gate "g1" (object #${g2}): the name "g1" is also gate "g1" (object #${g1})'s; each name is an id and must be unique`,
      ]);
    });

    it.each([
      ["a fractional x", { x: 24.5 }],
      ["a fractional height", { height: 4.25 }],
      ["a rotation", { rotation: 90 }],
      ["a tile image (gid)", { gid: 1 }],
      ["an ellipse", { ellipse: true }],
      ["a polygon", { polygon: [{ x: 0, y: 0 }] }],
      ["a polyline", { polyline: [{ x: 0, y: 0 }] }],
      ["text", { text: { text: "hi" } }],
      ["a template", { template: "plate.tx" }],
      ["a point", { point: true }],
    ])("refuses a rectangle with %s", (_, change) => {
      const map = edited(STEPS, (m) => {
        Object.assign(find(m, "p1"), change);
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining('plate "p1"')]);
    });

    it.each([
      ["a rectangle", { point: false, width: 8, height: 8 }],
      ["a fractional position", { y: 248.5 }],
      ["a rotation", { rotation: 45 }],
    ])("refuses a spawn that is %s instead of a point on the whole pixel", (_, change) => {
      const map = edited(STEPS, (m) => {
        Object.assign(find(m, "spawn3"), change);
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining('spawn "spawn3"')]);
    });

    it("refuses a map with no exit and one with two", () => {
      const none = edited(STEPS, (m) => {
        m.layers[1].objects = objectsOf(m).filter((o) => o["type"] !== "exit");
      });
      expect(problemsOf(convert(none))).toEqual([
        "objects layer: the map has no exit; draw one rectangle of class exit",
      ]);
      const two = edited(STEPS, (m) => {
        objectsOf(m).push(tiledObject(500, "exit", "exit2", { x: 0, y: 0, width: 16, height: 16 }));
      });
      expect(problemsOf(convert(two))).toEqual([
        expect.stringContaining('2 exits: exit "exit" (object #10), exit "exit2" (object #500)'),
      ]);
      const three = edited(two, (m) => {
        objectsOf(m).push(tiledObject(501, "exit", "exit3", { x: 0, y: 0, width: 16, height: 16 }));
      });
      expect(problemsOf(convert(three))).toEqual([expect.stringContaining("3 exits:")]);
    });

    it("names an object by its Tiled id when it has no name", () => {
      const map = edited(STEPS, (m) => {
        const spawn = find(m, "spawn0");
        spawn.name = "";
        spawn.x = 1.5;
      });
      expect(problemsOf(convert(map))).toEqual([
        expect.stringContaining(`spawn (object #${String(objectsOf(map)[0]?.["id"])}): x is 1.5`),
      ]);
    });

    it("tells where to turn snapping on when a position is not whole pixels", () => {
      const map = edited(STEPS, (m) => {
        find(m, "p1").x = 560.5;
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining("View → Snapping → Snap to Pixels")]);
    });

    it("gives the Tiled object id of every spawn point, respawn point and object, by index", () => {
      const result = convert(STEPS);
      expect(result.ok && result.tiledIds).toEqual({
        spawns: [1, 2, 3, 4, 5, 6, 7, 8],
        respawns: [9],
        objects: [11, 12, 13, 14],
      });
    });

    it("refuses a repeated Tiled object id", () => {
      const map = edited(STEPS, (m) => {
        find(m, "spawn1").id = find(m, "spawn0").id;
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining("object id")]);
    });
  });

  describe("tiles", () => {
    it("writes # for the solid tile and . for none", () => {
      const result = convert(STEPS);
      expect(result.ok && result.level.tiles).toEqual(testSteps.tiles);
    });

    it("names the position of a tile that is not in the project's tileset", () => {
      const map = edited(STEPS, (m) => {
        m.layers[0].data[2 * 48 + 5] = 2;
      });
      expect(problemsOf(convert(map))).toEqual([
        "tile layer: the tile at column 5, row 2 is tile 2, which is not in the project's tileset (0 is empty, 1 is solid)",
      ]);
    });

    it.each([0x80000001, 0x40000001, 0x20000001, 0x10000001])(
      "says a flipped or rotated tile (%i) is that, not a number",
      (gid) => {
        const map = edited(STEPS, (m) => {
          m.layers[0].data[0] = gid;
        });
        expect(problemsOf(convert(map))).toEqual([
          "tile layer: the tile at column 0, row 0 is flipped or rotated; a level has plain tiles",
        ]);
      },
    );

    it("reports the first few unknown tiles and counts the rest", () => {
      const map = edited(STEPS, (m) => {
        m.layers[0].data.fill(3);
      });
      const problems = problemsOf(convert(map));
      expect(problems).toHaveLength(6);
      expect(problems[5]).toBe("tile layer: and 859 more tiles that are not in the project's tileset");
    });

    it("refuses a tile layer whose data is not csv", () => {
      const map = edited(STEPS, (m) => {
        m.layers[0].encoding = "base64";
        m.layers[0].data = "AAAA";
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining("Tile Layer Format")]);
    });

    it("refuses compressed data and data of the wrong length", () => {
      const compressed = edited(STEPS, (m) => {
        m.layers[0].compression = "zlib";
      });
      expect(problemsOf(convert(compressed))).toEqual([expect.stringContaining("compression")]);
      const short = edited(STEPS, (m) => {
        m.layers[0].data.pop();
      });
      expect(problemsOf(convert(short))).toEqual([expect.stringContaining("863 numbers")]);
    });

    it("refuses a tile layer of another size than the map", () => {
      const map = edited(STEPS, (m) => {
        m.layers[0].width = 47;
      });
      expect(problemsOf(convert(map))).toEqual([
        expect.stringContaining("tile layer: 47 x 18 tiles, the map is 48 x 18"),
      ]);
    });
  });

  describe("the map", () => {
    it.each([
      ["a string", "map"],
      ["a null", null],
      ["an array", []],
      ["another file type", { type: "tileset" }],
    ])("refuses %s", (_, value) => {
      expect(problemsOf(convertTiledMap(value, "t"))).toEqual(["not a Tiled map (the file's type is not map)"]);
    });

    it.each([
      ["an infinite map", { infinite: true }, "infinite"],
      ["an isometric map", { orientation: "isometric" }, "orthogonal"],
      ["tiles of 32 px", { tilewidth: 32, tileheight: 32 }, "16 px"],
      ["tiles that are not square", { tileheight: 8 }, "16 px"],
      ["a map property", { properties: [{ name: "difficulty", type: "int", value: 3 }] }, 'map property "difficulty"'],
      ["a map class", { class: "level" }, "map class"],
    ])("refuses %s", (_, change, text) => {
      const problems = problemsOf(convert({ ...STEPS, ...change }));
      expect(problems).toEqual([expect.stringContaining(text)]);
    });

    it("accepts a map with no properties list and an empty one", () => {
      expect(convert({ ...STEPS, properties: [], class: "" })).toMatchObject({ ok: true });
    });

    it("needs exactly one tile layer and one object layer", () => {
      const noTiles = edited(STEPS, (m) => m.layers.shift());
      expect(problemsOf(convert(noTiles))).toEqual(["map: needs one tile layer and one object layer; found 0 and 1"]);
      const twoObjects = edited(STEPS, (m) => m.layers.push({ ...m.layers[1], id: 9, name: "more" }));
      expect(problemsOf(convert(twoObjects))).toEqual([
        "map: needs one tile layer and one object layer; found 1 and 2",
      ]);
      const noLayers = edited(STEPS, (m) => {
        delete m.layers;
      });
      expect(problemsOf(convert(noLayers))).toEqual(["map: needs one tile layer and one object layer; found 0 and 0"]);
    });

    it("names a layer of another kind", () => {
      const map = edited(STEPS, (m) => m.layers.push({ id: 9, name: "backdrop", type: "imagelayer" }));
      expect(problemsOf(convert(map))).toEqual([
        'map: layer "backdrop" is an imagelayer; a level has a tile layer and an object layer only',
      ]);
    });

    it("refuses a layer that is moved, because its objects would no longer sit where they are written", () => {
      const map = edited(STEPS, (m) => {
        m.layers[1].offsetx = 16;
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining('layer "objects" is offset')]);
      const tiles = edited(STEPS, (m) => {
        m.layers[0].offsety = -4;
      });
      expect(problemsOf(convert(tiles))).toEqual([expect.stringContaining('layer "tiles" is offset')]);
    });

    it("refuses a layer class", () => {
      const map = edited(STEPS, (m) => {
        m.layers[1].class = "walls";
      });
      expect(problemsOf(convert(map))).toEqual(['map: layer "objects" has the class "walls"; layers have none']);
    });

    it("refuses a layer property", () => {
      const map = edited(STEPS, (m) => {
        m.layers[0].properties = [{ name: "a", type: "int", value: 1 }];
      });
      expect(problemsOf(convert(map))).toEqual([expect.stringContaining('layer "tiles" has the property "a"')]);
    });

    it.each([
      ["none", []],
      ["an embedded one", [{ firstgid: 1, name: "own", tilewidth: 16, tileheight: 16 }]],
      ["one that starts at 5", [{ firstgid: 5, source: "tiles.tsj" }]],
      ["another file", [{ firstgid: 1, source: "other.tsj" }]],
      [
        "two",
        [
          { firstgid: 1, source: "tiles.tsj" },
          { firstgid: 2, source: "tiles.tsj" },
        ],
      ],
    ])("refuses tilesets that are %s", (_, tilesets) => {
      expect(problemsOf(convert({ ...STEPS, tilesets }))).toEqual([
        expect.stringContaining("the map's tileset must be the project's tiles.tsj, starting at gid 1"),
      ]);
    });

    it("reports several mistakes at once", () => {
      const map = edited(STEPS, (m) => {
        find(m, "respawn0").type = "door";
        find(m, "p2").properties = [{ name: "opens", type: "object", value: 99 }];
        m.layers[0].data[0] = 7;
      });
      expect(problemsOf(convert(map))).toHaveLength(3);
    });
  });
});
