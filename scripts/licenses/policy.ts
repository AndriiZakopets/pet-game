/**
 * Third-party license policy (ADR-0023), as a pure function over the package list that
 * `pnpm licenses list --json` prints. The shell is check.ts.
 */

/** SPDX identifiers every dependency may use (ADR-0023 → Decision 3). */
export const ALLOWED = new Set([
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "0BSD",
  "MPL-2.0",
  "MIT-0",
  "BlueOak-1.0.0",
  "Python-2.0",
  "Unlicense",
  "CC0-1.0",
  "OFL-1.1",
]);

/** `CC-BY-4.0` is allowed only for these data packages (ADR-0023). */
export const CC_BY_DATA_PACKAGES = new Set(["caniuse-lite"]);

/** Non-SPDX license strings seen in the wild, mapped to their SPDX identifier. */
export const LICENSE_OVERRIDES: Readonly<Record<string, string>> = {
  "MPL 2.0": "MPL-2.0",
  "Apache 2.0": "Apache-2.0",
  "Apache License 2.0": "Apache-2.0",
  BSD: "BSD-3-Clause",
};

export interface LicensedPackage {
  readonly name: string;
  readonly versions: readonly string[];
  readonly license: string;
}

export interface Violation {
  readonly name: string;
  readonly versions: readonly string[];
  readonly license: string;
  readonly reason: string;
}

/** The JSON of `pnpm licenses list --json`: license string → packages using it. */
export type PnpmLicensesJson = Readonly<Record<string, readonly PnpmLicenseEntry[]>>;

/** One package in that JSON. `paths` are its install folders, where its license file lives. */
export interface PnpmLicenseEntry {
  name: string;
  versions: string[];
  license?: string;
  homepage?: string;
  paths?: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");

/** Validates the output of `pnpm licenses list --json`; throws on an unexpected shape. */
export function parsePnpmLicensesJson(text: string): PnpmLicensesJson {
  const json: unknown = JSON.parse(text);
  if (!isRecord(json)) throw new Error("pnpm licenses list --json: expected an object");
  const result: Record<string, PnpmLicenseEntry[]> = {};
  for (const [license, packages] of Object.entries(json)) {
    if (!Array.isArray(packages)) throw new Error(`pnpm licenses list --json: "${license}" is not a list`);
    result[license] = packages.map((p: unknown) => {
      if (!isRecord(p) || typeof p["name"] !== "string" || !isStringArray(p["versions"]))
        throw new Error(`pnpm licenses list --json: unexpected entry under "${license}"`);
      const entry: PnpmLicenseEntry = { name: p["name"], versions: p["versions"] };
      if (typeof p["license"] === "string") entry.license = p["license"];
      if (typeof p["homepage"] === "string") entry.homepage = p["homepage"];
      if (isStringArray(p["paths"])) entry.paths = p["paths"];
      return entry;
    });
  }
  return result;
}

export function flattenPnpmLicenses(json: PnpmLicensesJson): LicensedPackage[] {
  return Object.entries(json).flatMap(([license, packages]) =>
    packages.map((p) => ({ name: p.name, versions: p.versions, license: p.license ?? license })),
  );
}

function tokenize(expression: string): string[] {
  return expression
    .replace(/[()]/g, " $& ")
    .trim()
    .split(/\s+/)
    .filter((t) => t !== "");
}

/**
 * Evaluates an SPDX expression: `OR` passes when any branch is allowed, `AND` when every
 * part is, `X WITH exception` as `X`. Returns null when the expression cannot be parsed.
 */
export function isExpressionAllowed(expression: string, isAllowed: (id: string) => boolean): boolean | null {
  const tokens = tokenize(expression);
  let pos = 0;
  const peek = () => tokens[pos];

  function primary(): boolean | null {
    const token = tokens[pos++];
    if (token === undefined || token === ")" || token === "AND" || token === "OR" || token === "WITH") return null;
    if (token === "(") {
      const inner = orExpr();
      return tokens[pos++] === ")" ? inner : null;
    }
    if (peek() === "WITH") {
      pos++;
      const exception = tokens[pos++];
      if (exception === undefined || exception === "(" || exception === ")") return null;
    }
    return isAllowed(token.replace(/\+$/, ""));
  }

  function andExpr(): boolean | null {
    let result = primary();
    while (result !== null && peek() === "AND") {
      pos++;
      const right = primary();
      result = right === null ? null : result && right;
    }
    return result;
  }

  function orExpr(): boolean | null {
    let result = andExpr();
    while (result !== null && peek() === "OR") {
      pos++;
      const right = andExpr();
      result = right === null ? null : result || right;
    }
    return result;
  }

  const result = orExpr();
  return pos === tokens.length ? result : null;
}

/**
 * Checks every package against the policy. `patched` names the packages in
 * `patchedDependencies`: an MPL-2.0 package may not be patched (ADR-0023).
 */
export function checkLicenses(
  packages: readonly LicensedPackage[],
  patched: ReadonlySet<string> = new Set(),
): Violation[] {
  const violations: Violation[] = [];
  for (const pkg of packages) {
    const fail = (reason: string) => violations.push({ ...pkg, reason });
    const raw = pkg.license.trim();
    if (raw === "" || raw === "Unknown" || raw === "UNLICENSED" || /^SEE LICEN[SC]E IN /i.test(raw)) {
      fail("missing or unknown license");
      continue;
    }
    const expression = LICENSE_OVERRIDES[raw] ?? raw;
    const isAllowed = (id: string) =>
      (ALLOWED.has(id) || (id === "CC-BY-4.0" && CC_BY_DATA_PACKAGES.has(pkg.name))) &&
      !(id === "MPL-2.0" && patched.has(pkg.name));
    const allowed = isExpressionAllowed(expression, isAllowed);
    if (allowed === null)
      fail("license is not a valid SPDX expression; add it to LICENSE_OVERRIDES if it is a known license");
    else if (!allowed) fail("license is outside the allow list (ADR-0023)");
  }
  return violations;
}

/** Package names listed under `patchedDependencies:` in pnpm-lock.yaml (keys `name@range` or `name`). */
export function patchedPackageNames(lockfile: string): Set<string> {
  const names = new Set<string>();
  const lines = lockfile.split(/\r?\n/);
  const start = lines.indexOf("patchedDependencies:");
  if (start === -1) return names;
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("    ")) continue; // a nested field of the previous entry
    const name = /^ {2}['"]?((?:@[^/@\s]+\/)?[^@\s:'"]+)/.exec(line)?.[1];
    if (name === undefined) break;
    names.add(name);
  }
  return names;
}
