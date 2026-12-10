import { describe, expect, it } from "vitest";
import { markPressStyle, PRESS_STYLE_ID, type MarkerDocument } from "./press-style.ts";

function fakeDocument(): MarkerDocument<{ id: string }> & { nodes: { id: string }[] } {
  const nodes: { id: string }[] = [];
  return {
    nodes,
    getElementById: (id) => nodes.find((n) => n.id === id) ?? null,
    createElement: () => ({ id: "" }),
    head: { append: (node) => nodes.push(node) },
  };
}

describe("markPressStyle", () => {
  it("adds one marker with React Aria's id, also when called twice", () => {
    const doc = fakeDocument();
    markPressStyle(doc);
    markPressStyle(doc);
    expect(doc.nodes).toEqual([{ id: PRESS_STYLE_ID }]);
  });
});
