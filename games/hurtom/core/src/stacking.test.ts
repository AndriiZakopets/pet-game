// Stacking (#67; design.md → Stacking): riders, towers and the no-lifting rule in `stepBodies`.
import { describe, expect, it } from "vitest";
import { type Fx, fx, neg } from "./fixed.ts";
import { INPUT } from "./input.ts";
import { type Level, compileLevel } from "./level.ts";
import { levelById } from "./levels/index.ts";
import { testRoom } from "./levels/test-room.ts";
import { type SeatState, type Span, restingSeat, stepBodies, stepBody } from "./movement.ts";
import { tickTuning } from "./tuning.ts";

const levelOf = (id: string): Level => {
  const level = levelById(id);
  if (level === undefined) throw new Error(`no level ${id}`);
  return level;
};
// test-room: a floor with its top at y 272 (a standing body's y is 248), walls at x 16 and 496, a
// platform on row 12 (x 128 to 224, y 192 to 208) and one on row 8 (x 288 to 400, y 128 to 144).
const room = levelOf("test-room");
const t = tickTuning(256);
const open: Span = { lo: fx(0), hi: fx(10_000) };
const FLOOR_Y = 248;

const at = (x: number, y: number): SeatState => restingSeat(fx(x), fx(y));
/** A tower of `n` bodies at `x`, its bottom body's top-left at `y`, bottom first. */
const tower = (n: number, x: number, y = FLOOR_Y): SeatState[] =>
  Array.from({ length: n }, (_, i) => at(x, y - 24 * i));

/** Runs `ticks` ticks with `inputs(i)` on tick `i` and returns the bodies after each tick. */
function trace(
  seats: readonly SeatState[],
  ticks: number,
  inputs: (i: number) => readonly number[],
  level: Level = room,
  held: readonly boolean[] = [],
): SeatState[][] {
  const out: SeatState[][] = [];
  let s = seats;
  for (let i = 0; i < ticks; i++) {
    s = stepBodies(level, t, s, inputs(i), open, held);
    out.push([...s]);
  }
  return out;
}
const lastOf = <T>(xs: readonly T[]): T => {
  const x = xs.at(-1);
  if (x === undefined) throw new Error("empty");
  return x;
};
const seat = (bodies: readonly SeatState[] | undefined, i: number): SeatState => {
  const s = bodies?.[i];
  if (s === undefined) throw new Error(`no seat ${i}`);
  return s;
};

describe("stepBodies: bodies are solid to each other", () => {
  it("steps one body alone as stepBody", () => {
    const one = at(300, 100);
    expect(stepBodies(room, t, [one], [INPUT.right], open)).toEqual([stepBody(room, t, one, INPUT.right, open)]);
  });

  it("reads a missing input as none", () => {
    const two = [at(100, FLOOR_Y), at(300, FLOOR_Y)];
    expect(stepBodies(room, t, two, [], open)).toEqual(stepBodies(room, t, two, [0, 0], open));
  });

  it("stops a body running into another, which stays where it is", () => {
    const run = trace([at(100, FLOOR_Y), at(200, FLOOR_Y)], 300, () => [INPUT.right, 0]);
    const end = lastOf(run);
    expect(seat(end, 0)).toMatchObject({ x: fx(176), vx: 0 });
    expect(seat(end, 1).x).toBe(fx(200));
  });

  it("lands a falling body on another's head and keeps it there", () => {
    const end = lastOf(trace([at(440, FLOOR_Y), at(450, 150)], 200, () => [0, 0]));
    expect(seat(end, 1)).toMatchObject({ x: fx(450), y: fx(FLOOR_Y - 24), vy: 0 });
    expect(seat(end, 0).y).toBe(fx(FLOOR_Y));
  });

  it("holds a held body still, recording its input, and blocks the others with it", () => {
    const [moved, held] = stepBodies(room, t, [at(440, 100), at(440, 130)], [0, INPUT.left], open, [false, true]);
    expect(held).toEqual(restingSeat(fx(440), fx(130), INPUT.left));
    expect(moved?.y).toBe(fx(100) + t.gravity / 2);
    const end = lastOf(trace([at(440, 50), at(440, 130)], 100, () => [0, 0], room, [false, true]));
    expect(seat(end, 0)).toMatchObject({ y: fx(106), vy: 0 });
  });
});

