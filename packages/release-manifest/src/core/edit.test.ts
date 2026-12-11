import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  activeHolds,
  CARRIED_WEB_RELEASES,
  carriedArchives,
  changedDeployables,
  dropCandidates,
  emptyManifest,
  markReleased,
  pendingCandidates,
  promotable,
  promoteCandidates,
  retiredTags,
  withCandidate,
  withFormB,
} from "./edit.ts";
import { BUILD_PATTERN, type Release, type ReleaseManifest, poolState } from "./manifest.ts";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

function release(build: string, commit = A): Release {
  return { commit, build, url: `https://b-${build}---room-standard-1.europe-central2.run.app` };
}

describe("deploy dark, promote, drop", () => {
  it("starts a lineage with no entries", () => {
    expect(emptyManifest("staging")).toEqual({ version: 1, lineage: "staging", deployables: {} });
  });

  it("makes the first release of a deployable both the entry and its candidate", () => {
    const next = withCandidate(emptyManifest("staging"), "room-server-standard", release("1"));
    expect(next.deployables["room-server-standard"]).toEqual({ ...release("1"), candidate: release("1") });
    expect(poolState(next, "standard", "1").draining).toBe(false);
  });

  it("keeps the entry's build serving while a candidate is dark, then promotes it", () => {
    const current: ReleaseManifest = {
      ...emptyManifest("staging"),
      deployables: {
        "room-server-standard": release("1"),
        web: { commit: A, build: "1", archive: "gs://b/web/1.tar.gz" },
      },
    };
    const dark = withCandidate(current, "room-server-standard", release("2", B));
    expect(poolState(dark, "standard", "1")).toEqual({ draining: false, target: release("1") });
    expect(poolState(dark, "standard", "2").draining).toBe(false);

    const promoted = promoteCandidates(dark);
    expect(promoted.deployables["room-server-standard"]).toEqual(release("2", B));
    expect(promoted.deployables.web).toEqual(current.deployables.web);
    expect(poolState(promoted, "standard", "1").draining).toBe(true);
  });

  it("drops the candidates and leaves the entries as they were (rollback scenario A)", () => {
    const current: ReleaseManifest = {
      ...emptyManifest("staging"),
      deployables: { "room-server-realtime": release("1") },
    };
    const dark = withCandidate(withCandidate(current, "room-server-realtime", release("2")), "web", release("2"));
    const dropped = dropCandidates(dark);
    expect(dropped.deployables["room-server-realtime"]).toEqual(release("1"));
    // web's first release failed: no entry is left, so the next release deploys it again.
    expect(dropped.deployables.web).toBeUndefined();
    expect(dropped.deployables["room-server-standard"]).toBeUndefined();
    expect(changedDeployables(emptyManifest("production"), { ...dropped, deployables: { web: release("2") } })).toEqual(
      ["web"],
    );
  });

  it("lists the candidates a manifest still names, and none after a drop or a promote", () => {
    const current: ReleaseManifest = {
      ...emptyManifest("staging"),
      deployables: { "room-server-standard": release("1"), web: release("1") },
    };
    expect(pendingCandidates(current)).toEqual([]);
    const dark = withCandidate(
      withCandidate(current, "room-server-standard", release("2")),
      "room-server-realtime",
      release("3"),
    );
    expect(pendingCandidates(dark)).toEqual(["room-server-standard 2", "room-server-realtime 3"]);
    expect(pendingCandidates(dropCandidates(dark))).toEqual([]);
    expect(pendingCandidates(promoteCandidates(dark))).toEqual([]);
  });

  it("retires every b- tag but the builds that still serve", () => {
    expect(retiredTags(["b-3", "b-2", "b-1", "pr-7", "b-1x"], ["3", "2"])).toEqual(["b-1", "b-1x"]);
    expect(retiredTags(["b-3"], ["3", ""])).toEqual([]);
  });

  it("keeps fields it does not know (live-compatibility.md rule 6)", () => {
    const current = { ...emptyManifest("staging"), extra: 1, deployables: { web: { ...release("1"), note: "n" } } };
    const next = promoteCandidates(withCandidate(current, "web", release("2")));
    expect(next).toMatchObject({ extra: 1 });
    expect(dropCandidates(current).deployables.web).toMatchObject({ note: "n" });
    const withGuard = { ...current, deployables: { ...current.deployables, "room-server-guard": release("7") } };
    expect(dropCandidates(withGuard)).toMatchObject({ extra: 1, deployables: { "room-server-guard": release("7") } });
  });

  it("records the commit the lineage released", () => {
    expect(markReleased(emptyManifest("staging"), C).commit).toBe(C);
  });

  test.prop([fc.stringMatching(BUILD_PATTERN), fc.stringMatching(BUILD_PATTERN)])(
    "after a promotion only the candidate's build serves; before it both do",
    (old, next) => {
      fc.pre(old !== next);
      const dark = withCandidate(
        { ...emptyManifest("ci"), deployables: { "room-server-realtime": release(old) } },
        "room-server-realtime",
        release(next),
      );
      expect([poolState(dark, "realtime", old).draining, poolState(dark, "realtime", next).draining]).toEqual([
        false,
        false,
      ]);
      const promoted = promoteCandidates(dark);
      expect([poolState(promoted, "realtime", old).draining, poolState(promoted, "realtime", next).draining]).toEqual([
        true,
        false,
      ]);
    },
  );
});

