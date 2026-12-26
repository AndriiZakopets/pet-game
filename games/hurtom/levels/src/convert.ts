/**
 * The converter from a Tiled map to the runtime level format (ADR-0019, #292). Pure: it reads the
 * parsed JSON of a `.tmj` file and returns `LevelData` or every problem it found, each naming the
 * object, layer or tile it is about. It has no dependency on Tiled and no I/O.
 *
 * What a level map is (the contributor guide is `games/hurtom/levels/README.md`):
 * - an orthogonal, finite map of 16 px tiles, as wide and as high as the level;
 * - one tile layer (CSV data) using the project's `tiles.tsj`: tile 0 is empty and tile 1 is solid;
 * - one object layer. Each object has a class from `OBJECT_CLASSES`: `spawn` and `respawn` are
 *   points (a body's top-left corner), `exit`, `plate`, `button` and `gate` are rectangles.
 *   A plate or button opens up to four gates, one per link slot (`opens`, `opens2`, ...), each an
 *   `object` property that points at a gate.
 *
 * The output is checked again by `compileLevel`, which stays the single validator of the runtime
 * format; this module only reads what the map says and refuses what it cannot read.
 */
import {
  LEVEL_FORMAT_VERSION,
  type LevelData,
  type ObjectData,
  type PointData,
  type RectData,
  TILE,
  TILE_PX,
} from "@pet-game/hurtom-core";

type Json = Readonly<Record<string, unknown>>;

const isJson = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

const isInt = (value: unknown): value is number => Number.isInteger(value);

/** The tileset file of the Tiled project; a map must use it and no other. */
export const TILESET_SOURCE = "tiles.tsj";

/** Tile ids of the project's tileset by the character `LevelData.tiles` writes: gid 1 is solid, gid 0 is empty. */
const GID_CHARS = [".", "#"] as const;
export const SOLID_GID = TILE.solid;

/**
 * How one plate or button links several gates. A Tiled property name is unique on an object and an
 * `object` property holds one id, so the class has these four slots and each holds at most one
 * gate. The slots are in the class definition in the Tiled project, so the editor lists them and
 * an author picks a gate in each; an empty slot is no link. The links follow in slot order.
 */
export const LINK_SLOTS = ["opens", "opens2", "opens3", "opens4"] as const;

type Shape = "point" | "rect";

/** The object classes: the shape each is drawn as and the properties its class defines in the project. */
export const OBJECT_CLASSES: Readonly<
  Record<string, { readonly shape: Shape; readonly properties: readonly string[] }>
> = {
  spawn: { shape: "point", properties: [] },
  respawn: { shape: "point", properties: [] },
  exit: { shape: "rect", properties: [] },
  plate: { shape: "rect", properties: LINK_SLOTS },
  button: { shape: "rect", properties: LINK_SLOTS },
  gate: { shape: "rect", properties: [] },
};

/** Tiled keeps a tile's flip and rotation in the top bits of its id: from 2^28 up (1 << 28, spelt out). */
const FLIP_FLAGS = 0x10000000;

/** The most tiles of a tile layer that are reported one by one. */
const MAX_TILE_PROBLEMS = 5;

/** The Tiled object id of each spawn point, respawn point and object of a level, by its index in `LevelData`. */
export interface TiledIds {
  readonly spawns: readonly unknown[];
  readonly respawns: readonly unknown[];
  readonly objects: readonly unknown[];
}

export type Conversion =
  | { readonly ok: true; readonly level: LevelData; readonly tiledIds: TiledIds }
  | { readonly ok: false; readonly problems: readonly string[] };

/** Fields of a Tiled object that mean it is not a plain rectangle or point (a tile, an ellipse, a path, text). */
const OTHER_SHAPES = ["gid", "ellipse", "capsule", "polygon", "polyline", "text", "template"] as const;

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** An object of the object layer, read far enough to be named in a message and linked to. */
interface Read {
  readonly raw: Json;
  readonly tiledId: unknown;
  readonly cls: string;
  readonly name: string;
  /** How a message calls it: `plate "p1" (object #4)`. */
  readonly label: string;
}

/** The class of a Tiled object: `type` since Tiled 1.10, `class` in 1.9.x. */
function classOf(raw: Json): string {
  const found = [raw["type"], raw["class"]].find((value) => typeof value === "string" && value !== "");
  return typeof found === "string" ? found : "";
}

function read(raw: Json): Read {
  const cls = classOf(raw);
  const name = typeof raw["name"] === "string" ? raw["name"] : "";
  const label = `${Object.hasOwn(OBJECT_CLASSES, cls) ? cls : "object"}${name === "" ? "" : ` ${JSON.stringify(name)}`} (object #${String(raw["id"])})`;
  return { raw, tiledId: raw["id"], cls, name, label };
}

