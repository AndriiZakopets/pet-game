import { describe, expect, it } from "vitest";
import { DRILL_RUN_NAME, type WorkflowRun, activeDrills, activeReleases } from "./drill-runs.ts";

const run = (id: number, status: string, name = "fix: something"): WorkflowRun => ({ id, name, status });

describe("activeReleases", () => {
  it("finds every release not finished, whatever its state, besides this run and the drills", () => {
    const runs = [
      run(1, "in_progress"),
      run(2, "queued"),
      run(3, "waiting"),
      run(4, "pending"),
      run(5, "requested"),
      run(6, "completed"),
      run(7, "in_progress", DRILL_RUN_NAME),
      run(8, "in_progress"),
    ];
    expect(activeReleases(runs, 8).map((r) => r.id)).toEqual([1, 2, 3, 4, 5]);
    expect(activeReleases([run(6, "completed")], 9)).toEqual([]);
  });
});

describe("activeDrills", () => {
  it("finds the drills not finished, besides this run", () => {
    const runs = [
      run(1, "in_progress", DRILL_RUN_NAME),
      run(2, "completed", DRILL_RUN_NAME),
      run(3, "queued", DRILL_RUN_NAME),
      run(4, "in_progress"),
    ];
    expect(activeDrills(runs, 3).map((r) => r.id)).toEqual([1]);
    expect(activeDrills(runs, 9).map((r) => r.id)).toEqual([1, 3]);
  });
});
