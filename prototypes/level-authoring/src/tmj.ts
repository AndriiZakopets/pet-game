// Throwaway (#63): a pure converter from a Tiled map (.tmj, JSON) to the shape of the game's runtime
// level format, plus the objects the runtime format does not know yet (crate #68, platform #72).
// It reads plain JSON: no Tiled library. Every mistake is a problem string naming the object.
type Json = Record<string, unknown>;
const isJson = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

export interface Converted {
  readonly level: Json;
  readonly problems: readonly string[];
}

const TILE_CHARS = [".", "#"]; // gid 0 = empty, gid 1 = solid (the tileset's first tile)

export function convertTmj(map: unknown, id: string): Converted {
  const problems: string[] = [];
  if (!isJson(map) || map["type"] !== "map" || map["infinite"] === true) {
    return { level: {}, problems: ["not a finite Tiled map"] };
  }
  const layers = Array.isArray(map["layers"]) ? map["layers"].filter(isJson) : [];
  const tileLayer = layers.find((l) => l["type"] === "tilelayer");
  const objectLayer = layers.find((l) => l["type"] === "objectgroup");
  if (tileLayer === undefined || objectLayer === undefined) {
    return { level: {}, problems: ["needs one tile layer and one object layer"] };
  }
  // tiles: a flat list of global tile ids, row by row.
  const width = Number(tileLayer["width"]);
  const data = Array.isArray(tileLayer["data"]) ? tileLayer["data"] : [];
  const tiles: string[] = [];
  for (let i = 0; i < data.length; i += width) {
    tiles.push(
      data
        .slice(i, i + width)
        .map((g) => TILE_CHARS[Number(g)] ?? (problems.push(`tile gid ${String(g)} is unknown`), "?"))
        .join(""),
    );
  }
  const objects = (Array.isArray(objectLayer["objects"]) ? objectLayer["objects"] : []).filter(isJson);
  const byId = new Map(objects.map((o) => [Number(o["id"]), o]));
  const name = (o: Json): string => String(o["name"] ?? `#${String(o["id"])}`);
  const prop = (o: Json, key: string): unknown =>
    (Array.isArray(o["properties"]) ? o["properties"].filter(isJson) : []).find((p) => p["name"] === key)?.["value"];
  const rect = (o: Json) => ({ x: Number(o["x"]), y: Number(o["y"]), w: Number(o["width"]), h: Number(o["height"]) });
  const point = (o: Json) => ({ x: Number(o["x"]), y: Number(o["y"]) });
  const target = (o: Json, key: string, kinds: readonly string[]): Json | undefined => {
    const t = byId.get(Number(prop(o, key)));
    if (t === undefined || !kinds.includes(String(t["class"]))) {
      problems.push(`${name(o)}: ${key} is not a link to a ${kinds.join(" or ")}`);
      return undefined;
    }
    return t;
  };

  const spawns: unknown[] = [];
  const respawns: unknown[] = [];
  let exit: unknown;
  const out: Json[] = [];
  // A button points at what it opens (one link per button); a gate or platform lists the buttons that point at it.
  const opensOf = (id: number): string[] =>
    objects.filter((b) => b["class"] === "button" && Number(prop(b, "opens")) === id).map(name);
  for (const o of objects) {
    const kind = o["class"];
    if (kind === "spawn") spawns.push(point(o));
    else if (kind === "respawn") respawns.push(point(o));
    else if (kind === "exit") exit = rect(o);
    else if (kind === "button") {
      out.push({ kind, id: name(o), ...rect(o) });
      target(o, "opens", ["gate", "platform"]);
    } else if (kind === "gate") out.push({ kind, id: name(o), ...rect(o), buttons: opensOf(Number(o["id"])) });
    else if (kind === "crate") out.push({ kind, id: name(o), ...rect(o) });
    else if (kind === "platform") {
      const line = target(o, "path", ["path"]);
      const pts = Array.isArray(line?.["polyline"]) ? line["polyline"].filter(isJson) : [];
      const path = pts.map((p) => ({ x: Number(line?.["x"]) + Number(p["x"]), y: Number(line?.["y"]) + Number(p["y"]) }));
      out.push({ kind, id: name(o), ...rect(o), buttons: opensOf(Number(o["id"])), path });
    } else if (kind !== "path") problems.push(`${name(o)}: unknown class ${JSON.stringify(kind)}`);
  }
  return {
    level: { formatVersion: 1, id, tiles, spawns, respawns, exit, objects: out },
    problems,
  };
}
