/**
 * The levels this build knows, by id, compiled once when the module loads. Pure: compiling is a
 * function of the data, and a level that fails to compile fails the import (and every test).
 */
import { type Level, type LevelData, compileLevel } from "../level.ts";
import { testPit } from "./test-pit.ts";
import { testRoom } from "./test-room.ts";
import { testSteps } from "./test-steps.ts";

/** Every level as data, in a fixed order. */
export const LEVEL_DATA: readonly LevelData[] = [testRoom, testSteps, testPit];

/** Compiles levels by id; throws naming the first level that does not compile and its problems. */
export function compileLevels(list: readonly LevelData[]): ReadonlyMap<string, Level> {
  return new Map(
    list.map((data) => {
      const result = compileLevel(data);
      if (!result.ok) throw new Error(`level ${data.id}: ${result.problems.join("; ")}`);
      return [data.id, result.level];
    }),
  );
}

const LEVELS = compileLevels(LEVEL_DATA);

/** The compiled level with this id, or `undefined`. */
export const levelById = (id: string): Level | undefined => LEVELS.get(id);
