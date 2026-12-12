import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { type Camera, inView, initCamera, stepCamera, viewSpan } from "./camera.ts";
import { type Fx, fx } from "./fixed.ts";
import type { Level } from "./level.ts";
import { levelById } from "./levels/index.ts";

const levelOf = (id: string): Level => {
  const level = levelById(id);
  if (level === undefined) throw new Error(`no level ${id}`);
  return level;
};
// test-steps is 48 tiles (768 px) wide: the camera's left edge runs from 0 to 256 px.
const wide = levelOf("test-steps");
// test-room is exactly one view wide: the camera stays at 0.
const room = levelOf("test-room");
const SPEED = fx(2);
const xs = (...px: number[]): Fx[] => px.map((p) => fx(p));
const at = (x: number): Camera => ({ x: fx(x) });

describe("viewSpan and inView", () => {
  it("give the left edges of bodies wholly inside the 512 px view", () => {
    expect(viewSpan(at(100))).toEqual({ lo: fx(100), hi: fx(588) });
    expect([99, 100, 588, 589].map((x) => inView(at(100), fx(x)))).toEqual([false, true, true, false]);
  });
});

describe("initCamera", () => {
  it("centres the bodies' mean x, clamped to the level's ends", () => {
    // Mean left edge 300: centred at 300 + 12 - 256 = 56.
    expect(initCamera(wide, xs(200, 400))).toEqual(at(56));
    expect(initCamera(wide, xs(24, 56))).toEqual(at(0));
    expect(initCamera(wide, xs(700, 740))).toEqual(at(256));
    expect(initCamera(room, xs(300))).toEqual(at(0));
  });

  it("keeps every body in view even when the mean is off-centre", () => {
    // Mean 216 would put the camera at 0, but the body at 600 needs a left edge of at least 112.
    const camera = initCamera(wide, xs(120, 120, 120, 120, 600));
    expect(camera).toEqual(at(112));
  });

  it("starts at the level's left end with no bodies", () => {
    expect(initCamera(wide, [])).toEqual(at(0));
  });
});

describe("stepCamera", () => {
  it("moves toward the centre of the bodies at most its speed a tick", () => {
    expect(stepCamera(wide, at(0), xs(400, 480), SPEED)).toEqual(at(2));
    expect(stepCamera(wide, at(100), xs(300, 320), SPEED)).toEqual(at(98));
    expect(stepCamera(wide, at(100), xs(300, 320), fx(100))).toEqual(at(66));
    expect(stepCamera(wide, at(65), xs(300, 320), SPEED)).toEqual(at(66));
    expect(stepCamera(wide, at(67), xs(300, 320), SPEED)).toEqual(at(66));
  });

  it("stays inside the level", () => {
    expect(stepCamera(wide, at(256), xs(740), fx(100))).toEqual(at(256));
    expect(stepCamera(wide, at(0), xs(16), fx(100))).toEqual(at(0));
    expect(stepCamera(room, at(0), xs(400), fx(100))).toEqual(at(0));
  });

  it("never pushes a body out of view: a body at an edge holds it there", () => {
    // Six bodies at the right edge pull it right, the one at the left edge holds it.
    expect(stepCamera(wide, at(100), xs(100, 588, 588, 588, 588, 588), SPEED)).toEqual(at(100));
    expect(stepCamera(wide, at(100), xs(101, 588, 588), SPEED)).toEqual(at(101));
    // And the other way round.
    expect(stepCamera(wide, at(100), xs(100, 100, 100, 588), SPEED)).toEqual(at(100));
  });

  it("holds with no bodies", () => {
    expect(stepCamera(wide, at(40), [], SPEED)).toEqual(at(40));
  });

  const camera = fc.integer({ min: 0, max: 256 });
  test.prop([camera, fc.array(fc.integer({ min: 0, max: 488 }), { minLength: 1, maxLength: 8 })])(
    "keeps every body in view, inside the level, moving at most its speed",
    (x, offsets) => {
      const bodies = offsets.map((o) => fx(x + o));
      const next = stepCamera(wide, at(x), bodies, SPEED);
      expect(bodies.every((b) => inView(next, b))).toBe(true);
      expect(next.x >= 0 && next.x <= fx(256)).toBe(true);
      expect(Math.abs(next.x - fx(x))).toBeLessThanOrEqual(SPEED);
    },
  );
});
