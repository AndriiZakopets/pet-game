import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { MAX_MOVE, moveBody, overlapsSolid, solidAt } from "./collide.ts";
import { type Fx, fromRaw, fx, neg } from "./fixed.ts";
import { type Level, TILE, type TileKind } from "./level.ts";
import { MAX_FALL_SPEED } from "./sim.ts";
import { type Box, TILE_PX, TILE_RAW, VIEW_ROWS } from "./world.ts";

/** A level from rows of `.` and `#` (only what collision reads). */
function levelOf(rows: readonly string[]): Level {
  const tiles: TileKind[] = rows.flatMap((r) => r.split("").map((c) => (c === "#" ? TILE.solid : TILE.empty)));
  const zero = { x: fx(0), y: fx(0) };
  return {
    id: "t",
    cols: rows[0]?.length ?? 0,
    rows: rows.length,
    tiles,
    spawns: [zero],
    respawns: [zero],
    exit: { ...zero, w: fx(1), h: fx(1) },
    objects: [],
  };
}

const box = (x: number, y: number, w = 24, h = 24): Box => ({ x: fx(x), y: fx(y), w: fx(w), h: fx(h) });

// 8 × 6 tiles (128 × 96 px): a block at column 4, rows 2–3, and a floor on row 5.
const room = levelOf(["........", "........", "....#...", "....#...", "........", "########"]);

describe("solidAt", () => {
  it("reads the grid inside the level", () => {
    expect(solidAt(room, 4, 2)).toBe(true);
    expect(solidAt(room, 3, 2)).toBe(false);
    expect(solidAt(room, 0, 5)).toBe(true);
  });

  it("treats the sides and the top as walls and the space below the level as open", () => {
    expect([solidAt(room, -1, 1), solidAt(room, 8, 1), solidAt(room, 2, -1)]).toEqual([true, true, true]);
    expect([solidAt(room, 2, 6), solidAt(room, 2, 99)]).toEqual([false, false]);
    expect(solidAt(room, -1, 7)).toBe(true);
  });
});

describe("overlapsSolid", () => {
  it("is true for a box covering part of a solid tile and false for one touching it", () => {
    expect(overlapsSolid(room, box(50, 30, 15, 10))).toBe(true); // reaches x 65 > 64
    expect(overlapsSolid(room, box(40, 30, 24, 10))).toBe(false); // ends at x 64
    expect(overlapsSolid(room, box(10, 56, 10, 24))).toBe(false); // ends at y 80, the floor's top
    expect(overlapsSolid(room, { ...box(10, 56, 10, 24), h: fromRaw(fx(24) + 1) })).toBe(true);
    expect(overlapsSolid(room, box(-1, 10, 4, 4))).toBe(true);
  });
});

