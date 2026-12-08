import { describe, expect, it } from "vitest";
import { parseSetupArgs, playwrightInstallArgs } from "./browsers.ts";

describe("parseSetupArgs", () => {
  it.each([
    [[], "chromium"],
    [["--"], "chromium"],
    [["--all"], "all"],
    [["--", "--all"], "all"],
    [["--no-browsers"], "none"],
  ])("%j → %s", (args, browsers) => {
    expect(parseSetupArgs(args)).toEqual({ browsers });
  });

  it.each([
    [["--al"], /unknown option --al/],
    [["firefox"], /unknown option firefox/],
    [["--all", "--no-browsers"], /cannot be used together/],
  ])("rejects %j", (args, message) => {
    const result = parseSetupArgs(args);
    expect("error" in result && result.error).toMatch(message);
  });
});

describe("playwrightInstallArgs", () => {
  const windows = { platform: "win32", canInstallSystemPackages: false };
  const linuxCi = { platform: "linux", canInstallSystemPackages: true };
  const linuxUser = { platform: "linux", canInstallSystemPackages: false };

  it("installs Chromium by default", () => {
    expect(playwrightInstallArgs("chromium", windows)).toEqual(["install", "chromium"]);
  });

  it("installs all three browsers with --all", () => {
    expect(playwrightInstallArgs("all", windows)).toEqual(["install", "chromium", "firefox", "webkit"]);
  });

  it("adds the system libraries on Linux when it may install packages", () => {
    expect(playwrightInstallArgs("chromium", linuxCi)).toEqual(["install", "--with-deps", "chromium"]);
    expect(playwrightInstallArgs("chromium", linuxUser)).toEqual(["install", "chromium"]);
    expect(playwrightInstallArgs("chromium", { platform: "darwin", canInstallSystemPackages: true })).toEqual([
      "install",
      "chromium",
    ]);
  });

  it("installs nothing with --no-browsers", () => {
    expect(playwrightInstallArgs("none", linuxCi)).toBeNull();
  });
});
