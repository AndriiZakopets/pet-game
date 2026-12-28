import {
  BODY_PX,
  INPUT,
  LEVEL_DATA,
  TICK_TUNING,
  add,
  compileLevel,
  fx,
  levelById,
  toNumber,
} from "@pet-game/hurtom-core";
import { createHurtomGame, hurtomGame, levelOf } from "@pet-game/hurtom-definition";
import en from "@pet-game/hurtom-manifest/messages/en.json" with { type: "json" };
import uk from "@pet-game/hurtom-manifest/messages/uk.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import {
  BACKING_MAX_PIXELS,
  LABEL_GAP,
  LABEL_LINE,
  LABEL_MAX_WIDTH,
  type LabelBox,
  SEAT_COLOURS,
  VIEW,
  backingSize,
  fitLabel,
  inputOf,
  labelFitter,
  placeLabels,
  sceneOf,
  roundResultOf,
  seatColour,
  solidRuns,
  texts,
} from "./view.ts";

describe("inputOf", () => {
  it.each([
    ["ArrowLeft", INPUT.left],
    ["KeyA", INPUT.left],
    ["ArrowRight", INPUT.right],
    ["KeyD", INPUT.right],
    ["ArrowUp", INPUT.jump],
    ["KeyW", INPUT.jump],
    ["Space", INPUT.jump],
    ["ArrowDown", INPUT.interact],
    ["KeyE", INPUT.interact],
    ["KeyQ", 0],
    ["Enter", 0],
    ["Tab", 0],
  ])("maps %s to %i", (code, bit) => {
    expect(inputOf({ code, altKey: false, ctrlKey: false, metaKey: false })).toBe(bit);
  });

  it.each([
    ["Alt", { altKey: true, ctrlKey: false, metaKey: false }],
    ["Ctrl", { altKey: false, ctrlKey: true, metaKey: false }],
    ["Meta", { altKey: false, ctrlKey: false, metaKey: true }],
  ])("leaves a key with %s held to the browser", (_name, modifiers) => {
    for (const code of ["ArrowLeft", "KeyD", "KeyE", "Space"]) expect(inputOf({ code, ...modifiers })).toBe(0);
  });
});

describe("solidRuns", () => {
  it("merges each row's solid tiles into runs covering exactly the solid tiles", () => {
    const level = levelById("test-room");
    if (level === undefined) throw new Error("test-room missing");
    const runs = solidRuns(level);
    const covered = new Set(
      runs.flatMap((r) => Array.from({ length: r.w / 16 }, (_, k) => `${r.x / 16 + k},${r.y / 16}`)),
    );
    const solid = level.tiles.flatMap((t, i) => (t === 1 ? [`${i % level.cols},${Math.floor(i / level.cols)}`] : []));
    expect([...covered].toSorted()).toEqual(solid.toSorted());
    expect(solidRuns(level)).toBe(runs); // computed once per level
    // test-room's floor is one run the width of the level.
    expect(runs).toContainEqual({ x: 0, y: 17 * 16, w: level.cols * 16, h: 16 });
  });

  it("leaves the demo level's pit out of its floor, which is wider than the view", () => {
    const demo = levelOf(hurtomGame.initialState());
    const floor = solidRuns(demo).filter((r) => r.y === 17 * 16);
    expect(floor).toEqual([
      { x: 0, y: 272, w: 21 * 16, h: 16 },
      { x: 25 * 16, y: 272, w: (demo.cols - 25) * 16, h: 16 },
    ]);
    expect(demo.cols * 16).toBeGreaterThan(VIEW.width);
  });
});

