import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { moveBody, overlapsSolid } from "./collide.ts";
import { type Fx, fromRaw, fx, neg, toNumber } from "./fixed.ts";
import { INPUT, INPUT_MASK } from "./input.ts";
import type { Level } from "./level.ts";
import { compileLevel } from "./level.ts";
import { levelById } from "./levels/index.ts";
import { testRoom } from "./levels/test-room.ts";
import { type SeatState, type Span, bodyBox, restingSeat, stepBody } from "./movement.ts";
import { TUNING, tickTuning } from "./tuning.ts";

const levelOf = (id: string): Level => {
  const level = levelById(id);
  if (level === undefined) throw new Error(`no level ${id}`);
  return level;
};
// test-room: a floor with its top at y 272 (a standing body's y is 248), walls at x 16 and 496, a
// platform on row 12 (x 128 to 224, y 192 to 208) and one on row 8 (x 288 to 400, y 128 to 144).
const room = levelOf("test-room");
const steps = levelOf("test-steps");
const t = tickTuning(256);
const open: Span = { lo: fx(0), hi: fx(10_000) };
const FLOOR_Y = fx(248);

const tick = (seat: SeatState, input: number, view: Span = open, level: Level = room): SeatState =>
  stepBody(level, t, seat, input, view);
/** Runs `ticks` ticks with `input(i)` on tick `i` (from 0) and returns every state after each tick. */
function trace(seat: SeatState, ticks: number, input: (i: number) => number, level: Level = room): SeatState[] {
  const out: SeatState[] = [];
  let s = seat;
  for (let i = 0; i < ticks; i++) {
    s = tick(s, input(i), open, level);
    out.push(s);
  }
  return out;
}
const last = (states: readonly SeatState[]): SeatState => {
  const s = states.at(-1);
  if (s === undefined) throw new Error("no states");
  return s;
};
const grounded = (seat: SeatState, level: Level = room): boolean =>
  moveBody(level, bodyBox(seat), fx(0), fromRaw(1)).hitY;
const minY = (states: readonly SeatState[]): Fx => states.reduce((m, s) => (s.y < m ? s.y : m), fx(10_000));

describe("restingSeat", () => {
  it("is a seated body in play at rest with empty timers and no respawns", () => {
    expect(restingSeat(fx(3), fx(4), INPUT.left)).toEqual({
      input: INPUT.left,
      x: fx(3),
      y: fx(4),
      vx: 0,
      vy: 0,
      coyote: 0,
      buffer: 0,
      seated: 1,
      fallen: 0,
      respawns: 0,
    });
  });
});

