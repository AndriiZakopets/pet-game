// Form B's decisions that do not need staging (`form-b.ts` is the shell): which parts run, whether
// the realtime room should move, how the parts start, and when a part's bots all reached B.
import type { RunSummary } from "@pet-game/bots/run";
import type { Deployable, ReleaseManifest } from "@pet-game/release-manifest";

export type Part = "realtime" | "lobby";

/** The room-server deployable whose release each part tests. */
export const PART_DEPLOYABLE: Readonly<Record<Part, Deployable>> = {
  lobby: "room-server-standard",
  realtime: "room-server-realtime",
};

/**
 * The parts of a release, in start order: the lobby when it contains the standard server, the
 * realtime game when it contains the realtime server. A part needs N on staging: its pool's entry
 * (the realtime game also the standard pool's, which creates the room). An empty image: not released.
 */
export function partsOf(
  before: ReleaseManifest | null,
  images: { readonly standard: string; readonly realtime: string },
): Part[] {
  const has = (d: Deployable) => before?.deployables[d] !== undefined;
  const parts: Part[] = [];
  if (images.standard !== "" && has("room-server-standard")) parts.push("lobby");
  if (images.realtime !== "" && has("room-server-standard") && has("room-server-realtime")) parts.push("realtime");
  return parts;
}

/**
 * Whether the realtime room should move to B: B names the simVersion N runs (live-compatibility.md
 * rule 1). N's comes from its manifest entry; a build released before #142 part 3 names none, and
 * then `fallback` (this checkout's) stands in for it.
 */
export function expectsMove(
  before: ReleaseManifest | null,
  after: ReleaseManifest | null,
  gameId: string,
  fallback: number,
): boolean {
  const n = before?.deployables["room-server-realtime"]?.simVersions?.[gameId] ?? fallback;
  return after?.deployables["room-server-realtime"]?.simVersions?.[gameId] === n;
}

/** One part's bots once started: the whole run, and when they all play. */
export interface StartedPart {
  readonly run: Promise<RunSummary>;
  readonly playing: Promise<void>;
}

/**
 * Starts the parts one after another, `spacingMs` apart, each once the one before plays (or failed).
 * A part whose run ends or fails before its bots play is a problem, never an exception: the release
 * must run anyway, and the bots are judged after it.
 */
export async function startParts<T extends StartedPart>(
  parts: readonly Part[],
  start: (part: Part) => T,
  wait: (ms: number) => Promise<void>,
  spacingMs: number,
): Promise<{ running: Map<Part, T>; playing: Part[]; problems: string[] }> {
  const running = new Map<Part, T>();
  const playing: Part[] = [];
  const problems: string[] = [];
  for (const part of parts) {
    if (running.size > 0) await wait(spacingMs);
    const started = start(part);
    running.set(part, started);
    const failure = await Promise.race([
      started.playing.then(() => null),
      started.run.then(
        () => "their run ended",
        (error: unknown) => `their run failed: ${error instanceof Error ? error.message : String(error)}`,
      ),
    ]);
    if (failure === null) playing.push(part);
    else problems.push(`the ${part} bots did not start playing on staging's N (infrastructure): ${failure}`);
  }
  return { running, playing, problems };
}

/** When every bot of a part had followed a migrate to `target` (ms since the epoch); `null`: not yet. */
export function arrivedAt(
  where: ReadonlyMap<number, { readonly url: string; readonly at: number }>,
  size: number,
  target: string,
): number | null {
  const all = [...where.values()];
  return all.length === size && all.every((w) => w.url === target) ? Math.max(...all.map((w) => w.at)) : null;
}

/** What Form B records on a release's room-server builds (manifest.ts form-b). */
export type Verdict = "unjudged" | "passed" | "failed";

/** What the judgement found: parts whose bots never played on N, and failed assertions of those that did. */
export interface Judgement {
  readonly notStarted: readonly string[];
  readonly failed: readonly string[];
}

/**
 * A failed assertion is `failed`. Bots that never played on N (an infrastructure problem) judged
 * nothing, so with no failed assertion the builds stay `unjudged`: the `form_b_rerelease` dispatch
 * may lift that, never a `failed` hold (form-b-rerelease.sh).
 */
export function verdictOf(judgement: Judgement): Verdict {
  if (judgement.failed.length > 0) return "failed";
  return judgement.notStarted.length > 0 ? "unjudged" : "passed";
}

/**
 * Form B around one release, failing closed: the release's builds are held as `unjudged` before
 * anything else, so a run that dies later (a timeout, a cancel, a failed manifest read) leaves them
 * held and a retry cannot promote them unjudged; only a finished judgement replaces the hold
 * (`verdictOf`). A failed release is not judged: its builds never ran, so their hold is inert.
 */
export async function formBSteps(steps: {
  readonly record: (verdict: Verdict) => Promise<void>;
  readonly start: () => Promise<void>;
  readonly release: () => Promise<number>;
  readonly judge: () => Promise<Judgement>;
}): Promise<number> {
  await steps.record("unjudged");
  await steps.start();
  const status = await steps.release();
  if (status !== 0) return status;
  const verdict = verdictOf(await steps.judge());
  await steps.record(verdict);
  return verdict === "passed" ? 0 : 1;
}

/** The release's room-server builds, `<deployable>=<build>`, for the parts Form B runs. */
export function partBuilds(parts: readonly Part[], env: Readonly<Record<string, string | undefined>>): string[] {
  const of = (name: string) => env[name] ?? env["BUILD"] ?? "";
  const builds: Record<Part, string> = { lobby: of("STANDARD_BUILD"), realtime: of("REALTIME_BUILD") };
  return parts.map((part) => {
    if (builds[part] === "") throw new Error(`no build id for ${PART_DEPLOYABLE[part]} (BUILD)`);
    return `${PART_DEPLOYABLE[part]}=${builds[part]}`;
  });
}
