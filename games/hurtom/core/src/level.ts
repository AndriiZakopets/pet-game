/**
 * The runtime level format and its compiler (#65). Pure.
 *
 * A level arrives as `LevelData`: plain JSON-shaped data, versioned by `formatVersion`. However it
 * was authored (drawn in Tiled and converted, ADR-0019; test fixtures are hand-written), its converter emits this format. `compileLevel` takes it as `unknown`,
 * migrates an older version, checks every field and rule below and returns either the compiled
 * `Level` (positions in `Fx`, tiles as a flat grid) or every problem it found, each naming its field.
 * It checks the data itself, as `decodeReplay` does, so the core needs no schema library.
 *
 * Coordinates are integer pixels, y down, with (0, 0) at the level's top-left corner. Points are a
 * body's top-left corner. The level is `tiles` rows high (exactly the view, `VIEW_ROWS`) and as wide
 * as its rows; its sides and top are walls, its bottom is open (a body that falls out respawns, #73).
 */
import { fx } from "./fixed.ts";
import {
  BODY_PX,
  type Box,
  MAX_COLS,
  MAX_SEATS,
  type Point,
  TILE_PX,
  VIEW_COLS,
  VIEW_ROWS,
  VIEW_WIDTH_PX,
} from "./world.ts";

/** The `formatVersion` this build writes; `compileLevel` also reads every older one. */
export const LEVEL_FORMAT_VERSION = 1;

/** Tile kinds. One-way platforms are left to #278 (design.md → After the MVP). */
export const TILE = { empty: 0, solid: 1 } as const;
export type TileKind = (typeof TILE)[keyof typeof TILE];

/** How `LevelData.tiles` spells each tile kind. */
export const TILE_CHARS: Readonly<Record<string, TileKind>> = { ".": TILE.empty, "#": TILE.solid };

/** The longest level or object id. */
export const MAX_ID = 64;

export interface PointData {
  readonly x: number;
  readonly y: number;
}