describe("moveBody", () => {
  it("moves freely by the full amount when nothing is in the way", () => {
    expect(moveBody(room, box(0, 0), fx(10), fx(5))).toEqual({ box: box(10, 5), hitX: false, hitY: false });
    expect(moveBody(room, box(10, 10), fx(0), fx(0))).toEqual({ box: box(10, 10), hitX: false, hitY: false });
  });

  it("stops a body flush against a tile it runs into, from either side", () => {
    expect(moveBody(room, box(20, 36), fx(30), fx(0))).toEqual({ box: box(40, 36), hitX: true, hitY: false });
    expect(moveBody(room, box(90, 36), neg(fx(30)), fx(0))).toEqual({ box: box(80, 36), hitX: true, hitY: false });
  });

  it("lands on a floor and bumps a ceiling", () => {
    expect(moveBody(room, box(10, 40), fx(0), fx(30))).toEqual({ box: box(10, 56), hitX: false, hitY: true });
    expect(moveBody(room, box(60, 70, 8, 8), fx(0), neg(fx(30)))).toEqual({
      box: box(60, 64, 8, 8),
      hitX: false,
      hitY: true,
    });
  });

  it("stops at the level's sides and top", () => {
    expect(moveBody(room, box(10, 10), neg(fx(500)), fx(0)).box.x).toBe(fx(0));
    expect(moveBody(room, box(90, 10), fx(500), fx(0)).box.x).toBe(fx(104));
    expect(moveBody(room, box(10, 10), fx(0), neg(fx(500))).box.y).toBe(fx(0));
  });

  it("does not move a body already touching the tile it pushes against", () => {
    expect(moveBody(room, box(40, 36), fx(1), fx(0))).toEqual({ box: box(40, 36), hitX: true, hitY: false });
    expect(moveBody(room, box(10, 56), fx(0), fromRaw(1))).toEqual({ box: box(10, 56), hitX: false, hitY: true });
  });

  it("slides along a wall: blocked on x, still falling on y", () => {
    const moved = moveBody(room, box(40, 20), fx(5), fx(3));
    expect(moved).toEqual({ box: box(40, 23), hitX: true, hitY: false });
  });

  it("moves x first, then y from the new x", () => {
    // From the left of the block, moving right past it and down: x is blocked first, so y falls beside it.
    expect(moveBody(room, box(20, 36, 8, 8), fx(60), fx(60)).box).toEqual(box(56, 72, 8, 8));
    // Above the block, x is free and y lands on the block's top.
    expect(moveBody(room, box(60, 0, 8, 8), fx(2), fx(60)).box).toEqual(box(62, 24, 8, 8));
  });

  it("lets a body fall out of the open bottom past a gap in the floor", () => {
    const pit = levelOf(["........", "........", "###..###"]);
    expect(moveBody(pit, box(50, 0, 8, 8), fx(0), fx(500))).toEqual({
      box: box(50, 500, 8, 8),
      hitX: false,
      hitY: false,
    });
    // Below the level, the sides are still walls.
    expect(moveBody(pit, box(10, 300, 8, 8), neg(fx(100)), fx(0)).box.x).toBe(fx(0));
  });

  it("keeps fractional positions exact and stops on a tile edge", () => {
    const start = { ...box(0, 36, 10, 10), x: fromRaw(fx(20) + 12345) };
    const moved = moveBody(room, start, fromRaw(fx(3) + 7), fx(0));
    expect(moved.box.x).toBe(fx(23) + 12352);
    expect(moveBody(room, moved.box, fx(100), fx(0)).box.x).toBe(fx(4 * TILE_PX - 10));
  });

  it("takes moves up to one view a tick on each axis and refuses longer ones", () => {
    expect(MAX_MOVE).toBe(fx(512));
    expect(moveBody(room, box(10, 10, 8, 8), MAX_MOVE, neg(MAX_MOVE)).box).toEqual(box(120, 0, 8, 8));
    const longer = fromRaw(MAX_MOVE + 1);
    expect(() => moveBody(room, box(10, 10), longer, fx(0))).toThrow(RangeError);
    expect(() => moveBody(room, box(10, 10), neg(longer), fx(0))).toThrow(RangeError);
    expect(() => moveBody(room, box(10, 10), fx(0), longer)).toThrow(RangeError);
    expect(() => moveBody(room, box(10, 10), fx(0), neg(longer))).toThrow(RangeError);
  });

  it("never mutates the box it is given", () => {
    const b = box(20, 36);
    const copy = { ...b };
    moveBody(room, b, fx(30), fx(30));
    expect(b).toEqual(copy);
  });
});

// --- Properties ------------------------------------------------------------------------------------

/** A random level up to 24 × 12 tiles with about one solid tile in five, and a box cleared out of it. */
const scene = fc
  .record({
    cols: fc.integer({ min: 1, max: 24 }),
    rows: fc.integer({ min: 1, max: 12 }),
    seed: fc.array(fc.integer({ min: 0, max: 4 }), { minLength: 24 * 12, maxLength: 24 * 12 }),
    w: fc.integer({ min: 1, max: 2 * TILE_RAW }),
    h: fc.integer({ min: 1, max: 2 * TILE_RAW }),
    fx: fc.double({ min: 0, max: 1, noNaN: true }),
    fy: fc.double({ min: 0, max: 1, noNaN: true }),
  })
  .map(({ cols, rows, seed, w, h, fx: px, fy: py }) => {
    const width = cols * TILE_RAW;
    const height = rows * TILE_RAW;
    const b: Box = {
      x: fromRaw(Math.floor(px * Math.max(0, width - w))),
      y: fromRaw(Math.floor(py * Math.max(0, height - h))),
      w: fromRaw(w),
      h: fromRaw(h),
    };
    const level = levelOf(
      Array.from({ length: rows }, (_row, r) =>
        Array.from({ length: cols }, (_col, c) => (seed[r * cols + c] === 0 ? "#" : ".")).join(""),
      ),
    );
    // Clear the tiles under the box so it starts clear of solid tiles.
    const tiles = level.tiles.map((t, i) => (boxCovers(b, i % cols, Math.floor(i / cols)) ? TILE.empty : t));
    return { level: { ...level, tiles }, box: b };
  })
  .filter(({ level, box: b }) => !overlapsSolid(level, b)); // a box wider than the level touches a side wall