describe("sceneOf", () => {
  const start = hurtomGame.addPlayer(hurtomGame.addPlayer(hurtomGame.initialState(), 0), 1);
  const after = hurtomGame.step(start, [INPUT.right, 0]);
  const level = levelOf(start);

  it("draws each body in play between two ticks, in pixels", () => {
    const [a0, b0] = start.seats;
    const a1 = after.seats[0];
    if (a0 === undefined || b0 === undefined || a1 === undefined) throw new Error("no seat");
    const half = sceneOf(level, start, after, 0.5);
    expect(half.bodies.map((b) => b.seat)).toEqual([0, 1]);
    expect(half.bodies[0]?.x).toBeCloseTo((toNumber(a0.x) + toNumber(a1.x)) / 2, 9);
    expect(half.bodies[1]).toEqual({ seat: 1, x: toNumber(b0.x), y: toNumber(b0.y), w: BODY_PX, h: BODY_PX });
    expect(sceneOf(level, start, after, 0).bodies[0]?.x).toBe(toNumber(a0.x));
    expect(sceneOf(level, start, after, 1).bodies[0]?.x).toBe(toNumber(a1.x));
  });

  it("draws no vacant or waiting seat, and a body new in play where it is", () => {
    const vacated = hurtomGame.removePlayer(after, 1);
    expect(sceneOf(level, after, vacated, 0.5).bodies.map((b) => b.seat)).toEqual([0]);
    const waiting = hurtomGame.addPlayer(vacated, 1); // mid-level: waits for the respawn point
    expect(sceneOf(level, vacated, waiting, 0.5).bodies.map((b) => b.seat)).toEqual([0]);
    let state = waiting;
    while (state.seats[1]?.fallen !== 0) state = hurtomGame.step(state, []);
    const prev = hurtomGame.removePlayer(state, 1);
    const seat = state.seats[1];
    if (seat === undefined) throw new Error("no seat 1");
    expect(sceneOf(level, prev, state, 0.25).bodies[1]?.x).toBe(toNumber(seat.x));
  });

  it("shows the exit, the plates and the gates' solid parts as the objects stand", () => {
    const game = createHurtomGame("test-steps");
    const steps = levelById("test-steps");
    if (steps === undefined) throw new Error("test-steps missing");
    const state = game.addPlayer(game.initialState(), 0);
    const closed = sceneOf(steps, state, state, 1);
    expect(closed.exit).toEqual({ x: 640, y: 208, w: 96, h: 64 });
    expect(closed.plates).toEqual([
      { x: 560, y: 268, w: 24, h: 4, on: false },
      { x: 260, y: 268, w: 24, h: 4, on: false },
    ]);
    // Each gate's whole frame stays in the scene, so an open gate still shows where it stands.
    expect(closed.gates).toEqual([
      { frame: { x: 592, y: 0, w: 16, h: 272 }, solid: { x: 592, y: 0, w: 16, h: 272 } },
      { frame: { x: 336, y: 0, w: 16, h: 200 }, solid: { x: 336, y: 0, w: 16, h: 200 } },
    ]);
    expect(closed.buttons).toEqual([]);
    const open = { ...state, objects: [1, TICK_TUNING.gateTicks, 1, TICK_TUNING.gateTicks >> 1] };
    const scene = sceneOf(steps, open, open, 1);
    // A plate that is on is drawn pressed: the lower half of its box, so not by colour alone.
    expect(scene.plates).toEqual([
      { x: 560, y: 270, w: 24, h: 2, on: true },
      { x: 260, y: 270, w: 24, h: 2, on: true },
    ]);
    expect(scene.gates).toEqual([
      { frame: { x: 592, y: 0, w: 16, h: 272 }, solid: null },
      { frame: { x: 336, y: 0, w: 16, h: 200 }, solid: { x: 336, y: 0, w: 16, h: 100 } },
    ]);
  });

  it("links each plate to the gate it opens with a line from the plate's near edge to the gate's", () => {
    const game = createHurtomGame("test-steps");
    const steps = levelById("test-steps");
    if (steps === undefined) throw new Error("test-steps missing");
    const state = game.addPlayer(game.initialState(), 0);
    // test-steps: the plate at 560 opens the gate at 592; the plate at 260 opens the gate at 336,
    // which hangs from the ceiling to y 200, above the plate: the line turns up under the gate.
    expect(sceneOf(steps, state, state, 1).links).toEqual([
      {
        points: [
          { x: 584, y: 270 },
          { x: 592, y: 270 },
        ],
        on: false,
      },
      {
        points: [
          { x: 284, y: 270 },
          { x: 344, y: 270 },
          { x: 344, y: 200 },
        ],
        on: false,
      },
    ]);
    const pressed = { ...state, objects: [1, 0, 0, 0] };
    expect(sceneOf(steps, pressed, pressed, 1).links.map((l) => l.on)).toEqual([true, false]);
  });

  it("links both of the demo's buttons to its gate, one from the shelf and one from beyond the gate", () => {
    const demo = levelById("demo");
    if (demo === undefined) throw new Error("demo missing");
    const state = hurtomGame.addPlayer(hurtomGame.initialState(), 0);
    const { links, gates } = sceneOf(demo, state, state, 1);
    const gate = gates[0]?.frame;
    if (gate === undefined) throw new Error("no gate");
    expect(links).toHaveLength(2);
    for (const { points } of links) {
      const end = points.at(-1);
      // Each line ends on the gate's near edge.
      expect(end?.x === gate.x || end?.x === gate.x + gate.w).toBe(true);
      expect(end?.y).toBeGreaterThanOrEqual(gate.y);
      expect(end?.y).toBeLessThanOrEqual(gate.y + gate.h);
    }
  });

  it("draws a button that is on pressed, as a plate", () => {
    const data = LEVEL_DATA.find((l) => l.id === "test-room");
    if (data === undefined) throw new Error("test-room missing");
    const compiled = compileLevel({
      ...data,
      objects: [
        { kind: "button", id: "b", x: 300, y: 256, w: 16, h: 16, links: ["g"] },
        { kind: "gate", id: "g", x: 350, y: 0, w: 16, h: 100 },
      ],
    });
    if (!compiled.ok) throw new Error(compiled.problems.join("; "));
    const state = { ...start, objects: [1, 0] };
    expect(sceneOf(compiled.level, state, state, 1).buttons).toEqual([{ x: 300, y: 264, w: 16, h: 8, on: true }]);
    const off = { ...start, objects: [0, 0] };
    expect(sceneOf(compiled.level, off, off, 1).buttons).toEqual([{ x: 300, y: 256, w: 16, h: 16, on: false }]);
  });

  it("follows the camera between two ticks", () => {
    const moved = { ...after, camera: { ...after.camera, x: add(after.camera.x, fx(10)) } };
    expect(sceneOf(level, after, moved, 0.5).cameraX).toBeCloseTo(toNumber(after.camera.x) + 5, 9);
  });
});

