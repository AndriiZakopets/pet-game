import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  ALLOWED,
  type LicensedPackage,
  checkLicenses,
  flattenPnpmLicenses,
  isExpressionAllowed,
  parsePnpmLicensesJson,
  patchedPackageNames,
} from "./policy.ts";

const pkg = (license: string, name = "some-package"): LicensedPackage => ({ name, versions: ["1.0.0"], license });
const reasons = (packages: LicensedPackage[], patched?: Set<string>) =>
  checkLicenses(packages, patched).map((v) => `${v.name}: ${v.reason}`);

describe("checkLicenses", () => {
  it.each([...ALLOWED])("allows %s", (license) => {
    expect(checkLicenses([pkg(license)])).toEqual([]);
  });

  it.each(["GPL-3.0-only", "GPL-2.0+", "LGPL-2.1-or-later", "AGPL-3.0-only", "SSPL-1.0", "BUSL-1.1", "CC-BY-SA-4.0"])(
    "rejects %s",
    (license) => {
      expect(reasons([pkg(license)])).toEqual(["some-package: license is outside the allow list (ADR-0023)"]);
    },
  );

  it.each(["", "  ", "Unknown", "UNLICENSED", "SEE LICENSE IN LICENSE.md"])(
    "rejects a missing license %j",
    (license) => {
      expect(reasons([pkg(license)])).toEqual(["some-package: missing or unknown license"]);
    },
  );

  it("passes an OR expression when any branch is allowed", () => {
    expect(checkLicenses([pkg("(MIT OR GPL-3.0-only)"), pkg("GPL-2.0-only OR Apache-2.0")])).toEqual([]);
  });

  it("passes an AND expression only when every part is allowed", () => {
    expect(checkLicenses([pkg("MIT AND ISC")])).toEqual([]);
    expect(checkLicenses([pkg("MIT AND GPL-3.0-only")])).toHaveLength(1);
  });

  it("gives AND precedence over OR", () => {
    expect(checkLicenses([pkg("GPL-3.0-only OR MIT AND ISC")])).toEqual([]);
    expect(checkLicenses([pkg("MIT OR GPL-3.0-only AND ISC")])).toEqual([]);
    expect(checkLicenses([pkg("(MIT OR GPL-3.0-only) AND GPL-2.0-only")])).toHaveLength(1);
  });

  it("treats an exception as its base license", () => {
    expect(checkLicenses([pkg("Apache-2.0 WITH LLVM-exception")])).toEqual([]);
    expect(checkLicenses([pkg("GPL-2.0-only WITH Classpath-exception-2.0")])).toHaveLength(1);
  });

  it("maps known non-SPDX strings through the override list", () => {
    expect(checkLicenses([pkg("MPL 2.0"), pkg("Apache 2.0")])).toEqual([]);
  });

  it.each(["MIT OR", "(MIT", "MIT)", "MIT ISC", "AND MIT", "MIT WITH", "()", "MIT WITH )"])(
    "reports an expression it cannot parse: %j",
    (license) => {
      expect(reasons([pkg(license)])[0]).toMatch(/not a valid SPDX expression/);
    },
  );

  it("allows CC-BY-4.0 only for the named data packages", () => {
    expect(checkLicenses([pkg("CC-BY-4.0", "caniuse-lite")])).toEqual([]);
    expect(checkLicenses([pkg("CC-BY-4.0", "some-library")])).toHaveLength(1);
  });

  it("rejects a patched MPL-2.0 package", () => {
    expect(checkLicenses([pkg("MPL-2.0", "patched-lib")], new Set(["patched-lib"]))).toHaveLength(1);
    expect(checkLicenses([pkg("MIT", "patched-lib")], new Set(["patched-lib"]))).toEqual([]);
  });

  test.prop([fc.array(fc.constantFrom(...ALLOWED), { minLength: 1, maxLength: 5 }), fc.constantFrom(" AND ", " OR ")])(
    "allows any AND or OR chain of allowed licenses",
    (ids, op) => {
      expect(checkLicenses([pkg(ids.join(op))])).toEqual([]);
    },
  );
});

const allowed = (id: string) => id === "A";

describe("isExpressionAllowed", () => {
  it("evaluates nested parentheses", () => {
    expect(isExpressionAllowed("((A))", allowed)).toBe(true);
    expect(isExpressionAllowed("(B OR (A AND A))", allowed)).toBe(true);
    expect(isExpressionAllowed("(B OR (A AND B))", allowed)).toBe(false);
  });
});

describe("flattenPnpmLicenses", () => {
  it("turns the license-keyed JSON into one entry per package", () => {
    const json = {
      MIT: [{ name: "a", versions: ["1.0.0", "2.0.0"], license: "MIT" }],
      "(MIT OR Apache-2.0)": [{ name: "b", versions: ["3.0.0"] }],
    };
    expect(flattenPnpmLicenses(json)).toEqual([
      { name: "a", versions: ["1.0.0", "2.0.0"], license: "MIT" },
      { name: "b", versions: ["3.0.0"], license: "(MIT OR Apache-2.0)" },
    ]);
  });
});

describe("parsePnpmLicensesJson", () => {
  it("accepts the documented shape", () => {
    const text = JSON.stringify({
      MIT: [
        { name: "a", versions: ["1.0.0"], license: "MIT", homepage: "x", paths: ["/p/a"], author: "y" },
        { name: "b", versions: [], paths: [1] },
      ],
    });
    expect(parsePnpmLicensesJson(text)).toEqual({
      MIT: [
        { name: "a", versions: ["1.0.0"], license: "MIT", homepage: "x", paths: ["/p/a"] },
        { name: "b", versions: [] },
      ],
    });
  });

  it.each([
    ["[]", /expected an object/],
    ['{"MIT": {}}', /is not a list/],
    ['{"MIT": [{"versions": []}]}', /unexpected entry/],
    ['{"MIT": [{"name": "a", "versions": [1]}]}', /unexpected entry/],
    ['{"MIT": [null]}', /unexpected entry/],
  ])("rejects %s", (text, message) => {
    expect(() => parsePnpmLicensesJson(text)).toThrow(message);
  });
});

describe("patchedPackageNames", () => {
  it("reads the keys of patchedDependencies in both lockfile shapes", () => {
    const lockfile = [
      "lockfileVersion: '9.0'",
      "",
      "patchedDependencies:",
      "  express@4.18.1:",
      "    hash: abc",
      "    path: patches/express.patch",
      "  '@scope/lib': def",
      "  plain-lib@^2: ghi",
      "",
      "importers:",
      "  .: {}",
    ].join("\n");
    expect(patchedPackageNames(lockfile)).toEqual(new Set(["express", "@scope/lib", "plain-lib"]));
  });

  it("is empty without patched dependencies", () => {
    expect(patchedPackageNames("lockfileVersion: '9.0'\n\nimporters:\n  .: {}\n")).toEqual(new Set());
  });
});
