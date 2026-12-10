// `pnpm --filter @pet-game/release-tests fixtures`: writes the golden fixtures of the current
// protocol and snapshot versions when they do not exist yet, and records the SHA-256 of each new
// file in `fixtures/released.json`. It never rewrites a file that exists: a version's fixtures are
// frozen once committed (`fixtures.test.ts` fails on a changed one). Run it after bumping
// `PROTOCOL_VERSION` or the probe's `SIM_VERSION`, and commit what it writes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { CURRENT, protocolFiles, sha256, snapshotFiles } from "./format.ts";

const FIXTURES = resolve(import.meta.dirname, "../../fixtures");
const RELEASED = join(FIXTURES, "released.json");

const released: Record<string, string> = existsSync(RELEASED)
  ? z.record(z.string(), z.string()).parse(JSON.parse(readFileSync(RELEASED, "utf8")))
  : {};
for (const [dir, files] of [
  [CURRENT.protocol, protocolFiles()],
  [CURRENT.snapshot, snapshotFiles()],
] as const) {
  if (existsSync(join(FIXTURES, dir))) {
    console.log(`${dir}: exists, left as it is`);
    continue;
  }
  mkdirSync(join(FIXTURES, dir), { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(FIXTURES, dir, name), text);
    released[`${dir}/${name}`] = sha256(text);
  }
  console.log(`${dir}: written`);
}
const sorted = Object.fromEntries(Object.entries(released).toSorted(([a], [b]) => a.localeCompare(b)));
writeFileSync(RELEASED, `${JSON.stringify(sorted, null, 2)}\n`);