const web = (n: number): string => `gs://p-releases/web/${n}.tar.gz`;

describe("carriedArchives", () => {
  it("carries the live release and what it carried, newest first, at most two: the last 3 releases", () => {
    expect(CARRIED_WEB_RELEASES).toBe(2);
    expect(carriedArchives(undefined, web(1))).toEqual([]);
    expect(carriedArchives({ commit: A, build: "1", archive: web(1) }, web(2))).toEqual([web(1)]);
    expect(carriedArchives({ commit: A, build: "2", archive: web(2), carried: [web(1)] }, web(3))).toEqual([
      web(2),
      web(1),
    ]);
    expect(carriedArchives({ commit: A, build: "3", archive: web(3), carried: [web(2), web(1)] }, web(4))).toEqual([
      web(3),
      web(2),
    ]);
  });

  it("never carries the new release itself or one archive twice", () => {
    expect(carriedArchives({ commit: A, build: "2", archive: web(2), carried: [web(2), web(1)] }, web(2))).toEqual([
      web(1),
    ]);
    expect(carriedArchives({ commit: A, build: "2", archive: web(2), carried: [web(2), web(2)] }, web(3))).toEqual([
      web(2),
    ]);
  });

  test.prop([fc.array(fc.nat(9), { maxLength: 6 }), fc.option(fc.nat(9), { nil: undefined }), fc.nat(9)])(
    "is at most two distinct earlier archives",
    (carried, own, next) => {
      const entry = {
        commit: A,
        build: "x",
        archive: own === undefined ? undefined : web(own),
        carried: carried.map(web),
      };
      const result = carriedArchives(entry, web(next));
      expect(result.length).toBeLessThanOrEqual(CARRIED_WEB_RELEASES);
      expect(new Set(result).size).toBe(result.length);
      expect(result).not.toContain(web(next));
    },
  );
});

const verdict = (result: "passed" | "failed" | "unjudged", builds: Record<string, string>, commit = B) => ({
  commit,
  result,
  builds,
});
const refused = (...held: string[]) => ({
  ok: false,
  reason: `deploy-during-game (Form B) holds ${held.join(", ")}, which staging still runs`,
});

