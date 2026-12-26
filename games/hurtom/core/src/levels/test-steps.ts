// A test level (#65): one and a half views wide, with floating steps up to a ledge beside a wall too
// high to jump, an overhang and two plates with their gates (#70): one by the spawn points that
// opens a gate hanging over the steps (so random play in the egress test and the benchmark presses
// it), one on the far side that opens a gate as high as the view. Not a level players see.
import type { LevelData } from "../level.ts";

export const testSteps: LevelData = {
  formatVersion: 2,
  id: "test-steps",
  tiles: [
    "#..............................................#",
    "#..............................................#",
    "#..............................................#",
    "#..............................................#",
    "#..............................................#",
    "#..............................................#",
    "#.............................#................#",
    "#.............................#................#",
    "#.............................#................#",
    "#.............................#................#",
    "#.....#######.................#................#",
    "#.............................#................#",
    "#.........................##..#................#",
    "#.......................##....#................#",
    "#.....................##......#................#",
    "#...................##........#................#",
    "#.................##..........#................#",
    "################################################",
  ],
  spawns: [24, 56, 88, 120, 152, 184, 216, 248].map((x) => ({ x, y: 248 })),
  // Spawn points cover the camera's left edge up to 248 px; this one covers it to the end (256 px).
  respawns: [{ x: 256, y: 248 }],
  exit: { x: 640, y: 208, w: 96, h: 64 },
  objects: [
    { kind: "plate", id: "p1", x: 560, y: 268, w: 24, h: 4, links: ["g1"] },
    { kind: "gate", id: "g1", x: 592, y: 0, w: 16, h: 272 },
    { kind: "plate", id: "p2", x: 260, y: 268, w: 24, h: 4, links: ["g2"] },
    { kind: "gate", id: "g2", x: 336, y: 0, w: 16, h: 200 },
  ],
};
