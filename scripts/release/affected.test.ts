import { describe, expect, it } from "vitest";
import { type AffectedInput, affectedDeployables, versionOnlyChange } from "./affected.ts";

const ALL = ["web", "room-server-standard", "room-server-realtime"] as const;

const input = (over: Partial<AffectedInput>): AffectedInput => ({
  base: "a".repeat(40),
  changedFiles: [],
  versionOnlyPackageJson: false,
  turboAffected: [],
  deployed: ALL,
  ...over,
});

describe("affected deployables", () => {
  it("releases everything when staging has released nothing yet", () => {
    expect(affectedDeployables(input({ base: null }))).toEqual(ALL);
  });

  it("follows Turborepo's affected app packages", () => {
    const changed = input({
      changedFiles: ["packages/room-server/src/server.ts"],
      turboAffected: ["@pet-game/room-server", "@pet-game/room-server-realtime", "@pet-game/bots"],
    });
    expect(affectedDeployables(changed)).toEqual(["room-server-realtime"]);
  });

  it("skips release-please's own files, so a Release PR commit releases only the web (it carries the version)", () => {
    const release = input({
      changedFiles: ["CHANGELOG.md", ".release-please-manifest.json", "package.json"],
      versionOnlyPackageJson: true,
      // Turborepo is not asked for a Release PR commit (affected-cli.ts), but its answer must not matter.
      turboAffected: ["@pet-game/web", "@pet-game/room-server-standard"],
    });
    expect(affectedDeployables(release)).toEqual(["web"]);
    expect(affectedDeployables({ ...release, turboAffected: [] })).toEqual(["web"]);
    expect(affectedDeployables({ ...release, versionOnlyPackageJson: false })).toEqual(["web", "room-server-standard"]);
  });

  it("releases nothing when release-please's files change without a version bump", () => {
    expect(
      affectedDeployables(
        input({ changedFiles: ["CHANGELOG.md", ".release-please-manifest.json"], versionOnlyPackageJson: false }),
      ),
    ).toEqual([]);
  });

  it("adds the web to what the changes since staging's commit affect", () => {
    const merged = input({
      changedFiles: ["CHANGELOG.md", "package.json", "packages/room-server/src/server.ts"],
      versionOnlyPackageJson: true,
      turboAffected: ["@pet-game/room-server-standard"],
    });
    expect(affectedDeployables(merged)).toEqual(["web", "room-server-standard"]);
  });

  it("adds build inputs outside the package graph", () => {
    expect(affectedDeployables(input({ changedFiles: ["scripts/licenses/policy.ts"] }))).toEqual(["web"]);
    expect(affectedDeployables(input({ changedFiles: [".dockerignore"] }))).toEqual([
      "room-server-standard",
      "room-server-realtime",
    ]);
    expect(affectedDeployables(input({ changedFiles: ["apps/realtime-supervisor/src/main.ts"] }))).toEqual([
      "room-server-realtime",
    ]);
  });

  it("releases a deployable staging has no entry for, even with nothing changed", () => {
    expect(affectedDeployables(input({ deployed: ["web"] }))).toEqual(["room-server-standard", "room-server-realtime"]);
  });
});

describe("version-only package.json change", () => {
  it("is true only when the version alone changed", () => {
    expect(versionOnlyChange('{"name":"x","version":"0.1.0"}', '{"name":"x","version":"0.2.0"}')).toBe(true);
    expect(versionOnlyChange('{"name":"x"}', '{"name":"x","version":"0.1.0"}')).toBe(true);
    expect(versionOnlyChange('{"name":"x","version":"0.1.0"}', '{"name":"y","version":"0.2.0"}')).toBe(false);
    expect(versionOnlyChange('{"name":"x"}', '{"name":"x"}')).toBe(false);
    expect(versionOnlyChange("1", "2")).toBe(false);
  });
});
