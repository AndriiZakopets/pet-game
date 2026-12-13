// Throwaway (#63): writes levels/small.tmj from levels/small.hand.json, laid out the way the Tiled
// map format documents it (version 1.10 schema, "class" on objects, object-reference properties).
// A real authoring session would draw this in the Tiled GUI; see the README for what that was not.
import { readFileSync, writeFileSync } from "node:fs";

const hand = JSON.parse(readFileSync(new URL("../levels/small.hand.json", import.meta.url), "utf8"));
const data: number[] = hand.tiles.flatMap((row: string) => [...row].map((c) => (c === "#" ? 1 : 0)));
let next = 1;
const objs: Record<string, unknown>[] = [];
const base = (cls: string, name: string, extra: Record<string, unknown>) => ({
  class: cls, height: 0, id: next++, name, point: false, rotation: 0, visible: true, width: 0, x: 0, y: 0, ...extra,
});
const ids = new Map<string, number>();
const add = (cls: string, name: string, extra: Record<string, unknown>) => {
  const o = base(cls, name, extra);
  ids.set(name, o.id);
  objs.push(o);
  return o;
};
hand.spawns.forEach((p: any, i: number) => add("spawn", `spawn${i}`, { point: true, x: p.x, y: p.y }));
add("exit", "exit", { x: hand.exit.x, y: hand.exit.y, width: hand.exit.w, height: hand.exit.h });
const rect = (o: any) => ({ x: o.x, y: o.y, width: o.w, height: o.h });
for (const o of hand.objects) if (o.kind !== "button") add(o.kind, o.id, rect(o));
const lift = hand.objects.find((o: any) => o.kind === "platform");
const path = add("path", "lift-path", {
  x: lift.path[0].x, y: lift.path[0].y,
  polyline: lift.path.map((p: any) => ({ x: p.x - lift.path[0].x, y: p.y - lift.path[0].y })),
});
objs.find((o) => o.name === "lift")!.properties = [{ name: "path", type: "object", value: path.id }];
// Each button opens one target (an "object" property holds one id), so a level where one button opens two
// things needs two buttons; a gate with two buttons has two buttons pointing at it.
const opens = (t: any, o: any) => ({ ...rect(o), properties: [{ name: "opens", type: "object", value: ids.get(t) }] });
for (const o of hand.objects.filter((o: any) => o.kind === "button")) {
  const target = hand.objects.find((t: any) => t.buttons?.includes(o.id)).id;
  add("button", o.id, opens(target, o));
}
const map = {
  compressionlevel: -1, height: 18, infinite: false,
  layers: [
    { data, height: 18, id: 1, name: "tiles", opacity: 1, type: "tilelayer", visible: true, width: 32, x: 0, y: 0 },
    { draworder: "topdown", id: 2, name: "objects", objects: objs, opacity: 1, type: "objectgroup", visible: true, x: 0, y: 0 },
  ],
  nextlayerid: 3, nextobjectid: next, orientation: "orthogonal", renderorder: "right-down",
  tiledversion: "1.11.2", tileheight: 16, tilesets: [{ firstgid: 1, source: "tiles.tsj" }], tilewidth: 16,
  type: "map", version: "1.10", width: 32,
};
// Tiled's writer indents 4 spaces and wraps a tile layer's `data` once per map row
// (src/plugins/json/qjsonparser/json.cpp, setAutoFormattingWrapArrayCount(map width)).
const rows = hand.tiles.map((_: string, r: number) => "                " + data.slice(r * 32, r * 32 + 32).join(",")).join(",\n");
const text = JSON.stringify({ ...map, layers: [{ ...map.layers[0], data: ["@@"] }, map.layers[1]] }, null, 4);
writeFileSync(new URL("../levels/small.tmj", import.meta.url), text.replace(/\[\s*"@@"\s*\]/, "[\n" + rows + "\n            ]") + "\n");