/**
 * Converts a parsed `.tmj` map into the level `id`, or reports every problem. A map that converts
 * can still fail `compileLevel` (a gate nobody opens, two objects that overlap): run both.
 */
export function convertTiledMap(map: unknown, id: string): Conversion {
  const problems: string[] = [];
  const converted = convertMap(map, id, problems);
  return converted === undefined || problems.length > 0
    ? { ok: false, problems }
    : { ok: true, level: converted.level, tiledIds: converted.tiledIds };
}

function convertMap(
  map: unknown,
  id: string,
  problems: string[],
): { readonly level: LevelData; readonly tiledIds: TiledIds } | undefined {
  if (!isJson(map) || map["type"] !== "map") {
    problems.push("not a Tiled map (the file's type is not map)");
    return undefined;
  }
  checkHeader(map, problems);
  const layers = list(map["layers"]).filter(isJson);
  const tileLayers = layers.filter((layer) => layer["type"] === "tilelayer");
  const objectLayers = layers.filter((layer) => layer["type"] === "objectgroup");
  for (const layer of layers) {
    if (layer["type"] !== "tilelayer" && layer["type"] !== "objectgroup") {
      problems.push(
        `map: layer ${JSON.stringify(layer["name"])} is ${article(String(layer["type"]))} ${String(layer["type"])}; a level has a tile layer and an object layer only`,
      );
    }
  }
  const [tileLayer, objectLayer] = [tileLayers[0], objectLayers[0]];
  if (tileLayers.length !== 1 || objectLayers.length !== 1 || tileLayer === undefined || objectLayer === undefined) {
    problems.push(
      `map: needs one tile layer and one object layer; found ${tileLayers.length} and ${objectLayers.length}`,
    );
    return undefined;
  }
  checkLayer(tileLayer, problems);
  checkLayer(objectLayer, problems);
  const tiles = readTiles(tileLayer, map, problems);
  const objects = list(objectLayer["objects"]);
  if (!objects.every(isJson)) problems.push("objects layer: an entry is not an object");
  const placed = readObjects(objects.filter(isJson), problems);
  if (tiles === undefined) return undefined;
  const { tiledIds, ...rest } = placed;
  return { level: { formatVersion: LEVEL_FORMAT_VERSION, id, tiles, ...rest }, tiledIds };
}

/** The map's own fields: kind, size of a tile, tileset, properties. */
function checkHeader(map: Json, problems: string[]): void {
  if (map["infinite"] === true)
    problems.push("map: an infinite map; a level has a fixed size (Map Properties → uncheck Infinite)");
  if (map["orientation"] !== "orthogonal") {
    problems.push(`map: the orientation is ${JSON.stringify(map["orientation"])}; a level is orthogonal`);
  }
  if (map["tilewidth"] !== TILE_PX || map["tileheight"] !== TILE_PX) {
    problems.push(
      `map: tiles are ${String(map["tilewidth"])} x ${String(map["tileheight"])} px; a level uses ${TILE_PX} px tiles`,
    );
  }
  if (list(map["properties"]).length > 0) {
    const first = list(map["properties"]).find(isJson);
    problems.push(`map: has the map property ${JSON.stringify(first?.["name"])}; a level map has none`);
  }
  if (typeof map["class"] === "string" && map["class"] !== "") {
    problems.push(`map: has the map class ${JSON.stringify(map["class"])}; a level map has none`);
  }
  const tilesets = list(map["tilesets"]).filter(isJson);
  const only = tilesets[0];
  if (tilesets.length !== 1 || only?.["firstgid"] !== 1 || only["source"] !== TILESET_SOURCE) {
    problems.push(
      `map: the map's tileset must be the project's ${TILESET_SOURCE}, starting at gid 1 (add it only once)`,
    );
  }
}

/** A layer must sit at the map's origin, or its objects and tiles would be somewhere else than written. */
function checkLayer(layer: Json, problems: string[]): void {
  const name = JSON.stringify(layer["name"]);
  const moved = [layer["offsetx"], layer["offsety"], layer["x"], layer["y"]].some((v) => v !== undefined && v !== 0);
  if (moved) problems.push(`map: layer ${name} is offset from the map's corner; set its offset back to 0`);
  if (typeof layer["class"] === "string" && layer["class"] !== "") {
    problems.push(`map: layer ${name} has the class ${JSON.stringify(layer["class"])}; layers have none`);
  }
  const first = list(layer["properties"]).find(isJson);
  if (first !== undefined) {
    problems.push(`map: layer ${name} has the property ${JSON.stringify(first["name"])}; layers have none`);
  }
}

