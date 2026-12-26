import { readFileSync } from "node:fs";
import { compileLevel } from "@pet-game/hurtom-core";
import { describe, expect, it } from "vitest";
import { buildLevel } from "./build.ts";
import { LINK_SLOTS, OBJECT_CLASSES, SOLID_GID, TILESET_SOURCE } from "./convert.ts";
import { levelNamed } from "./fixture.ts";

const here = (file: string) => new URL(`../${file}`, import.meta.url);
const readJson = (url: URL): any => JSON.parse(readFileSync(url, "utf8"));

describe("the Tiled project", () => {
  const project = readJson(here("hurtom-levels.tiled-project"));

  it("lists the maps folder, which holds the maps and the tileset", () => {
    expect(project.folders).toEqual(["maps"]);
  });

  it("defines one class for every object class the converter reads", () => {
    const classes: any[] = project.propertyTypes;
    expect(classes.map((c) => c.name).toSorted((a, b) => a.localeCompare(b))).toEqual(
      Object.keys(OBJECT_CLASSES).toSorted((a, b) => a.localeCompare(b)),
    );
    expect(OBJECT_CLASSES["plate"]?.properties).toBe(LINK_SLOTS);
  });

  it.each(Object.entries(OBJECT_CLASSES))(
    "defines the class %s as an object class with its link slots",
    (name, definition) => {
      const found = readJson(here("hurtom-levels.tiled-project")).propertyTypes.find((c: any) => c.name === name);
      expect(found).toMatchObject({ type: "class", useAs: ["object"] });
      expect(found.members.map((m: any) => [m.name, m.type, m.value])).toEqual(
        definition.properties.map((property) => [property, "object", 0]),
      );
    },
  );

  it("gives every class its own id and its own colour", () => {
    const classes: any[] = project.propertyTypes;
    expect(new Set(classes.map((c) => c.id)).size).toBe(classes.length);
    expect(new Set(classes.map((c) => c.color)).size).toBe(classes.length);
  });
});

describe("the formatter", () => {
  it("leaves the Tiled files and the generated level data as they are written", () => {
    const ignored: string[] = readJson(new URL("../../../../.oxfmtrc.json", import.meta.url)).ignorePatterns;
    expect(ignored).toEqual(
      expect.arrayContaining([
        "games/hurtom/levels/maps/**",
        "games/hurtom/levels/*.tiled-project",
        "games/hurtom/core/src/levels/data/**",
      ]),
    );
  });
});

describe("the turbo cache", () => {
  it("hashes the core's sources into the levels test, which reads the generated data there", () => {
    const turbo = readJson(new URL("../../../../turbo.json", import.meta.url));
    expect(turbo.tasks["@pet-game/hurtom-levels#test"].inputs).toEqual(
      expect.arrayContaining(["$TURBO_DEFAULT$", "$TURBO_ROOT$/games/hurtom/core/src/**"]),
    );
  });
});

describe("the placeholder tileset", () => {
  const tileset = readJson(new URL(`../maps/${TILESET_SOURCE}`, import.meta.url));

  it("is one 16 px tile, the solid one (gid 1), and its image is in the folder", () => {
    expect(SOLID_GID).toBe(1);
    expect(tileset).toMatchObject({ type: "tileset", tilewidth: 16, tileheight: 16, tilecount: 1, columns: 1 });
    expect(
      readFileSync(new URL(`../maps/${tileset.image}`, import.meta.url))
        .subarray(1, 4)
        .toString(),
    ).toBe("PNG");
  });
});

describe("the redrawn test level", () => {
  const testSteps = levelNamed("test-steps");
  const mapText = readFileSync(new URL("../maps/steps.tmj", import.meta.url), "utf8");

  it("converts to the hand-written test-steps level and compiles to the same Level", () => {
    const built = buildLevel(mapText, "test-steps");
    expect(built).toMatchObject({ ok: true, level: testSteps });
    expect(built.ok && compileLevel(built.level)).toEqual(compileLevel(testSteps));
  });
});
