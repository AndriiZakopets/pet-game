// ci.yml's `affected` job, on a push to `main` (#202): does this run need its jobs? Only for the
// Release PR's commit, whose push run the release gate reads (gate.ts); any other commit on `main`
// is a rebased PR's squash merge whose PR CI already passed on the same tree. When the lookup
// fails, the run goes ahead in full: a wasted run is cheaper than a Release PR gated on nothing.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo GITHUB_SHA=<sha> node scripts/release/ci-scope.ts
//
// Needs pull-requests: read; writes `run=true|false` to $GITHUB_OUTPUT when set.
import { appendFileSync } from "node:fs";
import { isReleasePrMerge } from "./gate.ts";
import { env, pullsOf } from "./github.ts";

async function main(): Promise<boolean> {
  const sha = env("GITHUB_SHA");
  try {
    const release = isReleasePrMerge(sha, await pullsOf(env("GITHUB_REPOSITORY"), sha));
    console.log(
      release
        ? `${sha} is the Release PR's merge: the release gate reads this run, so it runs in full`
        : `${sha} is not the Release PR's merge: its PR's CI already ran, so this run skips its jobs`,
    );
    return release;
  } catch (error) {
    console.log(
      `::warning::could not tell whether ${sha} is the Release PR's merge, so the run goes ahead: ${String(error)}`,
    );
    return true;
  }
}

const run = await main();
const output = process.env["GITHUB_OUTPUT"];
if (output !== undefined) appendFileSync(output, `run=${run}\n`);