// The catalogs themselves (same IDs in both, in the namespace, none empty) are the conformance
// kit's to check, in `@pet-game/hurtom-definition`.
describe("texts", () => {
  it("speaks the locale, and Ukrainian for any other", () => {
    expect(texts("en").label).toBe(en["hurtom.game.label"]);
    expect(texts("uk").help).toBe(uk["hurtom.game.help"]);
    expect(texts("en").resultValue).toBe(en["hurtom.results.value"]);
    expect(texts("de")).toEqual(texts("uk"));
  });
});

describe("roundResultOf (#301)", () => {
  it("is null while the level is played, then its time in ms and each player's respawns", () => {
    const room = createHurtomGame("test-room");
    let state = room.addPlayer(room.addPlayer(room.initialState(), 0), 1);
    expect(roundResultOf(state)).toBeNull();
    while (state.doneTick === 0) state = room.step(state, [INPUT.right, INPUT.right]);
    state = { ...state, seats: state.seats.map((s, seat) => (seat === 1 ? { ...s, respawns: 2 } : s)) };
    expect(roundResultOf(state)).toEqual({
      timeMs: Math.round((state.doneTick * 1_000) / 256),
      players: [
        { seat: 0, value: 0 },
        { seat: 1, value: 2 },
      ],
    });
  });
});

it("is the level's view and has a colour for every seat", () => {
  expect(VIEW).toEqual({ width: 512, height: 288 });
  expect(SEAT_COLOURS).toHaveLength(8);
});

it("gives the shell each seat's colour, and none for a seat the game does not have", () => {
  SEAT_COLOURS.forEach((colour, seat) => expect(seatColour(seat)).toBe(colour));
  expect(seatColour(8)).toBeNull();
  expect(seatColour(-1)).toBeNull();
});

/** One pixel per UTF-16 unit stands in for the canvas's `measureText`. */
const measure = (text: string) => text.length;

describe("fitLabel", () => {
  it("keeps a name that fits and cuts a long one to the longest start that fits, with an ellipsis", () => {
    expect(fitLabel("Оля", 10, measure)).toBe("Оля");
    expect(fitLabel("abcdefghijk", 10, measure)).toBe("abcdefghi…");
    expect(fitLabel("abcd efghijk", 6, measure)).toBe("abcd…");
    expect(fitLabel("abcdef", 1, measure)).toBe("…");
  });

  it("never splits a grapheme, and keeps markup as characters", () => {
    expect(fitLabel("ab👍🏽cdef", 5, measure)).toBe("ab…");
    expect(fitLabel("<b>x</b>", 100, measure)).toBe("<b>x</b>");
  });
});

const box = (seat: number, centerX: number, top: number, width: number): LabelBox => ({ seat, centerX, top, width });

