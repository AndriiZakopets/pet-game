// Golden replays in the browser (#64; engineering.md → Architecture 5, determinism): the core is
// bundled for this test only and every file in `replays/` is played in a blank page of each
// browser. The final hashes go to the CI job summary, next to the ones Node recorded.
import { appendFileSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

const entry = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const dir = new URL("../replays/", import.meta.url);
const goldens: unknown[] = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(new URL(f, dir), "utf8")));

interface Played {
  readonly name: string;
  readonly hash: number;
  readonly expected: number;
  readonly mismatch: string | null;
}

function isPlayed(value: unknown): value is Played[] {
  return (
    Array.isArray(value) &&
    value.every(
      (p: unknown) =>
        typeof p === "object" && p !== null && "name" in p && "hash" in p && "expected" in p && "mismatch" in p,
    )
  );
}

let bundle = "";

test.beforeAll(async () => {
  const output = await build({
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      minify: false,
      target: "es2024",
      lib: { entry, formats: ["iife"], name: "skylineCore", fileName: "core" },
    },
  });
  const first = Array.isArray(output) ? output[0] : output;
  if (first === undefined || !("output" in first)) throw new Error("the core bundle was not built");
  const chunk = first.output.find((o) => o.type === "chunk");
  if (chunk === undefined) throw new Error("the core bundle is empty");
  bundle = chunk.code;
});

test("golden replays hash as recorded", async ({ page, browserName }) => {
  expect(goldens.length).toBeGreaterThan(0);
  await page.setContent("<!doctype html><title>replay</title>");
  // The bundle defines `skylineCore` (src/index.ts); the last expression plays every golden file.
  const played: unknown = await page.evaluate(
    `${bundle};skylineCore.playGoldenFiles(${JSON.stringify(goldens)}).map((r) => ({ name: r.name, hash: r.actual.hash, expected: r.expected.hash, mismatch: r.mismatch }));`,
  );
  if (!isPlayed(played)) throw new Error(`unexpected result: ${JSON.stringify(played)}`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  for (const { name, hash, expected } of played) {
    console.log(`${browserName}: ${name}: final hash ${hash} (recorded in Node: ${expected})`);
    if (summary !== undefined) appendFileSync(summary, `| ${name} | ${browserName} | ${hash} | ${expected} |\n`);
  }
  expect(played).toHaveLength(goldens.length);
  for (const { name, mismatch } of played) expect(mismatch, name).toBeNull();
});