export interface RectData {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A button: held while a player stands on it (behaviour in #70). */
export interface ButtonData extends RectData {
  readonly kind: "button";
  readonly id: string;
}

/** A gate: a solid body, open while any of its linked buttons is held (behaviour in #70). */
export interface GateData extends RectData {
  readonly kind: "gate";
  readonly id: string;
  /** Ids of the buttons that open it; at least one. */
  readonly buttons: readonly string[];
}

export type ObjectData = ButtonData | GateData;

/** A level as data, `formatVersion` 1. */
export interface LevelData {
  readonly formatVersion: typeof LEVEL_FORMAT_VERSION;
  readonly id: string;
  /** Rows top to bottom, one character per tile (`TILE_CHARS`); every row as long as the first. */
  readonly tiles: readonly string[];
  /** Exactly `MAX_SEATS` spawn points; seat `i` starts at `spawns[i]`. They double as respawn points. */
  readonly spawns: readonly PointData[];
  /** More respawn points (design.md → Falling out, respawn and restart). */
  readonly respawns: readonly PointData[];
  readonly exit: RectData;
  readonly objects: readonly ObjectData[];
}

/**
 * `formatVersion` 0, the first draft layout: tiles as rows of numbers (0 empty, 1 solid) and no
 * extra respawn points. Kept so the migration path has a version to migrate from.
 */
export interface LevelDataV0 {
  readonly formatVersion: 0;
  readonly id: string;
  readonly grid: readonly (readonly number[])[];
  readonly spawns: readonly PointData[];
  readonly exit: RectData;
  readonly objects: readonly ObjectData[];
}

export interface Button {
  readonly kind: "button";
  readonly id: string;
  readonly box: Box;
}

export interface Gate {
  readonly kind: "gate";
  readonly id: string;
  readonly box: Box;
  readonly buttons: readonly string[];
}

export type LevelObject = Button | Gate;

/** A compiled level: what the simulation runs on. */
export interface Level {
  readonly id: string;
  readonly cols: number;
  readonly rows: number;
  /** `tiles[row * cols + col]`. */
  readonly tiles: readonly TileKind[];
  readonly spawns: readonly Point[];
  /** The spawn points, then the extra respawn points. */
  readonly respawns: readonly Point[];
  readonly exit: Box;
  readonly objects: readonly LevelObject[];
}

export type CompileResult =
  | { readonly ok: true; readonly level: Level }
  | { readonly ok: false; readonly problems: readonly string[] };

type Fields = Readonly<Record<string, unknown>>;

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const V0_CHARS = [".", "#"];

/**
 * `formatVersion` 0 → 1: number rows become strings (an unknown number becomes `?`, which the v1
 * check reports as an unknown tile kind) and `respawns` starts empty. Every other field passes
 * through unchanged, so the v1 checks report one they do not know.
 */
export function migrateV0(v0: object): Fields {
  const grid: unknown = Reflect.get(v0, "grid");
  const rest = Object.fromEntries(Object.entries(v0).filter(([key]) => key !== "grid"));
  const tiles = Array.isArray(grid)
    ? grid.map((row: unknown) =>
        Array.isArray(row) ? row.map((n: unknown) => V0_CHARS[Number(n)] ?? "?").join("") : row,
      )
    : grid;
  return { ...rest, formatVersion: 1, tiles, respawns: [] };
}

/** Migrations by the version they read; each returns the next version. */
const MIGRATIONS: Readonly<Record<number, (data: object) => Fields>> = { 0: migrateV0 };

/** Brings level data of any known older `formatVersion` to the current one; a problem string if it cannot. */
export function migrateLevel(data: object): object | string {
  let current = data;
  for (;;) {
    const version: unknown = Reflect.get(current, "formatVersion");
    if (version === LEVEL_FORMAT_VERSION) return current;
    const migrate = typeof version === "number" ? MIGRATIONS[version] : undefined;
    if (migrate === undefined) {
      return `formatVersion: ${JSON.stringify(version)} is not a known version (0 to ${LEVEL_FORMAT_VERSION})`;
    }
    current = migrate(current);
  }
}

// --- Structure: the fields and their types -------------------------------------------------------

const isInt = (value: unknown): value is number => Number.isInteger(value);

/** Reports each field of `value` that is not in `known`, so a misspelt field never passes silently. */
function checkKnownKeys(value: object, known: readonly string[], path: string, problems: string[]): void {
  for (const key of Object.keys(value)) {
    if (!known.includes(key)) problems.push(`${path}unknown field ${JSON.stringify(key)}`);
  }
}

const LEVEL_KEYS = ["formatVersion", "id", "tiles", "spawns", "respawns", "exit", "objects"];
const POINT_KEYS = ["x", "y"];
const RECT_KEYS = ["x", "y", "w", "h"];
const OBJECT_KEYS: Readonly<Record<ObjectData["kind"], readonly string[]>> = {
  button: ["kind", "id", ...RECT_KEYS],
  gate: ["kind", "id", ...RECT_KEYS, "buttons"],
};
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_ID;

function checkPoint(value: unknown, path: string, problems: string[]): PointData | undefined {
  if (!isFields(value) || !isInt(value["x"]) || !isInt(value["y"])) {
    problems.push(`${path}: a point is { x, y } in whole pixels`);
    return undefined;
  }
  checkKnownKeys(value, POINT_KEYS, `${path}: `, problems);
  return { x: value["x"], y: value["y"] };
}

function checkRect(value: unknown, path: string, problems: string[]): RectData | undefined {
  if (!isFields(value) || !["x", "y", "w", "h"].every((k) => isInt(value[k]))) {
    problems.push(`${path}: a rectangle is { x, y, w, h } in whole pixels`);
    return undefined;
  }
  const rect = { x: Number(value["x"]), y: Number(value["y"]), w: Number(value["w"]), h: Number(value["h"]) };
  if (rect.w < 1 || rect.h < 1) {
    problems.push(`${path}: a rectangle is at least 1 px wide and high`);
    return undefined;
  }
  return rect;
}

function checkList<T>(
  value: unknown,
  path: string,
  problems: string[],
  item: (v: unknown, p: string) => T | undefined,
): T[] {
  if (!Array.isArray(value)) {
    problems.push(`${path}: a list`);
    return [];
  }
  const items: T[] = [];
  value.forEach((v: unknown, i) => {
    const checked = item(v, `${path}[${i}]`);
    if (checked !== undefined) items.push(checked);
  });
  return items;
}

function checkObject(value: unknown, path: string, problems: string[]): ObjectData | undefined {
  if (!isFields(value)) {
    problems.push(`${path}: an object is { kind, id, x, y, w, h }`);
    return undefined;
  }
  const { kind, id, buttons } = value;
  if (kind !== "button" && kind !== "gate") {
    problems.push(`${path}: unknown object kind ${JSON.stringify(kind)}`);
    return undefined;
  }
  if (!isId(id)) {
    problems.push(`${path}: id is a string of 1 to ${MAX_ID} characters`);
    return undefined;
  }
  checkKnownKeys(value, OBJECT_KEYS[kind], `${path}: `, problems);
  const rect = checkRect(value, path, problems);
  if (rect === undefined) return undefined;
  if (kind === "button") return { kind, id, ...rect };
  if (!Array.isArray(buttons) || buttons.length === 0 || !buttons.every(isId)) {
    problems.push(`${path}: a gate links a non-empty list of button ids`);
    return undefined;
  }
  return { kind, id, buttons: [...buttons], ...rect };
}

/** Reads the current version's fields; `undefined` after adding problems if any is malformed. */
function checkFields(data: object, problems: string[]): LevelData | undefined {
  const before = problems.length;
  const [id, tiles, spawns, respawns, exit, objects] = ["id", "tiles", "spawns", "respawns", "exit", "objects"].map(
    (key): unknown => Reflect.get(data, key),
  );
  checkKnownKeys(data, LEVEL_KEYS, "", problems);
  if (!isId(id)) problems.push(`id: a string of 1 to ${MAX_ID} characters`);
  if (!Array.isArray(tiles) || tiles.length === 0 || !tiles.every((row) => typeof row === "string")) {
    problems.push("tiles: a non-empty list of rows, each a string");
  }
  const spawnList = checkList(spawns, "spawns", problems, (v, p) => checkPoint(v, p, problems));
  const respawnList = checkList(respawns, "respawns", problems, (v, p) => checkPoint(v, p, problems));
  let exitRect: RectData | undefined;
  if (exit === undefined) problems.push("exit: no exit zone");
  else {
    exitRect = checkRect(exit, "exit", problems);
    if (isFields(exit)) checkKnownKeys(exit, RECT_KEYS, "exit: ", problems);
  }
  const objectList = checkList(objects, "objects", problems, (v, p) => checkObject(v, p, problems));
  if (problems.length > before || !isId(id) || !Array.isArray(tiles) || exitRect === undefined) return undefined;
  return {
    formatVersion: LEVEL_FORMAT_VERSION,
    id,
    tiles: tiles.map(String),
    spawns: spawnList,
    respawns: respawnList,
    exit: exitRect,
    objects: objectList,
  };
}

// --- Rules: what makes a well-formed level ---------------------------------------------------------

interface Grid {
  readonly cols: number;
  readonly rows: number;
  readonly tiles: readonly TileKind[];
}

function checkGrid(rows: readonly string[], problems: string[]): Grid | undefined {
  const before = problems.length;
  const cols = rows[0]?.length ?? 0;
  if (rows.length !== VIEW_ROWS) {
    problems.push(`tiles: ${rows.length} rows; a level is ${VIEW_ROWS} rows high, as the view`);
  }
  if (cols < VIEW_COLS || cols > MAX_COLS) {
    problems.push(`tiles: ${cols} columns; a level is ${VIEW_COLS} to ${MAX_COLS} columns wide`);
  }
  const tiles: TileKind[] = [];
  rows.forEach((row, r) => {
    if (row.length !== cols) problems.push(`tiles[${r}]: ${row.length} columns, the first row has ${cols}`);
    // By UTF-16 code unit, as `length` counts: a character outside the BMP is two unknown tiles.
    for (let c = 0; c < row.length; c++) {
      const char = row.charAt(c);
      const kind = TILE_CHARS[char];
      if (kind === undefined) problems.push(`tiles[${r}]: unknown tile kind ${JSON.stringify(char)} at column ${c}`);
      else tiles.push(kind);
    }
  });
  return problems.length > before ? undefined : { cols, rows: rows.length, tiles };
}

const overlaps = (a: RectData, b: RectData): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const bodyAt = (p: PointData): RectData => ({ x: p.x, y: p.y, w: BODY_PX, h: BODY_PX });

const inside = (grid: Grid, r: RectData): boolean =>
  r.x >= 0 && r.y >= 0 && r.x + r.w <= grid.cols * TILE_PX && r.y + r.h <= grid.rows * TILE_PX;

/** Whether a rectangle that is inside the level covers part of a solid tile. */
function onSolid(grid: Grid, r: RectData): boolean {
  for (let row = Math.floor(r.y / TILE_PX); row <= Math.floor((r.y + r.h - 1) / TILE_PX); row++) {
    for (let col = Math.floor(r.x / TILE_PX); col <= Math.floor((r.x + r.w - 1) / TILE_PX); col++) {
      if (grid.tiles[row * grid.cols + col] === TILE.solid) return true;
    }
  }
  return false;
}

/** Checks a rectangle that must lie inside the level and off solid tiles. */
function checkPlaced(grid: Grid, r: RectData, path: string, problems: string[]): void {
  if (!inside(grid, r)) problems.push(`${path}: outside the level`);
  else if (onSolid(grid, r)) problems.push(`${path}: overlaps a solid tile`);
}

/**
 * Design.md → Falling out: at every camera position some respawn point is inside the view. The
 * camera's left edge runs from 0 to the level width minus the view; a point is in view for the
 * closed range of camera positions where the whole body is, so the ranges must leave no gap.
 */
function checkRespawnCover(grid: Grid, points: readonly PointData[], problems: string[]): void {
  const last = grid.cols * TILE_PX - VIEW_WIDTH_PX;
  const ranges = points
    .map((p) => [Math.max(0, p.x + BODY_PX - VIEW_WIDTH_PX), Math.min(last, p.x)] as const)
    .filter(([lo, hi]) => lo <= hi)
    .toSorted((a, b) => a[0] - b[0]);
  // `reach`: camera positions 0..reach have a respawn point in view (none yet: `null`).
  let reach: number | null = null;
  let gapEnd = last;
  for (const [lo, hi] of ranges) {
    if (lo > (reach ?? 0)) {
      gapEnd = lo;
      break;
    }
    reach = Math.max(reach ?? 0, hi);
  }
  if (reach === null || reach < last) {
    const from = reach ?? 0;
    problems.push(
      `respawns: no respawn point in view while the camera's left edge is between ${from} and ${gapEnd} px`,
    );
  }
}

function checkObjects(grid: Grid, objects: readonly ObjectData[], problems: string[]): void {
  const byId = new Map<string, ObjectData>();
  objects.forEach((object, i) => {
    const path = `objects[${i}] (${object.id})`;
    if (byId.has(object.id)) problems.push(`${path}: id is used twice`);
    byId.set(object.id, object);
    checkPlaced(grid, object, path, problems);
    objects.slice(0, i).forEach((other, j) => {
      if (overlaps(object, other)) problems.push(`${path}: overlaps objects[${j}] (${other.id})`);
    });
  });
  objects.forEach((object, i) => {
    if (object.kind !== "gate") return;
    for (const link of object.buttons) {
      const target = byId.get(link);
      if (target?.kind !== "button") {
        problems.push(`objects[${i}] (${object.id}): links ${JSON.stringify(link)}, which is not a button`);
      }
    }
  });
}

function checkLevel(data: LevelData, grid: Grid, problems: string[]): void {
  if (data.spawns.length !== MAX_SEATS) {
    const has = data.spawns.length === 0 ? "no spawn points" : `${data.spawns.length} spawn points`;
    problems.push(`spawns: ${has}; a level has ${MAX_SEATS}, one per seat`);
  }
  const gates = data.objects.filter((o) => o.kind === "gate");
  const placePoint = (p: PointData, path: string): void => {
    const body = bodyAt(p);
    checkPlaced(grid, body, path, problems);
    const gate = gates.find((g) => overlaps(body, g));
    if (gate !== undefined) problems.push(`${path}: overlaps gate ${gate.id}`);
  };
  data.spawns.forEach((p, i) => {
    placePoint(p, `spawns[${i}]`);
    data.spawns.slice(0, i).forEach((q, j) => {
      if (overlaps(bodyAt(p), bodyAt(q))) problems.push(`spawns[${i}]: overlaps spawns[${j}]`);
    });
  });
  // Players cannot leave the camera's view (design.md → Camera), so every seat starts inside one.
  const xs = data.spawns.map((p) => p.x);
  const spread = Math.max(...xs) + BODY_PX - Math.min(...xs);
  if (spread > VIEW_WIDTH_PX) {
    problems.push(
      `spawns: ${spread} px from the leftmost body's left edge to the rightmost's right edge; they fit in one view (${VIEW_WIDTH_PX} px)`,
    );
  }
  data.respawns.forEach((p, i) => placePoint(p, `respawns[${i}]`));
  if (!inside(grid, data.exit)) problems.push("exit: outside the level");
  checkObjects(grid, data.objects, problems);
  checkRespawnCover(grid, [...data.spawns, ...data.respawns], problems);
}

// --- Compile ------------------------------------------------------------------------------------------

const toPoint = (p: PointData): Point => ({ x: fx(p.x), y: fx(p.y) });
const toBox = (r: RectData): Box => ({ x: fx(r.x), y: fx(r.y), w: fx(r.w), h: fx(r.h) });

/** Checks level data of any known `formatVersion` and compiles it, or lists every problem found. */
export function compileLevel(data: unknown): CompileResult {
  if (!isFields(data)) return { ok: false, problems: ["a level is an object"] };
  const current = migrateLevel(data);
  if (typeof current === "string") return { ok: false, problems: [current] };
  const problems: string[] = [];
  const fields = checkFields(current, problems);
  const grid = fields === undefined ? undefined : checkGrid(fields.tiles, problems);
  if (fields === undefined || grid === undefined) return { ok: false, problems };
  checkLevel(fields, grid, problems);
  if (problems.length > 0) return { ok: false, problems };
  const spawns = fields.spawns.map(toPoint);
  return {
    ok: true,
    level: {
      id: fields.id,
      ...grid,
      spawns,
      respawns: [...spawns, ...fields.respawns.map(toPoint)],
      exit: toBox(fields.exit),
      objects: fields.objects.map((o) =>
        o.kind === "button"
          ? { kind: o.kind, id: o.id, box: toBox(o) }
          : { kind: o.kind, id: o.id, box: toBox(o), buttons: o.buttons },
      ),
    },
  };
}
