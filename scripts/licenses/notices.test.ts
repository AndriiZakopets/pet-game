import { describe, expect, it } from "vitest";
import { formatNotices, pickLicenseFile } from "./notices.ts";

describe("pickLicenseFile", () => {
  it.each([
    [["package.json", "LICENSE", "README.md"], "LICENSE"],
    [["README.md", "license.md"], "license.md"],
    [["LICENCE"], "LICENCE"],
    [["NOTICE", "LICENSE-MIT", "COPYING"], "LICENSE-MIT"],
    [["LICENSE.txt", "LICENSE"], "LICENSE"],
    [["NOTICE", "COPYING.txt"], "COPYING.txt"],
    [["index.js", "licensed-things.js", "package.json"], undefined],
    [[], undefined],
  ])("in %j picks %s", (files, expected) => {
    expect(pickLicenseFile(files)).toBe(expected);
  });
});

describe("formatNotices", () => {
  it("lists every package with its license and text, sorted by name", () => {
    const file = formatNotices([
      { name: "zeta", version: "1.0.0", license: "MIT", text: "Copyright Z\n\n" },
      { name: "@scope/alpha", version: "2.0.0", license: "Apache-2.0", homepage: "https://a.example", text: "A" },
      { name: "beta", version: "3.0.0", license: "ISC", text: undefined },
    ]);
    const order = ["@scope/alpha@2.0.0", "beta@3.0.0", "zeta@1.0.0"].map((s) => file.indexOf(s));
    expect(order.every((i) => i > 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(file).toContain("@scope/alpha@2.0.0\nLicense: Apache-2.0\nHomepage: https://a.example\n\nA");
    expect(file).toContain("zeta@1.0.0\nLicense: MIT\n\nCopyright Z\n");
    expect(file).toContain("beta@3.0.0\nLicense: ISC\n\n(The package ships no license file");
    expect(file.endsWith("\n")).toBe(true);
  });

  it("still writes the header when there are no packages", () => {
    expect(formatNotices([])).toMatch(/^Third-party software in this website\n/);
  });
});