describe("stepBody: running", () => {
  const start = restingSeat(fx(200), FLOOR_Y);

  it("speeds up at the ground acceleration to the top speed and holds it", () => {
    const run = trace(start, 40, () => INPUT.right);
    expect(run[0]?.vx).toBe(t.groundAccel);
    // 180 px/s over 2,400 px/s² at 256 Hz: 19.2 ticks, so the 20th reaches the top speed.
    expect(run[18]?.vx).toBeLessThan(t.runSpeed);
    expect(run[19]?.vx).toBe(t.runSpeed);
    expect(last(run).vx).toBe(t.runSpeed);
    expect(last(run).x).toBeGreaterThan(start.x);
  });

  it("runs left with left held and slows to a stop with neither or both held", () => {
    const left = last(trace(start, 40, () => INPUT.left));
    expect(left.vx).toBe(neg(t.runSpeed));
    const coast = trace(left, 20, () => 0);
    // 180 px/s at 3,000 px/s² stops in 15.4 ticks.
    expect(coast[0]?.vx).toBe(neg(t.runSpeed) + t.groundFriction);
    expect(coast[14]?.vx).toBeLessThan(0);
    expect(coast[15]?.vx).toBe(0);
    expect(last(trace(left, 20, () => INPUT.left | INPUT.right)).vx).toBe(0);
  });

  it("turns at the acceleration, through zero", () => {
    const right = last(trace(start, 40, () => INPUT.right));
    const turn = tick(right, INPUT.left);
    expect(turn.vx).toBe(t.runSpeed - t.groundAccel);
    expect(last(trace(right, 60, () => INPUT.left)).vx).toBe(neg(t.runSpeed));
  });

  it("uses the lower air rates off the ground", () => {
    const air = { ...restingSeat(fx(200), fx(40)), vx: t.runSpeed };
    expect(tick(air, 0).vx).toBe(t.runSpeed - t.airFriction);
    expect(tick({ ...air, vx: fx(0) }, INPUT.right).vx).toBe(t.airAccel);
  });

  it("stops at a wall and loses its speed", () => {
    const run = last(trace(restingSeat(fx(40), FLOOR_Y), 200, () => INPUT.left));
    expect(run.x).toBe(fx(16));
    expect(run.vx).toBe(0);
  });

  it("is held between the view's bounds and loses its speed there", () => {
    const view: Span = { lo: fx(150), hi: fx(250) };
    let s = start;
    for (let i = 0; i < 200; i++) s = tick(s, INPUT.right, view);
    expect(s.x).toBe(fx(250));
    expect(s.vx).toBe(0);
    for (let i = 0; i < 200; i++) s = tick(s, INPUT.left, view);
    expect(s.x).toBe(fx(150));
    expect(s.vx).toBe(0);
  });
});

describe("stepBody: jump, gravity and terminal speed", () => {
  const start = restingSeat(fx(300), FLOOR_Y);

  it("jumps at the jump speed when jump is pressed on the ground, and lands again", () => {
    const jump = trace(start, 256, () => INPUT.jump);
    expect(jump[0]?.vy).toBe(neg(t.jumpSpeed) + t.gravity);
    expect(jump[0]?.y).toBeLessThan(FLOOR_Y);
    expect(last(jump)).toEqual({ ...restingSeat(start.x, FLOOR_Y, INPUT.jump), coyote: t.coyoteTicks });
  });

  it("jumps once per press: a held jump does not jump again on landing", () => {
    const held = last(trace(start, 256, () => INPUT.jump));
    expect(tick(held, INPUT.jump).vy).toBe(0);
    expect(tick(tick(held, 0), INPUT.jump).vy).toBeLessThan(0);
  });

  it("does not jump in the air, nor again in coyote time after a jump", () => {
    const up = last(trace(start, 5, () => INPUT.jump));
    const again = tick(tick(up, 0), INPUT.jump);
    expect(again.vy).toBeGreaterThan(up.vy);
  });

  it("rises to the apex of v²/2g (81 px) with jump held", () => {
    const apex = FLOOR_Y - minY(trace(start, 256, () => INPUT.jump));
    expect(toNumber(fromRaw(apex))).toBeCloseTo(81, 0);
  });

  it("cuts the jump when jump is released early: a tap jumps lower than a hold", () => {
    const hold = FLOOR_Y - minY(trace(start, 256, () => INPUT.jump));
    const tap = FLOOR_Y - minY(trace(start, 256, (i) => (i === 0 ? INPUT.jump : 0)));
    const half = FLOOR_Y - minY(trace(start, 256, (i) => (i < 30 ? INPUT.jump : 0)));
    expect(tap).toBeLessThan(fx(14));
    expect(tap).toBeGreaterThan(fx(9));
    expect(half).toBeGreaterThan(tap);
    expect(half).toBeLessThan(hold);
    // Released, the rising speed drops to the jump cut at once.
    const tapped = trace(start, 2, (i) => (i === 0 ? INPUT.jump : 0));
    expect(tapped[1]?.vy).toBe(neg(t.jumpCutSpeed) + t.gravity);
  });

  it("falls under gravity up to the terminal speed and never faster", () => {
    // A body high in the room, clear of both platforms: 720 px/s at 1,800 px/s² is reached in 102.4 ticks, 144 px down.
    const fall = trace(restingSeat(fx(240), fx(16)), 120, () => 0);
    expect(fall[0]?.vy).toBe(t.gravity);
    expect(fall[101]?.vy).toBeLessThan(t.maxFallSpeed);
    expect(fall[102]?.vy).toBe(t.maxFallSpeed);
    expect(fall.every((s) => s.vy <= t.maxFallSpeed)).toBe(true);
  });

  it("bumps its head on a tile and stops rising", () => {
    // x 120 is under the platform on row 12 (bottom y 208) by 16 px, far past the corner correction.
    const jump = trace(restingSeat(fx(120), FLOOR_Y), 60, () => INPUT.jump);
    expect(minY(jump)).toBe(fx(208));
    const bump = jump.findIndex((s) => s.y === fx(208));
    expect(jump[bump]?.vy).toBe(0);
  });
});

