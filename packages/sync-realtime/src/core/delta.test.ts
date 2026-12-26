// The delta history both sides keep and the server's choice of a connection's base (#69).
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { DELTA_HISTORY, chooseBase, remember } from "./delta.ts";

describe("snapshot history", () => {
  test.prop([fc.integer({ min: 1, max: 3 * DELTA_HISTORY })])(
    "keeps the latest DELTA_HISTORY snapshots, oldest first",
    (count) => {
      let history: ReadonlyMap<number, string> = new Map();
      for (let tick = 1; tick <= count; tick++) history = remember(history, tick * 2, `s${tick}`);
      const kept = Math.min(count, DELTA_HISTORY);
      expect([...history.keys()]).toEqual(Array.from({ length: kept }, (_, i) => (count - kept + 1 + i) * 2));
      expect(history.get(count * 2)).toBe(`s${count}`);
    },
  );

  it("never changes the history it was given", () => {
    const one = remember(new Map(), 1, "a");
    remember(one, 2, "b");
    expect([...one]).toEqual([[1, "a"]]);
  });
});

describe("chooseBase", () => {
  const history = remember(remember(remember(new Map(), 10, "a"), 12, "b"), 14, "c");

  it("takes the acknowledged snapshot when the server holds it and sent it to this connection", () => {
    expect(chooseBase(history, 12, 10, 16)).toBe(12);
    expect(chooseBase(history, 14, 14, 16)).toBe(14);
  });

  it.each([
    ["no acknowledgement yet (a new connection)", undefined, 10, 16],
    ["nothing sent to the connection yet", 12, undefined, 16],
    ["a tick before the connection's first snapshot (the client mounted before a move)", 10, 12, 16],
    ["a tick that is no snapshot the server holds", 11, 10, 16],
    ["a tick that left the history", 8, 2, 16],
    ["the snapshot's own tick", 14, 10, 14],
  ])("gives a keyframe for %s", (_name, ack, firstSent, tick) => {
    expect(chooseBase(history, ack, firstSent, tick)).toBeNull();
  });
});
