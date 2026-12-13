import { describe, expect, it } from "vitest";
import { ANNOUNCE_EVERY_S, announcedSeconds, elapsedSeconds, startLabel } from "./starting.ts";

describe("elapsedSeconds", () => {
  it("counts whole seconds and never goes below zero", () => {
    expect(elapsedSeconds(1_000, 1_000)).toBe(0);
    expect(elapsedSeconds(1_000, 1_999)).toBe(0);
    expect(elapsedSeconds(1_000, 2_000)).toBe(1);
    expect(elapsedSeconds(1_000, 91_500)).toBe(90);
    expect(elapsedSeconds(5_000, 1_000)).toBe(0); // a clock that went back
  });
});

describe("announcedSeconds", () => {
  it("changes only every ANNOUNCE_EVERY_S seconds", () => {
    expect(ANNOUNCE_EVERY_S).toBe(15);
    expect([0, 1, 14, 15, 16, 29, 30, 89, 90].map(announcedSeconds)).toEqual([0, 0, 0, 15, 15, 15, 30, 75, 90]);
  });
});

describe("startLabel", () => {
  it("says Try again after a failed start only", () => {
    expect(startLabel("start-failed")).toBe("platform.room.tryAgain");
    expect(startLabel(null)).toBe("platform.room.start");
    expect(startLabel("not-enough-players")).toBe("platform.room.start");
  });
});