/** The rows of `LevelData.tiles` from the tile layer, or `undefined` after problems. */
function readTiles(layer: Json, map: Json, problems: string[]): string[] | undefined {
  const before = problems.length;
  const [cols, rows] = [map["width"], map["height"]];
  if (!isInt(cols) || !isInt(rows) || cols < 1 || rows < 1) {
    problems.push("map: width and height are a whole number of tiles");
    return undefined;
  }
  if (layer["width"] !== cols || layer["height"] !== rows) {
    problems.push(
      `tile layer: ${String(layer["width"])} x ${String(layer["height"])} tiles, the map is ${cols} x ${rows}`,
    );
  }
  const encoding = layer["encoding"];
  if ((encoding !== undefined && encoding !== "csv") || !Array.isArray(layer["data"])) {
    problems.push("tile layer: the data is not CSV (Map Properties → Tile Layer Format → CSV)");
    return undefined;
  }
  if (layer["compression"] !== undefined && layer["compression"] !== "") {
    problems.push("tile layer: the data uses compression; save it as plain CSV");
  }
  const data: unknown[] = layer["data"];
  if (data.length !== cols * rows) {
    problems.push(`tile layer: ${data.length} numbers; a ${cols} x ${rows} map has ${cols * rows}`);
    return undefined;
  }
  const result: string[] = [];
  let unknown = 0;
  for (let row = 0; row < rows; row++) {
    let line = "";
    for (let col = 0; col < cols; col++) {
      const gid = data[row * cols + col];
      const char = typeof gid === "number" ? GID_CHARS[gid] : undefined;
      if (char === undefined) {
        unknown++;
        if (unknown <= MAX_TILE_PROBLEMS) {
          const what =
            typeof gid === "number" && gid >= FLIP_FLAGS
              ? "is flipped or rotated; a level has plain tiles"
              : `is tile ${String(gid)}, which is not in the project's tileset (0 is empty, ${SOLID_GID} is solid)`;
          problems.push(`tile layer: the tile at column ${col}, row ${row} ${what}`);
        }
      }
      line += char ?? "?";
    }
    result.push(line);
  }
  if (unknown > MAX_TILE_PROBLEMS) {
    problems.push(`tile layer: and ${unknown - MAX_TILE_PROBLEMS} more tiles that are not in the project's tileset`);
  }
  return problems.length > before ? undefined : result;
}

const point = (raw: Json): PointData => ({ x: Number(raw["x"]), y: Number(raw["y"]) });
const rect = (raw: Json): RectData => ({
  x: Number(raw["x"]),
  y: Number(raw["y"]),
  w: Number(raw["width"]),
  h: Number(raw["height"]),
});

type Placed = Pick<LevelData, "spawns" | "respawns" | "exit" | "objects"> & { readonly tiledIds: TiledIds };

/** The objects of the object layer as the level's spawn points, respawn points, exit and objects. */
function readObjects(raws: readonly Json[], problems: string[]): Placed {
  const spawns: PointData[] = [];
  const respawns: PointData[] = [];
  const spawnIds: unknown[] = [];
  const respawnIds: unknown[] = [];
  const names = new Map<string, Read>();
  const exits: { readonly read: Read; readonly rect: RectData }[] = [];
  const things: { readonly read: Read; readonly rect: RectData }[] = [];
  const byId = new Map<unknown, Read>();
  for (const raw of raws) {
    const object = read(raw);
    if (byId.has(object.tiledId)) problems.push(`${object.label}: the object id is used twice`);
    byId.set(object.tiledId, object);
    const definition = OBJECT_CLASSES[object.cls];
    if (object.cls === "") problems.push(`${object.label}: has no class; set it to one of ${CLASS_NAMES}`);
    else if (definition === undefined || !Object.hasOwn(OBJECT_CLASSES, object.cls)) {
      problems.push(`${object.label}: unknown class ${JSON.stringify(object.cls)}; the classes are ${CLASS_NAMES}`);
    } else if (checkShape(object, definition.shape, problems)) {
      checkProperties(object, definition.properties, problems);
      if (definition.shape === "point") {
        (object.cls === "spawn" ? spawns : respawns).push(point(raw));
        (object.cls === "spawn" ? spawnIds : respawnIds).push(object.tiledId);
      } else if (object.cls === "exit") exits.push({ read: object, rect: rect(raw) });
      else {
        const same = names.get(object.name);
        if (object.name === "") problems.push(`${object.label}: needs a name, which becomes its id in the level`);
        else if (same !== undefined) {
          problems.push(
            `${object.label}: the name ${JSON.stringify(object.name)} is also ${same.label}'s; each name is an id and must be unique`,
          );
        } else names.set(object.name, object);
        things.push({ read: object, rect: rect(raw) });
      }
    }
  }
  if (exits.length !== 1) {
    problems.push(
      exits.length === 0
        ? "objects layer: the map has no exit; draw one rectangle of class exit"
        : `objects layer: ${exits.length} exits: ${exits.map((e) => e.read.label).join(", ")}; a level has one`,
    );
  }
  const objects = things.flatMap(({ read: object, rect: box }): ObjectData[] => {
    const id = object.name;
    if (object.cls === "gate") return [{ kind: "gate", id, ...box }];
    const links = readLinks(object, byId, problems);
    return [{ kind: object.cls === "plate" ? "plate" : "button", id, ...box, links }];
  });
  const tiledIds = { spawns: spawnIds, respawns: respawnIds, objects: things.map((thing) => thing.read.tiledId) };
  return { spawns, respawns, exit: exits[0]?.rect ?? { x: 0, y: 0, w: 0, h: 0 }, objects, tiledIds };
}