describe("placeLabels", () => {
  it("centres each nickname over its body, moves one that would touch its neighbour up a line", () => {
    expect(placeLabels([box(0, 100, 200, 30), box(1, 300, 200, 30)], 512)).toEqual([
      { seat: 0, x: 100, y: 200 - LABEL_GAP },
      { seat: 1, x: 300, y: 200 - LABEL_GAP },
    ]);
    const [left, right] = placeLabels([box(1, 120, 200, 60), box(0, 100, 200, 60)], 512);
    expect(left).toEqual({ seat: 0, x: 100, y: 200 - LABEL_GAP });
    expect(right).toEqual({ seat: 1, x: 120, y: 200 - LABEL_GAP - LABEL_LINE });
  });

  it("keeps a nickname inside the view at either edge", () => {
    expect(placeLabels([box(0, 10, 200, 60)], 512)[0]?.x).toBe(30);
    expect(placeLabels([box(0, 505, 200, 60)], 512)[0]?.x).toBe(482);
  });
});

describe("backingSize", () => {
  it("is the shown size in device pixels, so text and edges are drawn at the display's resolution", () => {
    expect(backingSize(512, 288, 1)).toEqual({ width: 512, height: 288 });
    expect(backingSize(928, 522, 2)).toEqual({ width: 1856, height: 1044 });
    expect(backingSize(1000, 562.5, 1.25)).toEqual({ width: 1250, height: 703 });
  });

  it("is bounded, keeping the shown aspect ratio, so a 4K screen stays fast", () => {
    const big = backingSize(1920, 1080, 2);
    expect(big.width * big.height).toBeLessThanOrEqual(BACKING_MAX_PIXELS);
    expect(big.width / big.height).toBeCloseTo(16 / 9, 2);
    expect(big).toEqual({ width: 2560, height: 1440 });
  });

  it("falls back to one pixel per CSS pixel, and at least one pixel, for a hidden canvas or a missing ratio", () => {
    expect(backingSize(0, 0, 2)).toEqual({ width: 1, height: 1 });
    expect(backingSize(512, 288, Number.NaN)).toEqual({ width: 512, height: 288 });
    expect(backingSize(512, 288, 0)).toEqual({ width: 512, height: 288 });
  });
});

describe("labelFitter", () => {
  it("fits each nickname once, in the first frame that draws it", () => {
    let measures = 0;
    const fit = labelFitter(10, (text) => {
      measures++;
      return text.length;
    });
    expect(fit("Оля")).toEqual({ text: "Оля", width: 3 });
    expect(fit("abcdefghijk")).toEqual({ text: "abcdefghi…", width: 10 });
    const first = measures;
    for (let frame = 0; frame < 60; frame++) {
      expect(fit("Оля")).toEqual({ text: "Оля", width: 3 });
      expect(fit("abcdefghijk")).toEqual({ text: "abcdefghi…", width: 10 });
    }
    expect(measures).toBe(first);
    fit("Андрій"); // a player who joins mid-game is fitted when first drawn
    expect(measures).toBeGreaterThan(first);
  });
});

/** Whether two placed labels' boxes overlap (or come closer than touching). */
const overlap = (a: { x: number; y: number; w: number }, b: { x: number; y: number; w: number }) =>
  Math.abs(a.y - b.y) < LABEL_LINE && Math.abs(a.x - b.x) < (a.w + b.w) / 2;

describe("placeLabels with eight players", () => {
  it.each([
    ["side by side", (i: number) => ({ centerX: 200 + i * BODY_PX, top: 256 })],
    ["in a tower", (i: number) => ({ centerX: 200, top: 256 - i * BODY_PX })],
    ["in two towers", (i: number) => ({ centerX: 200 + (i % 2) * BODY_PX, top: 256 - (i >> 1) * BODY_PX })],
    ["at the view's edge", (i: number) => ({ centerX: 4 + i * BODY_PX, top: 256 })],
  ])("never draws two nicknames over each other, standing %s", (_name, at) => {
    const boxes = Array.from({ length: 8 }, (_, seat) => ({ seat, ...at(seat), width: LABEL_MAX_WIDTH }));
    const placed = placeLabels(boxes, VIEW.width).map((p) => ({ ...p, w: LABEL_MAX_WIDTH }));
    expect(placed).toHaveLength(8);
    for (const [i, a] of placed.entries())
      for (const b of placed.slice(i + 1)) expect(overlap(a, b), `seats ${a.seat} and ${b.seat}`).toBe(false);
  });
});
