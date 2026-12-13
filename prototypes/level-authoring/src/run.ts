// Throwaway (#63): loads the same small level from both authored forms, converts, and compiles it with
// the game's real `compileLevel`. Run: node prototypes/level-authoring/src/run.ts (from the repo root).
import { deepStrictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileLevel } from "../../../games/hurtom/core/src/level.ts";
import { convertTmj } from "./tmj.ts";

const read = (name: string): any => JSON.parse(readFileSync(new URL(`../levels/${name}`, import.meta.url), "utf8"));
const NOT_YET = ["crate", "platform"]; // object kinds the runtime format learns in #68 and #72

/** The runtime format cannot hold the future kinds yet: split them off, compile the rest. */
function compileSplit(level: any) {
  const future = level.objects.filter((o: any) => NOT_YET.includes(o.kind));
  const rest = { ...level, objects: level.objects.filter((o: any) => !NOT_YET.includes(o.kind)) };
  return { future, result: compileLevel(rest) };
}

const hand = read("small.hand.json");
console.log("1. hand-written, whole file:", compileLevel(hand));
const split = compileSplit(hand);
console.log("   split off", split.future.map((o: any) => `${o.kind} ${o.id}`), "→ ok:", split.result.ok);

const { level, problems } = convertTmj(read("small.tmj"), "small");
console.log("2. Tiled .tmj → converter problems:", problems);
const fromTmj = compileSplit(level);
console.log("   compiled ok:", fromTmj.result.ok, fromTmj.result.ok ? "" : fromTmj.result.problems);
const key = (o: any) => o.id;
const sorted = (l: any) => ({ ...l, objects: [...l.objects].sort((a: any, b: any) => key(a).localeCompare(key(b))) });
deepStrictEqual(sorted(level), sorted(hand));
console.log("   the two authored forms give the same level data (deepStrictEqual)");

// Mistakes the pipeline must name: a gate nobody opens, a button pointing at nothing.
const broken = read("small.tmj");
broken.layers[1].objects = broken.layers[1].objects.filter((o: any) => o.class !== "button");
console.log("3. no button:", compileSplit(convertTmj(broken, "small").level).result);
const bad = read("small.tmj");
bad.layers[1].objects.find((o: any) => o.class === "button").properties[0].value = 999;
console.log("4. dangling link:", convertTmj(bad, "small").problems);