describe("promotion to production", () => {
  const staging: ReleaseManifest = {
    ...emptyManifest("staging"),
    commit: B,
    deployables: { web: release("2"), "room-server-standard": release("1"), "room-server-realtime": release("3") },
  };

  it("deploys the deployables whose build differs, in a fixed order", () => {
    const production: ReleaseManifest = {
      ...emptyManifest("production"),
      deployables: { "room-server-standard": release("1"), web: release("1") },
    };
    expect(changedDeployables(production, staging)).toEqual(["web", "room-server-realtime"]);
    expect(changedDeployables(staging, emptyManifest("staging"))).toEqual([]);
  });

  it("goes ahead when staging released the tag commit or its parent", () => {
    expect(promotable(staging, { commit: B, parent: A })).toEqual({ ok: true });
    expect(promotable(staging, { commit: C, parent: B })).toEqual({ ok: true });
  });

  it("refuses when staging moved on, never released, or has a candidate pending", () => {
    expect(promotable(staging, { commit: C, parent: A })).toEqual({
      ok: false,
      reason: `staging last released ${B}, neither the tag commit ${C} nor its parent ${A}`,
    });
    expect(promotable(emptyManifest("staging"), { commit: B, parent: A })).toEqual({
      ok: false,
      reason: "staging has not released a commit yet",
    });
    const pending = withCandidate(staging, "room-server-standard", release("4"));
    expect(promotable(pending, { commit: B, parent: A })).toEqual({
      ok: false,
      reason: "staging has candidates still pending: room-server-standard",
    });
  });

  it("refuses while staging runs a build Form B failed, also after a later commit that released no room server", () => {
    const failed = withFormB(staging, verdict("failed", { "room-server-realtime": "3" }));
    expect(promotable(failed, { commit: B, parent: A })).toEqual(refused("room-server-realtime 3 (failed)"));
    expect(promotable(markReleased(failed, C), { commit: C, parent: B })).toEqual(
      refused("room-server-realtime 3 (failed)"),
    );
  });

  it("refuses a build Form B started on but never judged (it did not finish)", () => {
    const unjudged = withFormB(
      staging,
      verdict("unjudged", { "room-server-standard": "1", "room-server-realtime": "3" }),
    );
    expect(promotable(unjudged, { commit: B, parent: A })).toEqual(
      refused("room-server-standard 1 (unjudged)", "room-server-realtime 3 (unjudged)"),
    );
    // Its final verdict replaces the provisional one.
    const passed = withFormB(unjudged, verdict("passed", { "room-server-standard": "1", "room-server-realtime": "3" }));
    expect(promotable(passed, { commit: B, parent: A })).toEqual({ ok: true });
  });

  it("keeps a failed build held when a later pass judged only another room server, either way round", () => {
    // Realtime 3 failed; a standard-only release then passed with standard 8.
    const realtimeFailed = withFormB(
      staging,
      verdict("failed", { "room-server-realtime": "3", "room-server-standard": "1" }, A),
    );
    const standardPassed = withFormB(
      { ...realtimeFailed, deployables: { ...realtimeFailed.deployables, "room-server-standard": release("8") } },
      verdict("passed", { "room-server-standard": "8" }),
    );
    expect(promotable(standardPassed, { commit: B, parent: A })).toEqual(refused("room-server-realtime 3 (failed)"));
    // Standard 1 failed; a realtime-only release then passed with realtime 3.
    const standardFailed = withFormB(staging, verdict("failed", { "room-server-standard": "1" }, A));
    const realtimePassed = withFormB(standardFailed, verdict("passed", { "room-server-realtime": "3" }));
    expect(promotable(realtimePassed, { commit: B, parent: A })).toEqual(refused("room-server-standard 1 (failed)"));
  });

  it("goes ahead once a pass judged the held build, a new build replaced it, or nothing was ever held", () => {
    const failed = withFormB(staging, verdict("failed", { "room-server-realtime": "3" }, A));
    const passed = withFormB(failed, verdict("passed", { "room-server-realtime": "3" }));
    expect(passed.formB).toEqual({ commit: B, held: {} });
    expect(promotable(passed, { commit: B, parent: A })).toEqual({ ok: true });
    const replaced = { ...failed, deployables: { ...failed.deployables, "room-server-realtime": release("5") } };
    expect(promotable(replaced, { commit: B, parent: A })).toEqual({ ok: true });
    // No holds: a manifest from before #142, or only releases Form B skipped.
    expect(promotable(staging, { commit: B, parent: A })).toEqual({ ok: true });
  });

  it("lists the holds on builds staging runs, with why, for the re-release to tell failed from unjudged", () => {
    const held = withFormB(
      withFormB(staging, verdict("failed", { "room-server-realtime": "3" }, A)),
      verdict("unjudged", { "room-server-standard": "1" }),
    );
    expect(activeHolds(held)).toEqual([
      { deployable: "room-server-standard", build: "1", why: "unjudged" },
      { deployable: "room-server-realtime", build: "3", why: "failed" },
    ]);
    const replaced = { ...held, deployables: { ...held.deployables, "room-server-realtime": release("5") } };
    expect(activeHolds(replaced)).toEqual([{ deployable: "room-server-standard", build: "1", why: "unjudged" }]);
    expect(activeHolds(staging)).toEqual([]);
  });
});
