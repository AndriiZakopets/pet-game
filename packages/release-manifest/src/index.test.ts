// The shell: parsing and validation of manifest text.
import { describe, expect, it } from "vitest";
import { type ReleaseManifest, parseManifest } from "./index.ts";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const IMAGE = `europe-central2-docker.pkg.dev/p-prod/releases/room-server-standard@sha256:${"a".repeat(64)}`;
const release = (build: string) => ({
  commit: SHA,
  build,
  image: IMAGE,
  url: `https://b-${build}---room-standard-1.europe-central2.run.app`,
});

const MANIFEST: ReleaseManifest = {
  version: 1,
  lineage: "staging",
  commit: SHA,
  deployables: {
    web: { commit: SHA, build: "41", archive: "gs://p-releases/web/41.tar.gz" },
    "room-server-standard": { ...release("41"), candidate: release("42") },
    "room-server-realtime": { ...release("41"), simVersions: { "probe-realtime": 1 } },
  },
  formB: { commit: SHA, held: { "room-server-realtime": { build: "41", why: "failed" } } },
};

describe("parseManifest", () => {
  it("reads a manifest back from its JSON", () => {
    expect(parseManifest(JSON.stringify(MANIFEST))).toEqual(MANIFEST);
  });

  it("keeps fields a newer writer added, at every level (live-compatibility.md rule 6)", () => {
    const newer = {
      ...MANIFEST,
      writtenBy: "release.yml run 9",
      deployables: {
        ...MANIFEST.deployables,
        "room-server-standard": {
          ...release("41"),
          deployedAt: "2026-12-10T12:00:00Z",
          candidate: { ...release("42"), share: 10 },
        },
        "room-server-guard": release("7"),
      },
    };
    expect(parseManifest(JSON.stringify(newer))).toEqual(newer);
  });

  it.each([
    ["not JSON", "{", /not JSON/],
    ["another version", JSON.stringify({ ...MANIFEST, version: 2 }), /invalid/],
    ["an unknown lineage", JSON.stringify({ ...MANIFEST, lineage: "pr-0" }), /lineage/],
    [
      "a build that cannot be a tag",
      JSON.stringify({ ...MANIFEST, deployables: { web: { commit: SHA, build: "Build_1" } } }),
      /build/,
    ],
    [
      "a simVersion that is not a whole number",
      JSON.stringify({
        ...MANIFEST,
        deployables: { "room-server-realtime": { ...release("1"), simVersions: { "probe-realtime": 1.5 } } },
      }),
      /simVersions/,
    ],
    ["a released commit that is not a SHA", JSON.stringify({ ...MANIFEST, commit: "main" }), /commit/],
    [
      "a Form B hold for another reason",
      JSON.stringify({ ...MANIFEST, formB: { commit: SHA, held: { web: { build: "1", why: "maybe" } } } }),
      /formB/,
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