function boxCovers(b: Box, col: number, row: number): boolean {
  return (
    b.x < (col + 1) * TILE_RAW && col * TILE_RAW < b.x + b.w && b.y < (row + 1) * TILE_RAW && row * TILE_RAW < b.y + b.h
  );
}

/** Moves up to 4 tiles a tick on each axis, far above any speed the game reaches. */
const delta = fc.integer({ min: -4 * TILE_RAW, max: 4 * TILE_RAW }).map(fromRaw);
const moves = fc.array(fc.tuple(delta, delta), { minLength: 1, maxLength: 40 });

describe("moveBody properties", () => {
  test.prop([scene, moves])("a body never overlaps a solid tile after any move", ({ level, box: start }, list) => {
    let b = start;
    for (const [dx, dy] of list) {
      b = moveBody(level, b, dx, dy).box;
      expect(overlapsSolid(level, b)).toBe(false);
    }
  });

  test.prop([scene, delta, delta])(
    "a move goes no further than asked, the full way unless a tile stops it",
    ({ level, box: start }, dx, dy) => {
      const { box: b, hitX, hitY } = moveBody(level, start, dx, dy);
      const mx = b.x - start.x;
      const my = b.y - start.y;
      expect(Math.abs(mx) <= Math.abs(dx) && mx * dx >= 0).toBe(true);
      expect(Math.abs(my) <= Math.abs(dy) && my * dy >= 0).toBe(true);
      if (!hitX) expect(mx).toBe(dx);
      if (!hitY) expect(my).toBe(dy);
      expect([b.w, b.h]).toEqual([start.w, start.h]);
    },
  );
});

describe("no tunnelling through a one-tile floor", () => {
  // A view-high level with a floor one tile thick on row `floorRow`, open below it.
  const floorRow = 10;
  const thin = levelOf(Array.from({ length: VIEW_ROWS }, (_, r) => (r === floorRow ? "#" : ".").repeat(32)));
  const floorTop = floorRow * TILE_RAW;

  /** Falls at `speed` per tick from `start` until it stops; returns every position on the way. */
  function fall(start: Box, speed: Fx): Box[] {
    const path = [start];
    for (let b = start, i = 0; i < 1000; i++) {
      const moved = moveBody(thin, b, fx(0), speed);
      b = moved.box;
      path.push(b);
      if (moved.hitY) break;
    }
    return path;
  }

  const above = fc
    .record({
      x: fc.integer({ min: 0, max: 31 * TILE_RAW - 24 * 65536 }),
      y: fc.integer({ min: 0, max: floorTop - fx(24) }),
    })
    .map(({ x, y }) => ({ x: fromRaw(x), y: fromRaw(y), w: fx(24), h: fx(24) }));

  test.prop([above])("a body at the maximum fall speed lands on the floor and never passes it", (start) => {
    const path = fall(start, MAX_FALL_SPEED);
    expect(path.every((b) => b.y + b.h <= floorTop)).toBe(true);
    expect(path.at(-1)?.y).toBe(floorTop - fx(24));
  });

  test.prop([above, fc.integer({ min: TILE_RAW / TILE_PX, max: 20 * TILE_RAW }).map(fromRaw)])(
    "neither does a body at any speed from 1 px to 20 tiles a tick",
    (start, speed) => {
      const path = fall(start, speed);
      expect(path.every((b) => b.y + b.h <= floorTop)).toBe(true);
      expect(path.at(-1)?.y).toBe(floorTop - fx(24));
    },
  );

  // Example cases of the same rule, for mutation testing (README → Commands: Stryker cannot rerun a property).
  it.each([
    ["at the maximum fall speed", MAX_FALL_SPEED],
    ["at 20 tiles a tick", fx(20 * TILE_PX)],
  ])("lands a body falling %s exactly on the floor", (_, speed) => {
    expect(fall(box(100, 0), speed).at(-1)?.y).toBe(floorTop - fx(24));
  });
});
