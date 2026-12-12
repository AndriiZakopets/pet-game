import { BUTTON, EMPTY, SUB, addSquare, step } from "@pet-game/probe-core";
import { describe, expect, it } from "vitest";
import en from "@pet-game/probe-manifest/messages/probe-realtime/en.json" with { type: "json" };
import uk from "@pet-game/probe-manifest/messages/probe-realtime/uk.json" with { type: "json" };
import {
  FIELD,
  LABEL_GAP,
  LABEL_LINE,
  type LabelBox,
  SEAT_COLOURS,
  buttonOf,
  drawnSquares,
  fitLabel,
  placeLabels,
  texts,
} from "./view.ts";

describe("buttonOf", () => {
  it.each([
    ["ArrowLeft", BUTTON.left],
    ["KeyA", BUTTON.left],
    ["ArrowRight", BUTTON.right],
    ["KeyD", BUTTON.right],
    ["ArrowUp", BUTTON.jump],
    ["KeyW", BUTTON.jump],
    ["Space", BUTTON.jump],
    ["KeyQ", 0],
    ["Enter", 0],
  ])("maps %s to %i", (code, bit) => {
    expect(buttonOf({ code, altKey: false, ctrlKey: false, metaKey: false })).toBe(bit);
  });

  it.each([
    ["Alt", { altKey: true, ctrlKey: false, metaKey: false }],
    ["Ctrl", { altKey: false, ctrlKey: true, metaKey: false }],
    ["Meta", { altKey: false, ctrlKey: false, metaKey: true }],
  ])("leaves a key with %s held to the browser", (_name, modifiers) => {
    for (const code of ["ArrowLeft", "KeyD", "KeyA", "Space"]) expect(buttonOf({ code, ...modifiers })).toBe(0);
  });
});

describe("drawnSquares", () => {
  const before = addSquare(addSquare(EMPTY, 0), 1);
  const after = step(before, [BUTTON.right, 0]);

  it("interpolates between two ticks, in pixels", () => {
    const [a0] = before.squares;
    const [a1] = after.squares;
    if (a0 === undefined || a1 === undefined) throw new Error("no square");
    const half = drawnSquares(before, after, 0.5);
    expect(half[0]?.x).toBeCloseTo((a0.x + a1.x) / 2 / SUB, 9);
    expect(drawnSquares(before, after, 0)[0]?.x).toBe(a0.x / SUB);
    expect(drawnSquares(before, after, 1)[0]?.x).toBe(a1.x / SUB);
  });

  it("draws a square new in the current tick where it is", () => {
    const joined = addSquare(after, 2);
    const drawn = drawnSquares(after, joined, 0.5);
    expect(drawn.map((s) => s.seat)).toEqual([0, 1, 2]);
    expect(drawn[2]?.x).toBe((joined.squares[2]?.x ?? 0) / SUB);
  });
});

// The catalogs themselves (same IDs in both, in the namespace, none empty) are the conformance
// kit's to check, in `@pet-game/probe-definition`.
describe("texts", () => {
  it("speaks the locale, and Ukrainian for any other", () => {
    expect(texts("en").label).toBe(en["probe-realtime.game.label"]);
    expect(texts("uk").help).toBe(uk["probe-realtime.game.help"]);
    expect(texts("de")).toEqual(texts("uk"));
  });
});

it("fits the room and has a colour for every seat", () => {
  expect(FIELD).toEqual({ width: 960, height: 400, floorY: 360 });
  expect(SEAT_COLOURS).toHaveLength(8);
});

/** One pixel per UTF-16 unit stands in for the canvas's `measureText`. */
const measure = (text: string) => text.length;

describe("fitLabel", () => {
  it("keeps a name that fits", () => {
    expect(fitLabel("Оля", 10, measure)).toBe("Оля");
    expect(fitLabel("abcdefghij", 10, measure)).toBe("abcdefghij");
  });

  it("cuts a long name to the longest start that fits, with an ellipsis", () => {
    expect(fitLabel("abcdefghijk", 10, measure)).toBe("abcdefghi…");
  });

  it("drops a space left before the ellipsis", () => {
    expect(fitLabel("abcd efghijk", 6, measure)).toBe("abcd…");
  });

  it("never splits a grapheme: an emoji with a skin tone, or a letter with a combining mark", () => {
    expect(fitLabel("ab👍🏽cdef", 5, measure)).toBe("ab…");
    expect(fitLabel("abe\u0301fgh", 5, measure)).toBe("abe\u0301…");
  });

  it("gives the ellipsis alone when nothing else fits", () => {
    expect(fitLabel("abcdef", 1, measure)).toBe("…");
  });

  it("returns the name as text, unchanged in form: markup stays characters", () => {
    expect(fitLabel("<b>x</b>", 100, measure)).toBe("<b>x</b>");
  });
});

const box = (seat: number, centerX: number, top: number, width: number): LabelBox => ({ seat, centerX, top, width });

describe("placeLabels", () => {
  it("centres each nickname over its square, just above it", () => {
    expect(placeLabels([box(0, 300, 400, 50), box(1, 600, 400, 50)], 960)).toEqual([
      { seat: 0, x: 300, y: 400 - LABEL_GAP },
      { seat: 1, x: 600, y: 400 - LABEL_GAP },
    ]);
  });

  it("moves a nickname that would touch its neighbour's up a line", () => {
    const [left, right] = placeLabels([box(1, 340, 400, 100), box(0, 300, 400, 100)], 960);
    expect(left).toEqual({ seat: 0, x: 300, y: 400 - LABEL_GAP });
    expect(right).toEqual({ seat: 1, x: 340, y: 400 - LABEL_GAP - LABEL_LINE });
  });

  it("keeps a nickname inside the field at either edge", () => {
    expect(placeLabels([box(0, 20, 400, 100)], 960)[0]?.x).toBe(50);
    expect(placeLabels([box(0, 950, 400, 100)], 960)[0]?.x).toBe(910);
  });

  it("never lets two nicknames overlap, for any eight squares", () => {
    let seed = 1;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    for (let run = 0; run < 500; run++) {
      const boxes = Array.from({ length: 8 }, (_, seat) =>
        box(seat, 20 + random() * 920, 100 + Math.floor(random() * 8) * 40, 10 + random() * 110),
      );
      const placed = placeLabels(boxes, 960);
      for (const a of placed)
        for (const b of placed) {
          if (a.seat >= b.seat) continue;
          const wa = boxes[a.seat]?.width ?? 0;
          const wb = boxes[b.seat]?.width ?? 0;
          const apart = Math.abs(a.x - b.x) >= (wa + wb) / 2 || Math.abs(a.y - b.y) >= LABEL_LINE;
          expect({ a, b, wa, wb, apart }).toEqual({ a, b, wa, wb, apart: true });
        }
    }
  });
});
