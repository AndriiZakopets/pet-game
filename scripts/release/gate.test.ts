import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type CiRun, type PullFacts, RELEASE_PR_BRANCH, decideGate } from "./gate.ts";

const MERGE = "m".repeat(40);
const HEAD = "h".repeat(40);

const pr = (over: Partial<PullFacts> = {}): PullFacts => ({
  number: 7,
  mergedAt: "2026-12-10T10:00:00Z",
  mergeCommitSha: MERGE,
  baseRef: "main",
  headRef: "feat/7-thing",
  headSha: HEAD,
  ...over,
});

const run = (over: Partial<CiRun> = {}): CiRun => ({
  event: "pull_request",
  headSha: HEAD,
  status: "completed",
  conclusion: "success",
  createdAt: "2026-12-10T09:00:00Z",
  ...over,
});

describe("release gate", () => {
  it("knows the Release PR by the branch release-please opens it on", () => {
    // release-please 17.12.0 (build/src/manifest.js, plugins/merge.js): one Release PR for the
    // whole repository on release-please--branches--main when separate-pull-requests is false.
    expect(RELEASE_PR_BRANCH).toBe("release-please--branches--main");
    const config: unknown = JSON.parse(
      readFileSync(new URL("../../release-please-config.json", import.meta.url), "utf8"),
    );
    expect(config).toMatchObject({ "separate-pull-requests": false });
  });

  it("lets release-please tag the Release PR it opens on that branch", () => {
    // release-please 17.12.0 (build/src/strategies/base.js, buildRelease): a merged Release PR
    // whose body names no component is tagged only if its branch's component (none, on
    // release-please--branches--main) equals the package's branch component, which a node package
    // takes from package.json's name ("pet-game") unless package-name is set. An empty
    // package-name makes both empty (#233; PR #185 was skipped without it).
    const config: unknown = JSON.parse(
      readFileSync(new URL("../../release-please-config.json", import.meta.url), "utf8"),
    );
    expect(config).toMatchObject({
      packages: { ".": { "package-name": "", "include-component-in-tag": false } },
    });
  });

  it("deploys a PR merge whose last CI run passed", () => {
    expect(decideGate(MERGE, [pr()], [run()])).toEqual({
      kind: "deploy",
      pr: 7,
      releasePr: false,
      reason: "PR #7's ci.yml run passed",
    });
  });

  it("judges the PR by its latest run on the head it merged", () => {
    const older = run({ conclusion: "failure", createdAt: "2026-12-10T08:00:00Z" });
    expect(decideGate(MERGE, [pr()], [older, run()]).kind).toBe("deploy");
    const newerRed = run({ conclusion: "cancelled", createdAt: "2026-12-10T09:30:00Z" });
    expect(decideGate(MERGE, [pr()], [run(), newerRed])).toEqual({
      kind: "refuse",
      reason: "PR #7's ci.yml run ended cancelled",
    });
    expect(decideGate(MERGE, [pr()], [run({ headSha: "x".repeat(40) }), run({ event: "push" })])).toEqual({
      kind: "refuse",
      reason: "PR #7's ci.yml run is missing",
    });
  });

  it("waits while the deciding run is still going", () => {
    expect(decideGate(MERGE, [pr()], [run({ status: "in_progress", conclusion: null })])).toEqual({
      kind: "wait",
      reason: "PR #7's ci.yml run is in_progress",
    });
  });

  it("gates a Release PR commit on the push run of the commit itself", () => {
    const release = pr({ number: 9, headRef: RELEASE_PR_BRANCH });
    expect(decideGate(MERGE, [release], [run()])).toEqual({
      kind: "wait",
      reason: "the ci.yml push run of Release PR #9's commit has not started",
    });
    expect(decideGate(MERGE, [release], [run({ event: "push", headSha: MERGE })])).toMatchObject({
      kind: "deploy",
      releasePr: true,
    });
    expect(decideGate(MERGE, [release], [run({ event: "push", headSha: MERGE, conclusion: "failure" })]).kind).toBe(
      "refuse",
    );
  });

  it("raises the alarm for a commit no PR merge produced", () => {
    const alarm = { kind: "alarm", reason: `commit ${MERGE} on main is not the merge of a pull request` };
    expect(decideGate(MERGE, [], [run()])).toEqual(alarm);
    expect(decideGate(MERGE, [pr({ mergedAt: null })], [run()])).toEqual(alarm);
    expect(decideGate(MERGE, [pr({ mergeCommitSha: HEAD })], [run()])).toEqual(alarm);
    expect(decideGate(MERGE, [pr({ baseRef: "try/x" })], [run()])).toEqual(alarm);
  });
});
