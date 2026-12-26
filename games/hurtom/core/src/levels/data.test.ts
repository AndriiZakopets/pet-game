import { describe, expect, it } from "vitest";
import { compileLevels } from "./index.ts";
import steps from "./data/steps.ts";
import { testSteps } from "./test-steps.ts";

// The level data that games/hurtom/levels generates from Tiled maps (#292) is typed LevelData, so one
// import and an entry in `LEVEL_DATA` is all a level needs to be registered; `tsc -b` checks this file.
describe("the generated level data", () => {
  it("is LevelData that the level list takes as it is", () => {
    const levels = compileLevels([steps, testSteps]);
    expect([...levels.keys()]).toEqual(["steps", "test-steps"]);
  });

  it("is test-steps redrawn in Tiled: the same Level under another id", () => {
    const [redrawn, handWritten] = [compileLevels([steps]).get("steps"), compileLevels([testSteps]).get("test-steps")];
    expect(redrawn).toEqual({ ...handWritten, id: "steps" });
  });
});