describe("stepBody: jump buffer (100 ms)", () => {
  // A body dropped from 40 px above the floor, clear of both platforms.
  const drop = restingSeat(fx(300), fx(208));
  const fall = trace(drop, 200, () => 0);
  // Ticks count from 1, so `fall[i]` is the state after tick i + 1. Landing: the first tick that starts on the ground.
  const landing = fall.findIndex((s) => grounded(s)) + 2;
  const jumpsAtLanding = (press: number): boolean =>
    (trace(drop, landing, (i) => (i + 1 >= press ? INPUT.jump : 0))[landing - 1]?.vy ?? 0) < 0;

  it("is 26 ticks at 256 Hz (100 ms rounded to whole ticks)", () => {
    expect(t.bufferTicks).toBe(26);
    expect(landing).toBeGreaterThan(t.bufferTicks + 1);
  });

  it("jumps on landing when jump is pressed up to the buffer before it", () => {
    expect(jumpsAtLanding(landing)).toBe(true);
    expect(jumpsAtLanding(landing - 1)).toBe(true);
    expect(jumpsAtLanding(landing - t.bufferTicks)).toBe(true);
  });

  it("does not jump on landing when jump was pressed earlier", () => {
    expect(jumpsAtLanding(landing - t.bufferTicks - 1)).toBe(false);
    expect(jumpsAtLanding(1)).toBe(false);
  });

  it("still jumps when the buffered press is released before landing, but cut at once: a hop", () => {
    // Pressed for one tick 5 ticks before landing: the jump happens, released, so it rises at the jump cut.
    const hop = trace(drop, landing + 100, (i) => (i + 1 === landing - 5 ? INPUT.jump : 0));
    expect(hop[landing - 1]?.vy).toBe(neg(t.jumpCutSpeed) + t.gravity);
    const height = FLOOR_Y - minY(hop.slice(landing - 1));
    // About 9 px: lower than a tap from the ground (about 11 px), whose first tick rises uncut.
    expect(height).toBeGreaterThan(fx(8));
    expect(height).toBeLessThan(fx(10));
  });

  it("counts the buffer down in the air and empties it on the jump", () => {
    const pressed = trace(drop, 3, (i) => (i === 0 ? INPUT.jump : 0));
    expect(pressed.map((s) => s.buffer)).toEqual([t.bufferTicks, t.bufferTicks - 1, t.bufferTicks - 2]);
    const jumped = trace(drop, landing, (i) => (i + 1 >= landing - 3 ? INPUT.jump : 0));
    expect(last(jumped).buffer).toBe(0);
  });
});

