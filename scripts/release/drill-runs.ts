// The rollback drill and releases never overlap (ADR-0011 → Previews: the drill "never cancels or
// overlaps a release"): pure decisions over release.yml's runs; drill-guard.ts is the shell. Both
// are release.yml runs, told apart by the run name the workflow gives a drill (`DRILL_RUN_NAME`).

/** release.yml's `run-name` for a drill run (the schedule, or a dispatch with `rollback_drill`). */
export const DRILL_RUN_NAME = "rollback drill";

/** Run states GitHub reports before a run completes: in progress, queued, waiting or pending. */
const ACTIVE = new Set(["in_progress", "queued", "waiting", "pending", "requested"]);

export interface WorkflowRun {
  readonly id: number;
  readonly name: string;
  readonly status: string;
}

const isDrill = (run: WorkflowRun) => run.name === DRILL_RUN_NAME;
const active = (runs: readonly WorkflowRun[], self: number) =>
  runs.filter((run) => run.id !== self && ACTIVE.has(run.status));

/** The releases (not drills) that are not finished, besides run `self`: the drill skips if any. */
export function activeReleases(runs: readonly WorkflowRun[], self: number): WorkflowRun[] {
  return active(runs, self).filter((run) => !isDrill(run));
}

/** The drills that are not finished, besides run `self`: a release waits while any runs. */
export function activeDrills(runs: readonly WorkflowRun[], self: number): WorkflowRun[] {
  return active(runs, self).filter(isDrill);
}
