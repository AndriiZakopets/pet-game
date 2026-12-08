/** Pure check of the running Node version against `.node-version` (ADR-0011: setup checks Node). */

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;

function parse(version: string): [number, number, number] | null {
  const match = VERSION.exec(version.trim());
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Returns null when `actual` is the required major at or above the required version, else a message. */
export function checkNodeVersion(actual: string, required: string): string | null {
  const want = parse(required);
  if (want === null) return `.node-version holds "${required.trim()}", not a version like 26.14.0`;
  const have = parse(actual);
  const fix = `install Node ${want[0]} (${want.join(".")} or a later ${want[0]}.x), for example with fnm or nvm`;
  if (have === null) return `cannot read the Node version "${actual}"; ${fix}`;
  if (have[0] !== want[0]) return `Node ${actual} is not Node ${want[0]}; ${fix}`;
  const [, haveMinor, havePatch] = have;
  const [, wantMinor, wantPatch] = want;
  const recentEnough = haveMinor === wantMinor ? havePatch >= wantPatch : haveMinor > wantMinor;
  return recentEnough ? null : `Node ${actual} is older than ${want.join(".")}; ${fix}`;
}