describe("stepBody: coyote time (80 ms)", () => {
  // Running right off the platform on row 12, whose right end is at x 224 and top at y 192.
  const ledge = restingSeat(fx(190), fx(168));
  const walk = trace(ledge, 120, () => INPUT.right);
  // The last tick that starts on the ground: the tick after the last state on the ground.
  const lastGround = walk.findIndex((s) => !grounded(s)) + 1;
  /** Whether pressing jump on the k-th tick after the last one on the ground jumps. */
  const jumpsAfter = (k: number): boolean => {
    const before = walk[lastGround + k - 2];
    if (before === undefined) throw new Error(`no state ${lastGround + k - 2}`);
    return tick(before, INPUT.right | INPUT.jump).vy < 0;
  };

  it("is 20 ticks at 256 Hz (80 ms rounded to whole ticks)", () => {
    expect(t.coyoteTicks).toBe(20);
    expect(walk[lastGround + t.coyoteTicks]?.y).toBeLessThan(FLOOR_Y);
  });

  it("still jumps up to the coyote time after walking off an edge", () => {
    expect(jumpsAfter(1)).toBe(true);
    expect(jumpsAfter(t.coyoteTicks)).toBe(true);
  });

  it("does not jump later", () => {
    expect(jumpsAfter(t.coyoteTicks + 1)).toBe(false);
  });

  it("is refilled on the ground and counts down in the air", () => {
    expect(walk[lastGround - 1]?.coyote).toBe(t.coyoteTicks);
    expect(walk[lastGround]?.coyote).toBe(t.coyoteTicks - 1);
  });
});

// The platform on row 12 spans x 128 to 224 with its bottom at y 208; a standing jump reaches y 167.
const jumpFrom = (x: number, view: Span = open): SeatState[] => {
  const out: SeatState[] = [];
  let s = restingSeat(fx(x), FLOOR_Y);
  for (let i = 0; i < 60; i++) {
    s = tick(s, INPUT.jump, view);
    out.push(s);
  }
  return out;
};

describe("stepBody: corner correction (6 px)", () => {
  it("slides a head that clips the right corner by up to 6 px around it, keeping the rise", () => {
    const jump = jumpFrom(218);
    expect(last(jump).x).toBe(fx(224));
    expect(minY(jump)).toBeLessThan(fx(184));
  });

  it("slides a head that clips the left corner by up to 6 px around it", () => {
    const jump = jumpFrom(110);
    expect(last(jump).x).toBe(fx(104));
    expect(minY(jump)).toBeLessThan(fx(184));
  });

  it("bumps a head that clips a corner by more than 6 px", () => {
    for (const x of [217, 111]) {
      const jump = jumpFrom(x);
      expect(last(jump).x).toBe(fx(x));
      expect(minY(jump)).toBe(fx(208));
    }
  });

  it("does not slide out of the view", () => {
    const jump = jumpFrom(218, { lo: fx(0), hi: fx(220) });
    expect(last(jump).x).toBe(fx(218));
    expect(minY(jump)).toBe(fx(208));
    const left = jumpFrom(110, { lo: fx(108), hi: fx(400) });
    expect(minY(left)).toBe(fx(208));
  });

  it("does not slide under the level's top wall", () => {
    const high = { ...restingSeat(fx(300), fx(2)), vy: neg(t.jumpSpeed) };
    const bumped = tick(high, INPUT.jump);
    expect(bumped).toMatchObject({ x: fx(300), y: fx(0), vy: 0 });
  });
});

// Flush beside the platform on row 12 (right side at x 224, top at y 192), moving left into it in the air.
const beside = (feetBelowTop: number): SeatState => ({
  ...restingSeat(fx(224), fx(192 - 24 + feetBelowTop)),
  vx: neg(t.runSpeed),
});

describe("stepBody: step-up (6 px)", () => {
  it("climbs onto a tile whose top is up to 6 px above the feet", () => {
    const s = tick(beside(6), INPUT.left);
    expect(s.y).toBe(fx(168));
    expect(s.x).toBeLessThan(fx(224));
    expect(s.vx).toBeLessThan(0);
    expect(grounded(s)).toBe(true);
  });

  it("climbs moving right too", () => {
    // The platform's left side is at x 128: a body flush at 104 moving right.
    const s = tick({ ...restingSeat(fx(104), fx(172)), vx: t.runSpeed }, INPUT.right);
    expect(s.y).toBe(fx(168));
    expect(s.x).toBeGreaterThan(fx(104));
  });

  it("is stopped by a tile whose top is higher", () => {
    const s = tick(beside(7), INPUT.left);
    expect(s.x).toBe(fx(224));
    expect(s.vx).toBe(0);
    expect(s.y).toBeGreaterThan(fx(168));
  });

  it("is stopped by a wall", () => {
    const s = tick({ ...restingSeat(fx(16), FLOOR_Y), vx: neg(t.runSpeed) }, INPUT.left);
    expect(s).toMatchObject({ x: fx(16), y: FLOOR_Y, vx: 0 });
  });
});

