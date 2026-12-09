// Golden replays in the browser (ADR-0011 level 3: "the same replays in three browsers inside
// e2e"; engineering.md → Architecture 5, determinism). The replays of `games/probe/core` are
// bundled here for the test only, so nothing of it ships in the web build, and played in a blank
// page of each browser. `pnpm e2e` runs Chromium; `pnpm --filter @pet-game/web e2e:all` runs
// Chromium, Firefox and WebKit. The Node half is `games/probe/core/src/golden.test.ts`.
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

const entry = fileURLToPath(new URL("../../../games/probe/core/src/golden.ts", import.meta.url));

interface Played {
  readonly name: string;
  readonly result: unknown;
  readonly expected: unknown;
}

function isPlayed(value: unknown): value is Played[] {
  return (
    Array.isArray(value) &&
    value.every((p: unknown) => typeof p === "object" && p !== null && "name" in p && "result" in p && "expected" in p)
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
      lib: { entry, formats: ["iife"], name: "probeGolden", fileName: "golden" },
    },
  });
  const first = Array.isArray(output) ? output[0] : output;
  if (first === undefined || !("output" in first)) throw new Error("the golden replay bundle was not built");
  const chunk = first.output.find((o) => o.type === "chunk");
  if (chunk === undefined) throw new Error("the golden replay bundle is empty");
  bundle = chunk.code;
});

test("golden replays hash as recorded", async ({ page }) => {
  await page.setContent("<!doctype html><title>replay</title>");
  // The bundle defines `probeGolden` (games/probe/core/src/golden.ts) and the last line plays it.
  const played: unknown = await page.evaluate(`${bundle};probeGolden.playGoldenReplays();`);
  if (!isPlayed(played)) throw new Error(`unexpected result: ${JSON.stringify(played)}`);
  expect(played.length).toBeGreaterThan(0);
  for (const { name, result, expected } of played) expect(result, name).toEqual(expected);
});