const CLASS_NAMES = Object.keys(OBJECT_CLASSES).join(", ");

/** Whether the object is the plain shape its class is drawn as, with whole-pixel numbers; adds problems if not. */
function checkShape(object: Read, shape: Shape, problems: string[]): boolean {
  const { raw, label } = object;
  const before = problems.length;
  const other = OTHER_SHAPES.find((key) => raw[key] !== undefined);
  if (other !== undefined)
    problems.push(
      `${label}: is ${other === "gid" ? "a tile image" : `a ${other}`}; draw a plain ${shape === "point" ? "point" : "rectangle"}`,
    );
  else if (shape === "point" && raw["point"] !== true)
    problems.push(`${label}: is a rectangle; a ${object.cls} is a point (Insert Point)`);
  else if (shape === "rect" && raw["point"] === true)
    problems.push(`${label}: is a point; a ${object.cls} is a rectangle`);
  if (raw["rotation"] !== undefined && raw["rotation"] !== 0)
    problems.push(`${label}: is rotated; levels have no rotation`);
  const numbers = shape === "point" ? ["x", "y"] : ["x", "y", "width", "height"];
  for (const key of numbers) {
    if (!isInt(raw[key]))
      problems.push(
        `${label}: ${key} is ${String(raw[key])}; positions and sizes are whole pixels (View → Snapping → Snap to Pixels)`,
      );
  }
  return problems.length === before;
}

/** The properties of the object against the ones its class defines. */
function checkProperties(object: Read, allowed: readonly string[], problems: string[]): void {
  for (const property of list(object.raw["properties"])) {
    const name = isJson(property) ? property["name"] : undefined;
    if (typeof name !== "string" || !allowed.includes(name)) {
      const has = allowed.length === 0 ? "no properties" : allowed.join(", ");
      problems.push(
        `${object.label}: unknown property ${JSON.stringify(name)}; ${article(object.cls)} ${object.cls} has ${has}`,
      );
    }
  }
}

const article = (word: string): string => (/^[aeiou]/.test(word) ? "an" : "a");

/**
 * The ids of the gates a plate or button opens, in slot order. Each non-empty slot is an `object`
 * property holding the Tiled id of a gate.
 */
function readLinks(object: Read, byId: ReadonlyMap<unknown, Read>, problems: string[]): string[] {
  const properties = list(object.raw["properties"]).filter(isJson);
  const links: string[] = [];
  const seen = new Map<string, string>();
  for (const slot of LINK_SLOTS) {
    const property = properties.find((p) => p["name"] === slot);
    if (property === undefined) continue;
    const value = property["value"];
    if (property["type"] !== "object") {
      problems.push(
        `${object.label}: ${slot} is ${article(String(property["type"]))} ${String(property["type"])} property; it must be an object property that points at a gate`,
      );
    } else if (!isInt(value) || value < 0) {
      problems.push(`${object.label}: ${slot} is not an object link (it holds ${JSON.stringify(value)})`);
    } else if (value !== 0) {
      const target = byId.get(value);
      if (target === undefined) {
        problems.push(`${object.label}: ${slot} points at object #${value}, which is not in the map`);
      } else if (target.cls !== "gate") {
        problems.push(`${object.label}: ${slot} points at ${target.label}; it must point at a gate`);
      } else if (seen.has(target.name)) {
        problems.push(
          `${object.label}: ${seen.get(target.name)} and ${slot} both open gate ${JSON.stringify(target.name)}`,
        );
      } else {
        seen.set(target.name, slot);
        links.push(target.name);
      }
    }
  }
  return links;
}
