// The freeze against the base: new versions may be added, released fixtures never change.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURE_SETS, frozenProblems } from "./frozen.ts";

const BASE = { "protocol/v1/game.json": "aa", "snapshot/v1/state.json": "bb" };

describe("frozenProblems", () => {
  it("lets a new version in: new files and new keys only", () => {
    expect(frozenProblems([], BASE, { ...BASE, "protocol/v2/game.json": "cc" })).toEqual([]);
    expect(frozenProblems([], {}, BASE)).toEqual([]); // before the fixtures existed
  });

  it("finds a modified, deleted or renamed fixture file", () => {
    const changes = [
      { status: "M", path: "tests/release/fixtures/protocol/v1/game.json" },
      { status: "D", path: "tests/release/fixtures/snapshot/v1/state.json" },
      {
        status: "R100",
        path: "tests/release/fixtures/protocol/v1/control.json → tests/release/fixtures/protocol/v1/c.json",
      },
      { status: "A", path: "tests/release/fixtures/protocol/v2/game.json" },
    ];
    expect(frozenProblems(changes, BASE, BASE)).toEqual([
      "tests/release/fixtures/protocol/v1/game.json: modified, but released fixtures never change",
      "tests/release/fixtures/snapshot/v1/state.json: deleted, but released fixtures never change",
      "tests/release/fixtures/protocol/v1/control.json → tests/release/fixtures/protocol/v1/c.json: renamed, but released fixtures never change",
    ]);
  });

  it("finds a released hash that changed or went away, even with its file edited to match", () => {
    expect(frozenProblems([], BASE, { "protocol/v1/game.json": "zz" })).toEqual([
      "released.json: protocol/v1/game.json has another hash than at the base",
      "released.json: snapshot/v1/state.json was removed",
    ]);
  });
});

describe("FIXTURE_SETS", () => {
  it("freezes the release suite's fixtures and Hurtom's snapshot codec fixtures, each with its released.json", () => {
    expect(FIXTURE_SETS).toEqual([
      { dir: "tests/release/fixtures", kinds: ["protocol", "snapshot"] },
      { dir: "games/hurtom/core/fixtures/codec", kinds: ["snapshot"] },
    ]);
    const root = resolve(import.meta.dirname, "../../../..");
    for (const { dir } of FIXTURE_SETS) expect(existsSync(resolve(root, dir, "released.json"))).toBe(true);
  });
});
