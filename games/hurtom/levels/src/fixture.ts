// Test support: the inverse of the converter. It writes the Tiled map (as the parsed `.tmj` JSON)
// that a `LevelData` would be drawn as, so the tests can round-trip the hand-written levels and
// build maps with one mistake in them. Not imported by the converter or by anything that ships.
import { LEVEL_DATA, type LevelData } from "@pet-game/hurtom-core";
import { LINK_SLOTS, TILESET_SOURCE } from "./convert.ts";

export type Json = Record<string, unknown>;

/** The Tiled version the fixtures claim to be saved by; the converter does not read it. */
export const TILED_VERSION = "1.12.2";

/** The hand-written level of the core with this id (the test levels). */
export function levelNamed(id: string): LevelData {
  const found = LEVEL_DATA.find((level) => level.id === id);
  if (found === undefined) throw new Error(`no level ${id} in the core`);
  return found;
}

/** One Tiled object, in the form a map saved by Tiled 1.10 or later holds it. */
export function tiledObject(id: number, cls: string, name: string, shape: Json, properties?: Json[]): Json {
  return {
    height: 0,
    id,
    name,
    point: false,
    rotation: 0,
    type: cls,
    visible: true,
    width: 0,
    x: 0,
    y: 0,
    ...shape,
    ...(properties === undefined ? {} : { properties }),
  };
}

/** A map from its two layers, with the header Tiled writes. */
export function tiledMap(cols: number, rows: number, data: readonly number[], objects: readonly Json[]): Json {
  return {
    compressionlevel: -1,
    height: rows,
    infinite: false,
    layers: [
      {
        data,
        height: rows,
        id: 1,
        name: "tiles",
        opacity: 1,
        type: "tilelayer",
        visible: true,
        width: cols,
        x: 0,
        y: 0,
      },
      {
        draworder: "topdown",
        id: 2,
        name: "objects",
        objects,
        opacity: 1,
        type: "objectgroup",
        visible: true,
        x: 0,
        y: 0,
      },
    ],
    nextlayerid: 3,
    nextobjectid: objects.length + 1,
    orientation: "orthogonal",
    renderorder: "right-down",
    tiledversion: TILED_VERSION,
    tileheight: 16,
    tilesets: [{ firstgid: 1, source: TILESET_SOURCE }],
    tilewidth: 16,
    type: "map",
    version: "1.10",
    width: cols,
  };
}

const point = (p: { x: number; y: number }) => ({ point: true, x: p.x, y: p.y });
const rect = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x, y: r.y, width: r.w, height: r.h });

/** The map `level` would be drawn as: spawns, respawns, the exit, then the objects in order. */
export function mapFromLevel(level: LevelData): Json {
  const names = new Map(level.objects.map((o, i) => [o.id, level.spawns.length + level.respawns.length + 2 + i]));
  const objects: Json[] = [];
  const add = (cls: string, name: string, shape: Json, properties?: Json[]) =>
    objects.push(tiledObject(objects.length + 1, cls, name, shape, properties));
  level.spawns.forEach((p, i) => add("spawn", `spawn${i}`, point(p)));
  level.respawns.forEach((p, i) => add("respawn", `respawn${i}`, point(p)));
  add("exit", "exit", rect(level.exit));
  for (const o of level.objects) {
    const links = o.kind === "gate" ? [] : o.links;
    const properties = links.map((link, i) => ({ name: LINK_SLOTS[i], type: "object", value: names.get(link) }));
    add(o.kind, o.id, rect(o), properties.length === 0 ? undefined : properties);
  }
  const data = level.tiles.flatMap((row) => row.split("").map((c) => (c === "#" ? 1 : 0)));
  return tiledMap(level.tiles[0]?.length ?? 0, level.tiles.length, data, objects);
}
