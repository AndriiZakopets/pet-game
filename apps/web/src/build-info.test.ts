import { describe, expect, it } from "vitest";
import { resolveBuildLabel } from "./build-info.ts";

const COMMIT = "908b0570a1b2c3d4e5f60718293a4b5c6d7e8f90";

describe("resolveBuildLabel", () => {
  it("names the release version on a Release PR commit", () => {
    expect(resolveBuildLabel({ packageVersion: "0.1.4", commit: COMMIT, release: true, serve: false })).toEqual({
      kind: "release",
      version: "v0.1.4",
    });
  });

  it("names the short commit on every other build", () => {
    expect(resolveBuildLabel({ packageVersion: "0.1.3", commit: COMMIT, release: false, serve: false })).toEqual({
      kind: "build",
      build: "908b057",
    });
  });

  it("marks a dev-server build, even when the release flag is set", () => {
    expect(resolveBuildLabel({ packageVersion: "0.1.3", commit: COMMIT, release: false, serve: true })).toEqual({
      kind: "build",
      build: "908b057-dev",
    });
    expect(resolveBuildLabel({ packageVersion: "0.1.4", commit: COMMIT, release: true, serve: true })).toEqual({
      kind: "build",
      build: "908b057-dev",
    });
  });

  it("says `unknown` when there is no usable commit (no git, a tarball)", () => {
    for (const commit of [undefined, "", "not a commit", "HEAD"])
      expect(resolveBuildLabel({ packageVersion: "0.1.3", commit, release: false, serve: false })).toEqual({
        kind: "build",
        build: "unknown",
      });
  });

  it("accepts an abbreviated commit of at least 7 characters", () => {
    expect(resolveBuildLabel({ packageVersion: "0.1.3", commit: "908B057", release: false, serve: false })).toEqual({
      kind: "build",
      build: "908b057",
    });
    expect(resolveBuildLabel({ packageVersion: "0.1.3", commit: "908b05", release: false, serve: false })).toEqual({
      kind: "build",
      build: "unknown",
    });
  });

  it("fails a release build whose version is not X.Y.Z, instead of showing a wrong one", () => {
    for (const packageVersion of ["", "0.1", "v0.1.4", "0.1.4-rc.1", "latest"])
      expect(() => resolveBuildLabel({ packageVersion, commit: COMMIT, release: true, serve: false })).toThrow(
        /release build/,
      );
  });
});