const apexAt = (hz: number): Fx => {
  const at = tickTuning(hz);
  let s = restingSeat(fx(300), FLOOR_Y);
  let top = s.y;
  for (let i = 0; i < hz; i++) {
    s = stepBody(room, at, s, INPUT.jump, open);
    if (s.y < top) top = s.y;
  }
  return top;
};

describe("stepBody: tick rate (ADR-0005: a tick-rate change is a simVersion bump and a re-tune)", () => {
  it("finds the jump apex within 1 px at 128 and 256 Hz", () => {
    const diff = apexAt(128) - apexAt(256);
    expect(Math.abs(diff)).toBeLessThanOrEqual(fx(1));
  });

  it("converts the per-second table at each rate", () => {
    expect(tickTuning(128).bufferTicks).toBe(13);
    expect(tickTuning(128).coyoteTicks).toBe(10);
    expect(tickTuning(128).gravity).toBe(4 * t.gravity);
    expect(tickTuning(256, TUNING)).toEqual(t);
    expect(TUNING.cornerPx).toBe(6);
  });
});

describe("tickTuning: the corner limit", () => {
  it("refuses a corner of BODY_PX - TILE_PX (8 px) or more, where the assists would need collision checks", () => {
    expect(tickTuning(256, { ...TUNING, cornerPx: 7 }).corner).toBe(fx(7));
    expect(() => tickTuning(256, { ...TUNING, cornerPx: 8 })).toThrow(
      new RangeError("tickTuning: cornerPx 8 must be under 8"),
    );
  });
});

/** test-room with its row-12 platform (x 128 to 224) moved to `row`; its top is then 272 - 16 × row px. */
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
/** Where a body ends after a held jump from the floor at x 236, moving left over the platform. */
const landsAt = (level: Level): Fx =>
  last(trace(restingSeat(fx(236), FLOOR_Y), 400, (i) => (i < 200 ? INPUT.jump | INPUT.left : 0), level)).y;

describe("stepBody: reach (design.md → Demo level: the ledge)", () => {
  it("lands on a ledge 80 px above the floor (5 tiles) with one jump", () => {
    expect(landsAt(withPlatformOn(12))).toBe(fx(192 - 24));
  });

  it("does not reach a ledge 96 px above the floor (6 tiles), the height that needs a carrier", () => {
    expect(landsAt(withPlatformOn(11))).toBe(FLOOR_Y);
  });
});

describe("stepBody: properties", () => {
  const inputs = fc.array(fc.integer({ min: 0, max: INPUT_MASK }), { maxLength: 400 });
  const view: Span = { lo: fx(40), hi: fx(400) };

  test.prop([inputs, fc.integer({ min: 40, max: 400 })])(
    "never overlaps a solid tile, leaves the view or exceeds the speed limits",
    (ticks, x) => {
      let s = restingSeat(fx(x), fx(100));
      for (const input of ticks) {
        s = stepBody(steps, t, s, input, view);
        expect(overlapsSolid(steps, bodyBox(s))).toBe(false);
        expect(s.x >= view.lo && s.x <= view.hi).toBe(true);
        expect(Math.abs(s.vx)).toBeLessThanOrEqual(t.runSpeed);
        expect(s.vy).toBeLessThanOrEqual(t.maxFallSpeed);
        expect(s.coyote >= 0 && s.coyote <= t.coyoteTicks && s.buffer >= 0 && s.buffer <= t.bufferTicks).toBe(true);
      }
    },
  );
});
