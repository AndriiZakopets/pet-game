import { describe, expect, it } from "vitest";
import { checkNodeVersion } from "./node-version.ts";

describe("checkNodeVersion", () => {
  it.each(["v26.14.0", "v26.14.1", "v26.15.0", "26.14.0"])("accepts %s for 26.14.0", (actual) => {
    expect(checkNodeVersion(actual, "26.14.0\n")).toBeNull();
  });

  it.each([
    ["v26.13.9", /older than 26.14.0/],
    ["v26.14.0-rc.1", /cannot read/],
    ["v24.23.0", /is not Node 26/],
    ["v27.0.0", /is not Node 26/],
    ["v26.2.0", /older than 26.14.0/],
  ])("rejects %s", (actual, message) => {
    expect(checkNodeVersion(actual, "26.14.0")).toMatch(message);
  });

  it("reports an unreadable .node-version", () => {
    expect(checkNodeVersion("v26.14.0", "lts")).toMatch(/not a version/);
  });
});
