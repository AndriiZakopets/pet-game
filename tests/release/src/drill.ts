// The weekly rollback drill on staging (ADR-0011 → Rollback drill; release.yml → rollback-drill;
// scripts/release/rollback-drill.sh): bots play on staging's current build N, a release of N's own
// images with an injected fault runs, and its canary must fail and roll back (scenario A) while
// the bots keep playing on N.
//
//   node tests/release/src/drill.ts --commit=<staging's commit> -- <release command…>
//
// The parts are Form B's (form-b.ts): 4 bots in a probe-event lobby and 7 in a probe-realtime game,
// for each room server staging runs. Passes (exit 0) only when the release failed on the fault
// (`fault-injected` in its output after release-lineage.sh started its canary), staging's
// manifest names exactly what it named before, the dark tag `b-<BUILD>` is gone from
// room-standard (`deploy.sh tags`), and every part's bots kept ADR-0011's assertions
// 1–3 on N (drill-parts.ts → checkDrill). It writes nothing to the manifest: no Form B hold. The
// JSON report goes to stdout.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BotRun } from "./check.ts";
import { canaryFaultWatcher, checkDrill, drillParts } from "./drill-parts.ts";
import {
  LINEAGE,
  MAX_RESUME_GAP_MS,
  PART_SPACING_MS,
  PLAY_AFTER_MS,
  botRun,
  deploy,
  manifestNow,
  runRelease,
  sleep,
  startPart,
} from "./form-b.ts";
import { type Part, startParts } from "./form-b-parts.ts";

const log = (line: string) => process.stderr.write(`[drill] ${line}\n`);

/** room-standard's Cloud Run tags on staging; `null` when they cannot be read. */
async function readTags(): Promise<string[] | null> {
  try {
    return (await deploy("tags", LINEAGE)).split(/\s+/).filter((t) => t !== "");
  } catch (error) {
    log(`could not read room-standard's tags: ${String(error)}`);
    return null;
  }
}

async function main(command: readonly string[]): Promise<number> {
  const dir = mkdtempSync(join(tmpdir(), "drill-"));
  const before = await manifestNow(dir, "n.json");
  if (before === null) throw new Error("staging has no release manifest");
  const parts = drillParts(before);
  if (parts.length === 0) throw new Error("staging runs no room server to drill");
  const mainUrl = await deploy("main-url", LINEAGE);
  const stop = new AbortController();
  const bots = await startParts(
    parts,
    (part) => startPart(part, mainUrl, stop.signal, log),
    (ms) => sleep(ms),
    PART_SPACING_MS,
  );
  log(`bots playing on N: ${bots.playing.join(", ") || "none"}; releasing with the fault on`);

  const watcher = canaryFaultWatcher();
  const status = await runRelease(command, watcher.feed);
  const faultSeen = watcher.seen();
  log(`the release exited ${status}${faultSeen ? ", on the injected fault in its canary" : ""}`);
  const after = await manifestNow(dir, "after.json");
  const build = process.env["BUILD"];
  if (build === undefined || build === "") throw new Error("BUILD is not set (rollback-drill.sh sets it)");
  const tagsAfter = await readTags();
  log(`playing ${PLAY_AFTER_MS / 1_000} s more`);
  await sleep(PLAY_AFTER_MS);
  stop.abort();

  const results = new Map<Part, BotRun>();
  for (const [part, { run }] of bots.running) {
    const [result] = await Promise.allSettled([run]);
    if (result !== undefined && bots.playing.includes(part)) results.set(part, botRun(result));
  }
  const problems = checkDrill({
    status,
    faultSeen,
    before,
    after,
    darkTag: `b-${build}`,
    tagsAfter,
    parts,
    bots: results,
    notStarted: bots.notStarted,
    mainUrl,
    maxResumeGapMs: MAX_RESUME_GAP_MS,
  });
  console.log(
    JSON.stringify({ status, faultSeen, bots: Object.fromEntries(results), after, tagsAfter, problems }, null, 2),
  );
  log(problems.length === 0 ? "passed" : `failed: ${problems.length} problems`);
  return problems.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  const separator = process.argv.indexOf("--");
  const command = separator === -1 ? [] : process.argv.slice(separator + 1);
  try {
    if (command.length === 0)
      throw new Error("usage: node tests/release/src/drill.ts --commit=<staging's commit> -- <release command…>");
    process.exitCode = await main(command);
  } catch (error) {
    log(error instanceof Error ? (error.stack ?? error.message) : String(error));
    process.exitCode = 1;
  }
  // The bots' sockets are closed; anything left (a timer) must not keep the job waiting.
  process.exit();
}
