import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { overlapsSolid } from "./collide.ts";
import { moveAmong, overlaps, overlapsX, overlapsY, standsOn } from "./contact.ts";
import { fromRaw, fx, neg } from "./fixed.ts";
import type { Level } from "./level.ts";
import { levelById } from "./levels/index.ts";
import { type Box, BODY_SIZE } from "./world.ts";

const levelOf = (id: string): Level => {
  const level = levelById(id);
  if (level === undefined) throw new Error(`no level ${id}`);
  return level;
};
const room = levelOf("test-room");
// test-room: walls at x 16 and 496, a floor with its top at y 272, a platform on row 12 (x 128 to 224, y 192 to 208).
const body = (x: number, y: number): Box => ({ x: fx(x), y: fx(y), w: BODY_SIZE, h: BODY_SIZE });

describe("overlaps, standsOn", () => {
  it("counts shared width and height, not touching edges", () => {
    expect(overlapsX(body(0, 0), body(23, 100))).toBe(true);
    expect(overlapsX(body(0, 0), body(24, 0))).toBe(false);
    expect(overlapsX(body(24, 0), body(0, 0))).toBe(false);
    expect(overlapsY(body(0, 0), body(100, 23))).toBe(true);
    expect(overlapsY(body(0, 24), body(0, 0))).toBe(false);
    expect(overlaps(body(0, 0), body(23, 23))).toBe(true);
    expect(overlaps(body(0, 0), body(23, 24))).toBe(false);
  });

  it("is standing when the feet are exactly on the head, sharing some width", () => {
    expect(standsOn(body(100, 200), body(123, 224))).toBe(true);
    expect(standsOn(body(100, 200), body(124, 224))).toBe(false);
    expect(standsOn(body(100, 200), body(100, 225))).toBe(false);
    expect(standsOn(body(100, 224), body(100, 200))).toBe(false);
  });
});

describe("moveAmong", () => {
  it("moves freely with nothing in the way, as moveBody", () => {
    expect(moveAmong(room, [body(300, 100)], body(100, 100), fx(5), fx(3))).toEqual({
      box: body(105, 103),
      hitX: false,
      hitY: false,
      tileX: false,
      tileY: false,
    });
  });

  it("stops flush against a body to the right or left, and only a body sharing its height", () => {
    const others = [body(140, 100), body(60, 100), body(100, 124)];
    expect(moveAmong(room, others, body(100, 100), fx(30), fx(0))).toMatchObject({
      box: body(116, 100),
      hitX: true,
      tileX: false,
    });
    expect(moveAmong(room, others, body(100, 100), fx(-30), fx(0))).toMatchObject({
      box: body(84, 100),
      hitX: true,
      tileX: false,
    });
    // Ending exactly flush is not a hit.
    expect(moveAmong(room, others, body(100, 100), fx(16), fx(0))).toMatchObject({ box: body(116, 100), hitX: false });
    expect(moveAmong(room, others, body(100, 100), fx(-16), fx(0))).toMatchObject({ box: body(84, 100), hitX: false });
  });

  it("stops at the nearest of several bodies", () => {
    const others = [body(200, 100), body(150, 110)];
    expect(moveAmong(room, others, body(100, 100), fx(100), fx(0)).box).toEqual(body(126, 100));
    const left = [body(0, 100), body(40, 110)];
    expect(moveAmong(room, left, body(100, 100), fx(-80), fx(0)).box).toEqual(body(64, 100));
  });

  it("stops flush on a body below or under a body above, after the x move", () => {
    const others = [body(130, 150), body(130, 50)];
    // Moves right into the column of both, then down onto the lower one.
    expect(moveAmong(room, others, body(100, 100), fx(20), fx(40))).toMatchObject({
      box: body(120, 126),
      hitY: true,
      tileY: false,
    });
    expect(moveAmong(room, others, body(100, 100), fx(20), fx(-40))).toMatchObject({
      box: body(120, 74),
      hitY: true,
      tileY: false,
    });
    // Without the x move it passes by them.
    expect(moveAmong(room, others, body(100, 100), fx(0), fx(40)).hitY).toBe(false);
  });

  it("says a tile stopped it only when no body stopped it as soon", () => {
    // The wall at x 496: a body at 472 is flush; a body between stops sooner.
    expect(moveAmong(room, [], body(460, 100), fx(20), fx(0))).toMatchObject({
      box: body(472, 100),
      hitX: true,
      tileX: true,
    });
    expect(moveAmong(room, [body(480, 100)], body(440, 100), fx(40), fx(0))).toMatchObject({
      box: body(456, 100),
      tileX: false,
    });
    // The floor at y 272 and a body standing on it in the same spot: the body is nearer.
    expect(moveAmong(room, [], body(300, 240), fx(0), fx(20))).toMatchObject({
      box: body(300, 248),
      hitY: true,
      tileY: true,
    });
    expect(moveAmong(room, [body(300, 248)], body(300, 200), fx(0), fx(40))).toMatchObject({
      box: body(300, 224),
      tileY: false,
    });
    // A tile nearer than the body: the tile stops it.
    expect(moveAmong(room, [body(300, 300)], body(300, 240), fx(0), fx(20))).toMatchObject({
      box: body(300, 248),
      tileY: true,
    });
    expect(moveAmong(room, [body(-100, 100)], body(30, 100), fx(-20), fx(0))).toMatchObject({
      box: body(16, 100),
      tileX: true,
    });
  });

  // Up to eight bodies on a 24 px grid in the room's open air, one of them moving by any amount up to 40 px.
  const cells = fc.uniqueArray(fc.tuple(fc.integer({ min: 0, max: 19 }), fc.integer({ min: 0, max: 10 })), {
    minLength: 1,
    maxLength: 8,
    selector: ([c, r]) => `${c},${r}`,
  });
  const move = fc.integer({ min: -40 * 65536, max: 40 * 65536 });
  test.prop([cells, move, move])("never moves a body into another body or a solid tile", (grid, dx, dy) => {
    const boxes = grid.map(([c, r]) => body(16 + 24 * c, 248 - 24 * r)).filter((b) => !overlapsSolid(room, b));
    const [mover, ...others] = boxes;
    if (mover === undefined) return;
    const { box } = moveAmong(room, others, mover, fromRaw(dx), fromRaw(dy));
    expect(overlapsSolid(room, box)).toBe(false);
    for (const o of others) expect(overlaps(box, o)).toBe(false);
    expect(Math.abs(box.x - mover.x)).toBeLessThanOrEqual(Math.abs(dx));
  });

  it("refuses a move longer than one view, as moveBody", () => {
    expect(() => moveAmong(room, [], body(100, 100), fx(600), fx(0))).toThrow(RangeError);
    expect(() => moveAmong(room, [], body(100, 100), fx(0), neg(fx(600)))).toThrow(RangeError);
  });
});