describe("stepBodies: riders and towers", () => {
  it("moves every rider of a 4-high tower by the bottom body's move, every tick", () => {
    const run = trace(tower(4, 300), 120, () => [INPUT.right, 0, 0, 0]);
    let before = tower(4, 300);
    for (const bodies of run) {
      const dx = seat(bodies, 0).x - seat(before, 0).x;
      for (let i = 1; i < 4; i++) {
        expect(seat(bodies, i).x - seat(before, i).x).toBe(dx);
        expect(seat(bodies, i).y).toBe(fx(FLOOR_Y - 24 * i));
      }
      before = bodies;
    }
    expect(seat(lastOf(run), 3).x).toBeGreaterThan(fx(360));
  });

  it("carries a rider on top of its own walk on the carrier's head", () => {
    const [carrier, rider] = stepBodies(room, t, tower(2, 300), [INPUT.right, INPUT.right], open);
    expect(carrier?.x).toBe(fx(300) + t.groundAccel);
    expect(rider?.x).toBe(fx(300) + 2 * t.groundAccel);
    // Its own speed stays its own: the carry is not momentum.
    expect(rider?.vx).toBe(t.groundAccel);
  });

  it("keeps a tower together when its bottom body walks off a ledge sideways", () => {
    // The platform on row 12 ends at x 224; the tower walks off its right end and lands on the floor.
    const run = trace(tower(3, 196, 168), 200, () => [INPUT.right, 0, 0]);
    for (const bodies of run) {
      expect(seat(bodies, 1).x).toBe(seat(bodies, 0).x);
      expect(seat(bodies, 2).x).toBe(seat(bodies, 0).x);
      expect(seat(bodies, 1).y).toBe(seat(bodies, 0).y - fx(24));
      expect(seat(bodies, 2).y).toBe(seat(bodies, 0).y - fx(48));
    }
    const end = lastOf(run);
    expect(seat(end, 0).y).toBe(fx(FLOOR_Y));
    expect(seat(end, 0).x).toBeGreaterThan(fx(224));
    expect(end.map((s) => s.vy)).toEqual([0, 0, 0]);
  });

  it("falls with a carrier already falling faster, once landed on it", () => {
    // The carrier is falling at 2 px a tick when the rider, at rest, sits on its head.
    const falling = { ...at(300, 100), vy: fx(2) };
    const run = trace([falling, at(300, 76)], 20, () => [0, 0]);
    for (const bodies of run) expect(seat(bodies, 1).y).toBe(seat(bodies, 0).y - fx(24));
  });

  it("never rises with a carrier: a rising body under a rider stops", () => {
    const rising = { ...at(300, 100), vy: neg(fx(2)) };
    const [carrier, rider] = stepBodies(room, t, [rising, at(300, 76)], [0, 0], open);
    expect(carrier).toMatchObject({ y: fx(100), vy: 0 });
    expect(rider).toMatchObject({ y: fx(76) });
  });

  it("detaches a rider that jumps: the carrier walks on without it", () => {
    const run = trace(tower(2, 300), 40, (i) => [INPUT.right, i === 0 ? INPUT.jump : 0]);
    expect(seat(run[0], 1).vy).toBeLessThan(0);
    // In the air its x keeps its own speed (zero), not the carrier's.
    for (const bodies of run) expect(seat(bodies, 1).x).toBe(fx(300));
    expect(seat(lastOf(run), 0).x).toBeGreaterThan(fx(310));
  });

  it("detaches a rider that walks off the carrier's head; it falls beside it", () => {
    const end = lastOf(trace(tower(2, 300), 200, () => [0, INPUT.right]));
    expect(seat(end, 0)).toMatchObject({ x: fx(300), y: fx(FLOOR_Y) });
    expect(seat(end, 1).y).toBe(fx(FLOOR_Y));
    expect(seat(end, 1).x).toBeGreaterThanOrEqual(fx(324));
  });

  it("carries a rider on two carriers with the left one and drops it with the slower one", () => {
    // Carriers side by side at 300 and 324, the rider across both at 312.
    const [left, right, rider] = stepBodies(
      room,
      t,
      [at(300, FLOOR_Y), at(324, FLOOR_Y), at(312, FLOOR_Y - 24)],
      [INPUT.left, 0, 0],
      open,
    );
    expect(left?.x).toBe(fx(300) - t.groundAccel);
    expect(right?.x).toBe(fx(324));
    expect(rider?.x).toBe(fx(312) - t.groundAccel);
    // One carrier falling, the other standing: the rider stays on the standing one.
    const run = trace([{ ...at(300, 200), vy: fx(2) }, at(324, 200), at(312, 176)], 10, () => [0, 0, 0], room, [
      false,
      true,
      false,
    ]);
    expect(seat(lastOf(run), 2).y).toBe(fx(176));
  });
});

