// release.yml's guard between the rollback drill and releases (ADR-0011 → Previews), over the
// GitHub REST API (drill-runs.ts decides):
//   node scripts/release/drill-guard.ts release-busy    the drill: writes `busy=true|false` to
//                                                       $GITHUB_OUTPUT (true: a release is not
//                                                       finished; the drill skips to its next slot)
//   node scripts/release/drill-guard.ts wait-for-drill  a release: waits while a drill runs, asking
//                                                       every 30 s, for at most 42 minutes (the
//                                                       drill job's 32-minute timeout plus time
//                                                       queued for a runner), then goes on; never
//                                                       cancels anything
// Needs GITHUB_TOKEN (actions: read), GITHUB_REPOSITORY and GITHUB_RUN_ID (this run).
import { appendFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { type WorkflowRun, activeDrills, activeReleases } from "./drill-runs.ts";
import { api, env } from "./github.ts";

const WAIT_MS = 30_000;
const DEADLINE_MS = 42 * 60_000;

async function releaseRuns(repo: string): Promise<WorkflowRun[]> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the GitHub REST response shape (workflow runs)
  const raw = (await api(`repos/${repo}/actions/workflows/release.yml/runs?per_page=50`)) as {
    workflow_runs: { id: number; name: string | null; display_title: string; status: string | null }[];
  };
  return raw.workflow_runs.map((r) => ({ id: r.id, name: r.display_title, status: r.status ?? "" }));
}

async function main(mode: string | undefined): Promise<void> {
  const repo = env("GITHUB_REPOSITORY");
  const self = Number(env("GITHUB_RUN_ID"));
  if (mode === "release-busy") {
    const busy = activeReleases(await releaseRuns(repo), self);
    for (const run of busy) console.log(`release run ${run.id} is ${run.status}: the drill skips to its next slot`);
    const output = process.env["GITHUB_OUTPUT"];
    if (output !== undefined) appendFileSync(output, `busy=${busy.length > 0}\n`);
    return;
  }
  if (mode === "wait-for-drill") {
    const deadline = Date.now() + DEADLINE_MS;
    for (;;) {
      const drills = activeDrills(await releaseRuns(repo), self);
      if (drills.length === 0) return;
      if (Date.now() >= deadline) {
        console.log(`a drill is still ${drills[0]?.status} after ${DEADLINE_MS / 60_000} minutes; releasing anyway`);
        return;
      }
      console.log(`waiting for the rollback drill (run ${drills.map((d) => d.id).join(", ")})`);
      await sleep(WAIT_MS);
    }
  }
  throw new Error("usage: node scripts/release/drill-guard.ts release-busy|wait-for-drill");
}

await main(process.argv[2]);
