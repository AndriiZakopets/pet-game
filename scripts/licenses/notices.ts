/**
 * Third-party licenses file (ADR-0023): the license notices of the packages a client bundle
 * ships, so the MIT, BSD, ISC and Apache-2.0 notices that minification strips travel with it.
 * Pure functions over the data of `pnpm licenses list --json --prod`; the shell is emit-notices.ts.
 */

export interface Notice {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly homepage?: string;
  /** The package's license file, or undefined when it ships none. */
  readonly text: string | undefined;
}

/** Prefer LICENSE, then LICENCE, COPYING and NOTICE, in that order; any extension. */
const LICENSE_FILE = /^(licen[sc]e|copying|notice)([.-].*)?$/i;
const rank = (file: string): number =>
  ["license", "licence", "copying", "notice"].indexOf(file.toLowerCase().replace(/[.-].*$/, ""));

/** Picks the license file from a package folder's file names, or undefined when there is none. */
export function pickLicenseFile(fileNames: readonly string[]): string | undefined {
  return fileNames
    .filter((f) => LICENSE_FILE.test(f))
    .toSorted((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b))[0];
}

const RULE = "-".repeat(72);

/** The whole file: a header, then one section per package, sorted by name and version. */
export function formatNotices(notices: readonly Notice[]): string {
  const sorted = notices.toSorted(
    (a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"),
  );
  const sections = sorted.map((n) => {
    const lines = [RULE, `${n.name}@${n.version}`, `License: ${n.license}`];
    if (n.homepage !== undefined) lines.push(`Homepage: ${n.homepage}`);
    lines.push("", n.text?.trim() ?? "(The package ships no license file; its license is named above.)");
    return lines.join("\n");
  });
  const header = [
    "Third-party software in this website",
    "",
    "This website includes the open-source packages below. Each is listed with its license",
    "and the license text or notice the package ships.",
    "",
  ].join("\n");
  return `${header}\n${sections.join("\n\n")}\n`;
}