const fallingAbove = (gap: number, vy: Fx = fx(1)): SeatState => ({ ...at(300, FLOOR_Y - 24 - gap), vy });

describe("stepBodies: nobody lifts anybody", () => {
  it("ignores the jump of a body with a rider on its head", () => {
    const [carrier, rider] = stepBodies(room, t, tower(2, 300), [INPUT.jump, 0], open);
    expect(carrier).toMatchObject({ y: fx(FLOOR_Y), vy: 0 });
    expect(rider?.y).toBe(fx(FLOOR_Y - 24));
    // The rider still jumps off.
    expect(stepBodies(room, t, tower(2, 300), [0, INPUT.jump], open)[1]?.vy).toBeLessThan(0);
    // A rider half on the head counts too.
    expect(stepBodies(room, t, [at(300, FLOOR_Y), at(323, FLOOR_Y - 24)], [INPUT.jump, 0], open)[0]?.vy).toBe(0);
  });

  it("ignores a press while loaded instead of buffering it: no jump the moment the rider leaves", () => {
    const run = trace(tower(2, 300), 30, (i) => [i === 0 ? INPUT.jump : 0, i === 1 ? INPUT.jump : 0]);
    expect(seat(run[0], 0)).toMatchObject({ vy: 0, buffer: 0 });
    expect(run.every((bodies) => seat(bodies, 0).vy === 0)).toBe(true);
    // A body falling toward the head loads it the same way.
    const loadedByFall = trace([at(300, FLOOR_Y), { ...at(300, FLOOR_Y - 34), vy: fx(1) }], 1, () => [INPUT.jump, 0]);
    expect(seat(loadedByFall[0], 0)).toMatchObject({ vy: 0, buffer: 0 });
    // A fresh press after the rider has gone jumps.
    expect(stepBodies(room, t, [seat(lastOf(run), 0)], [INPUT.jump], open)[0]?.vy).toBeLessThan(0);
  });

  it("ignores a jump into a body falling toward the head from up to 48 px (FALL_BLOCK)", () => {
    expect(t.fallBlock).toBe(fx(48));
    for (const gap of [1, 20, 48]) {
      expect(stepBodies(room, t, [at(300, FLOOR_Y), fallingAbove(gap)], [INPUT.jump, 0], open)[0]?.vy).toBe(0);
    }
    // Further up, or not falling, or not above the head: it jumps.
    expect(stepBodies(room, t, [at(300, FLOOR_Y), fallingAbove(49)], [INPUT.jump, 0], open)[0]?.vy).toBeLessThan(0);
    expect(stepBodies(room, t, [at(300, FLOOR_Y), fallingAbove(20, fx(0))], [INPUT.jump, 0], open)[0]?.vy).toBeLessThan(
      0,
    );
    const aside = { ...at(324, FLOOR_Y - 44), vy: fx(1) };
    expect(stepBodies(room, t, [at(300, FLOOR_Y), aside], [INPUT.jump, 0], open)[0]?.vy).toBeLessThan(0);
  });

  it("stops a rising body flush under a body above", () => {
    const run = trace([at(300, FLOOR_Y), at(300, 180)], 30, () => [INPUT.jump, 0], room, [false, true]);
    const top = Math.min(...run.map((b) => seat(b, 0).y));
    expect(top).toBe(fx(204));
    const bump = run.findIndex((b) => seat(b, 0).y === fx(204));
    expect(seat(run[bump], 0).vy).toBe(0);
  });
});

