import { describe, expect, it } from "vitest";
import { buildName } from "./build-info.ts";

const COMMIT = "908b0570a1b2c3d4e5f60718293a4b5c6d7e8f90";
const base = { command: "build", env: {}, gitCommit: COMMIT } as const;

describe("buildName", () => {
  it("is the short commit", () => {
    expect(buildName(base)).toBe("908b057");
  });

  it("marks the dev server", () => {
    expect(buildName({ ...base, command: "serve" })).toBe("908b057-dev");
  });

  it("takes the commit from git, else from GITHUB_SHA, else says `unknown`", () => {
    const sha = "ABCDEF0123456789abcdef0123456789abcdef01";
    expect(buildName({ ...base, env: { GITHUB_SHA: sha } })).toBe("908b057");
    expect(buildName({ ...base, gitCommit: undefined, env: { GITHUB_SHA: sha } })).toBe("abcdef0");
    expect(buildName({ ...base, gitCommit: undefined })).toBe("unknown");
    expect(buildName({ ...base, gitCommit: undefined, command: "serve" })).toBe("unknown-dev");
  });

  it("ignores anything that is not a commit", () => {
    for (const gitCommit of ["", "not a commit", "HEAD", "908b05"])
      expect(buildName({ ...base, gitCommit })).toBe("unknown");
  });

  it("accepts an abbreviated commit of at least 7 characters", () => {
    expect(buildName({ ...base, gitCommit: "908B057" })).toBe("908b057");
  });
});
