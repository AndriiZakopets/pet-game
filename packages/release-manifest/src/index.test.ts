import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { BUILD_PATTERN, type ReleaseManifest, handOffTarget, parseManifest, poolState, wantedBuilds } from "./index.ts";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const IMAGE = `europe-central2-docker.pkg.dev/p-prod/releases/room-server-standard@sha256:${"a".repeat(64)}`;

function release(build: string, url = `https://b-${build}---room-standard-1.europe-central2.run.app`) {
  return { commit: SHA, build, image: IMAGE, url };
}

const MANIFEST: ReleaseManifest = {
  version: 1,
  lineage: "staging",
  deployables: {
    web: { commit: SHA, build: "41", archive: "gs://p-releases/web/41.tar.gz" },
    "room-server-standard": { ...release("41"), candidate: release("42") },
    "room-server-realtime": {
      ...release("40", "https://rt.nonprod.game.snailz3.com/b/40"),
      candidate: release("42", "https://rt.nonprod.game.snailz3.com/b/42"),
    },
  },
};

describe("parseManifest", () => {
  it("reads a manifest back from its JSON", () => {
    expect(parseManifest(JSON.stringify(MANIFEST))).toEqual(MANIFEST);
  });

  it.each([
    ["not JSON", "{", /not JSON/],
    ["another version", JSON.stringify({ ...MANIFEST, version: 2 }), /invalid/],
    ["an unknown lineage", JSON.stringify({ ...MANIFEST, lineage: "pr-0" }), /lineage/],
    ["an unknown deployable", JSON.stringify({ ...MANIFEST, deployables: { api: release("1") } }), /invalid/],
    [
      "a build that cannot be a tag",
      JSON.stringify({ ...MANIFEST, deployables: { web: { commit: SHA, build: "Build_1" } } }),
      /build/,
    ],
    [
      "an image by tag, not by digest",
      JSON.stringify({ ...MANIFEST, deployables: { web: { ...release("1"), image: "x/y:latest" } } }),
      /image/,
    ],
  ])("refuses %s", (_what, text, reason) => {
    expect(() => parseManifest(text)).toThrow(reason);
  });
});

describe("drain decision", () => {
  it("keeps serving the entry's build and its candidate; every other build drains toward the entry", () => {
    expect(poolState(MANIFEST, "standard", "41")).toEqual({ draining: false, target: release("41") });
    expect(poolState(MANIFEST, "standard", "42").draining).toBe(false);
    expect(poolState(MANIFEST, "standard", "39")).toEqual({ draining: true, target: release("41") });
    expect(poolState(MANIFEST, "realtime", "41").draining).toBe(true);
  });

  it("drains nothing in a lineage with no entry for the pool", () => {
    expect(poolState({ version: 1, lineage: "pr-7", deployables: {} }, "realtime", "1")).toEqual({
      draining: false,
      target: null,
    });
  });

  it("lists the builds the VM keeps running", () => {
    expect(wantedBuilds(MANIFEST.deployables["room-server-realtime"])).toEqual(["40", "42"]);
    expect(wantedBuilds({ ...release("5"), candidate: release("5") })).toEqual(["5"]);
    expect(wantedBuilds(undefined)).toEqual([]);
  });

  test.prop([fc.stringMatching(BUILD_PATTERN), fc.stringMatching(BUILD_PATTERN)])(
    "a process drains exactly when the manifest names another build and no candidate",
    (named, own) => {
      const manifest: ReleaseManifest = {
        version: 1,
        lineage: "ci",
        deployables: { "room-server-standard": release(named) },
      };
      expect(poolState(manifest, "standard", own).draining).toBe(named !== own);
    },
  );
});

describe("hand-off target", () => {
  it("is the realtime entry's build, and the realtime candidate for the standard candidate", () => {
    expect(handOffTarget(MANIFEST, "41")?.url).toBe("https://rt.nonprod.game.snailz3.com/b/40");
    expect(handOffTarget(MANIFEST, "42")?.url).toBe("https://rt.nonprod.game.snailz3.com/b/42");
  });

  it("is the realtime build when there is no realtime candidate, and nothing without a realtime entry", () => {
    const realtime = release("40", "https://rt.nonprod.game.snailz3.com/b/40");
    const noCandidate: ReleaseManifest = {
      ...MANIFEST,
      deployables: { ...MANIFEST.deployables, "room-server-realtime": realtime },
    };
    expect(handOffTarget(noCandidate, "42")?.build).toBe("40");
    expect(handOffTarget({ version: 1, lineage: "ci", deployables: {} }, "1")).toBeNull();
  });
});