const jumpUnder = (others: readonly SeatState[]): SeatState[][] =>
  trace([at(218, FLOOR_Y), ...others], 60, () => [INPUT.jump], room, [false, ...others.map(() => true)]);

describe("stepBodies: the jump assists meet other bodies", () => {
  it("does not step up with a rider on the head: the climb would lift it", () => {
    // Flush beside the platform on row 12 (right side at x 224, top at y 192), feet 6 px below its top, moving left.
    const carrier = { ...at(224, 174), vx: neg(t.runSpeed) };
    const alone = stepBodies(room, t, [carrier], [INPUT.left], open)[0];
    expect(alone?.y).toBe(fx(168));
    const [loaded, rider] = stepBodies(room, t, [carrier, at(224, 150)], [INPUT.left, 0], open);
    expect(loaded).toMatchObject({ x: fx(224), vx: 0 });
    expect(loaded?.y).toBeGreaterThan(fx(168));
    expect(rider?.x).toBe(fx(224));
  });

  it("does not step up into a body where the climbed body would go", () => {
    const carrier = { ...at(224, 174), vx: neg(t.runSpeed) };
    const [moved] = stepBodies(room, t, [carrier, at(210, 150)], [INPUT.left, 0], open, [false, true]);
    expect(moved).toMatchObject({ x: fx(224), vx: 0 });
  });

  it("does not slide a head around a corner into another body", () => {
    // Alone, a head clipping the platform's right corner (x 224) by 6 px slides to x 224 (movement.test.ts).
    expect(seat(lastOf(jumpUnder([])), 0).x).toBe(fx(224));
    // A body beside the slid position: the head bumps instead.
    const run = jumpUnder([at(242, 190)]);
    expect(seat(lastOf(run), 0).x).toBe(fx(218));
    expect(Math.min(...run.map((b) => seat(b, 0).y))).toBe(fx(208));
  });

  it("does not slide around a body: a head stopped by one just stops", () => {
    const run = jumpUnder([at(236, 200)]);
    expect(seat(lastOf(run), 0).x).toBe(fx(218));
    expect(Math.min(...run.map((b) => seat(b, 0).y))).toBe(fx(224));
  });
});

/** test-room with its row-12 platform (x 128 to 224) moved to `row`: its top is then at y 16 × row, 272 - 16 × row px above the floor. */
const withPlatformOn = (row: number): Level => {
  const platform = testRoom.tiles[12] ?? "";
  const empty = testRoom.tiles[13] ?? "";
  const result = compileLevel({
    ...testRoom,
    id: `ledge-${row}`,
    tiles: testRoom.tiles.map((r, i) => (i === row ? platform : i === 12 ? empty : r)),
  });
  if (!result.ok) throw new Error(result.problems.join("; "));
  return result.level;
};
/** Where the rider of a carrier standing at x 236 ends after a held jump moving left over the platform. */
const riderLandsAt = (level: Level): Fx =>
  seat(lastOf(trace(tower(2, 236), 400, (i) => [0, i < 200 ? INPUT.jump | INPUT.left : 0], level)), 1).y;
/** Where a lone body ends after the same jump from the floor. */
const aloneLandsAt = (level: Level): Fx =>
  seat(lastOf(trace([at(236, FLOOR_Y)], 400, (i) => [i < 200 ? INPUT.jump | INPUT.left : 0], level)), 0).y;

describe("stepBodies: the demo ledge window (design.md → Demo level: 88 to 111 px)", () => {
  it("one jump from the floor misses a ledge 96 px up (6 tiles)", () => {
    expect(aloneLandsAt(withPlatformOn(11))).toBe(fx(FLOOR_Y));
  });

  it("a rider jumping from a carrier's head lands on it", () => {
    // Row 11's top is at y 176, 96 px above the floor.
    expect(riderLandsAt(withPlatformOn(11))).toBe(fx(176 - 24));
  });

  it("a ledge 112 px up (7 tiles) is out of reach even from a carrier's head", () => {
    expect(riderLandsAt(withPlatformOn(10))).not.toBe(fx(160 - 24));
  });
});
