import { BUTTON, EMPTY, SUB, addSquare, step } from "@pet-game/probe-core";
import { describe, expect, it } from "vitest";
import en from "./messages/en.json" with { type: "json" };
import uk from "./messages/uk.json" with { type: "json" };
import { FIELD, SEAT_COLOURS, buttonOf, drawnSquares, texts } from "./view.ts";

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

describe("texts", () => {
  it("has the same IDs in both catalogs, all in the game's namespace, none empty", () => {
    expect(Object.keys(en).toSorted()).toEqual(Object.keys(uk).toSorted());
    for (const [id, text] of [...Object.entries(uk), ...Object.entries(en)]) {
      expect(id).toMatch(/^probe-realtime\.[a-z][A-Za-z]*\.[a-z][A-Za-z]*$/);
      expect(text.trim()).not.toBe("");
    }
  });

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
