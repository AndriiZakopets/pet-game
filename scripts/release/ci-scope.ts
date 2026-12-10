// ci.yml's `affected` job, on a push to `main` (#202): does this run need its jobs? Only a topic
// PR's squash merge into `main` skips them: that PR's CI passed on the same tree (the merge
// checklist rebases first). The Release PR's commit, whose push run the release gate reads, a
// direct push and a merge GitHub does not list yet run in full (gate.ts → pushRunNeeded), and so
// does any run whose lookup fails: a wasted run is cheaper than a commit gated on nothing.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo GITHUB_SHA=<sha> node scripts/release/ci-scope.ts
//
// Needs pull-requests: read; writes `run=true|false` to $GITHUB_OUTPUT when set.
import { appendFileSync } from "node:fs";
import { pushRunNeeded } from "./gate.ts";
import { env, pullsOf } from "./github.ts";

async function main(): Promise<boolean> {
  const sha = env("GITHUB_SHA");
  try {
    const needed = pushRunNeeded(sha, await pullsOf(env("GITHUB_REPOSITORY"), sha));
    console.log(
      needed
        ? `${sha} is the Release PR's merge or no topic PR's merge: this run runs in full`
        : `${sha} is a topic PR's merge whose PR CI already ran: this run skips its jobs`,
    );
    return needed;
  } catch (error) {
    console.log(`::warning::could not look up the PR that merged ${sha}, so the run goes ahead: ${String(error)}`);
    return true;
  }
}

const run = await main();
const output = process.env["GITHUB_OUTPUT"];
if (output !== undefined) appendFileSync(output, `run=${run}\n`);
