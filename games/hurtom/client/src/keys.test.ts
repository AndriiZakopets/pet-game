import { INPUT } from "@pet-game/hurtom-core";
import { describe, expect, it } from "vitest";
import { KeyHold } from "./keys.ts";

const key = (code: string, modifiers: Partial<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean }> = {}) => ({
  code,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...modifiers,
});

describe("KeyHold", () => {
  it("holds a key's input from its press to its release, and combines keys", () => {
    const hold = new KeyHold();
    expect(hold.inputs()).toBe(0);
    expect(hold.press(key("ArrowRight"))).toBe(true);
    expect(hold.inputs()).toBe(INPUT.right);
    hold.press(key("Space"));
    expect(hold.inputs()).toBe(INPUT.right | INPUT.jump);
    hold.release("ArrowRight");
    expect(hold.inputs()).toBe(INPUT.jump);
    hold.release("Space");
    expect(hold.inputs()).toBe(0);
  });

  it("holds both layouts' keys as one input while either is down, and the other stays down alone", () => {
    const hold = new KeyHold();
    hold.press(key("ArrowLeft"));
    hold.press(key("KeyA"));
    expect(hold.inputs()).toBe(INPUT.left);
    hold.release("ArrowLeft");
    expect(hold.inputs()).toBe(INPUT.left);
    hold.release("KeyA");
    expect(hold.inputs()).toBe(0);
  });

  it("ignores a key the game does not use, and one with a modifier, which stay the browser's", () => {
    const hold = new KeyHold();
    expect(hold.press(key("Escape"))).toBe(false);
    expect(hold.press(key("Tab"))).toBe(false);
    expect(hold.press(key("ArrowLeft", { altKey: true }))).toBe(false);
    expect(hold.press(key("KeyD", { ctrlKey: true }))).toBe(false);
    expect(hold.inputs()).toBe(0);
  });

  it("lets go of everything when focus leaves the field, so a key held then does not stick", () => {
    const hold = new KeyHold();
    hold.press(key("ArrowRight"));
    hold.press(key("KeyW"));
    // Esc opens the menu with both held: focus moves into the dialog and the field blurs.
    hold.releaseAll();
    expect(hold.inputs()).toBe(0);
    // The keys' release goes to the dialog; nothing is left to hear it, and nothing is held.
    hold.release("ArrowRight");
    expect(hold.inputs()).toBe(0);
    // Back in the field, a key pressed anew is held again.
    hold.press(key("ArrowLeft"));
    expect(hold.inputs()).toBe(INPUT.left);
  });

  it("releases a key even when a modifier is down at its release", () => {
    const hold = new KeyHold();
    hold.press(key("KeyD"));
    hold.release("KeyD"); // the release carries a code only, whatever the modifiers
    expect(hold.inputs()).toBe(0);
  });
});
