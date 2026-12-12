// Form B's decisions that do not need staging (`form-b.ts` is the shell): which parts run, whether
// the realtime room should move, how the parts start, and when a part's bots all reached B.
import type { RunSummary } from "@pet-game/bots/run";
import type { Deployable, ReleaseManifest } from "@pet-game/release-manifest";
import { type StagingRun, checkStaging } from "./check.ts";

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
 * The parts whose B host the bots resolve before the release and keep for the run (#223): B's tag
 * URL on `run.app`, whose addresses stay the same. Not the realtime part: the VM gets a new address
 * at each boot (Form B's room start may boot it), so a kept answer can point where nothing listens (#257).
 */
export function warmedParts(parts: readonly Part[]): Part[] {
  return parts.filter((part) => part === "lobby");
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
 * Starting a part again in a new room when its run ends or fails before its bots play, at most
 * `maxAttempts` times in all and within `budgetMs` of its first start: each attempt gets only the
 * time left (`start`'s `startTimeoutMs`), so a part never waits longer than `budgetMs`. The standard pool gives up on a stopped realtime
 * VM after 90 s (`start-failed`), and a cold boot can take longer (release runs 48859432693 and
 * 48864465406, #223); the next room finds the VM up.
 */
export interface StartRetry {
  readonly budgetMs: number;
  readonly maxAttempts: number;
  readonly retryMs: number;
  readonly now: () => number;
}

/**
 * Starts the parts one after another, `spacingMs` apart, each once the one before plays (or failed).
 * A part whose run ends or fails before its bots play is started again within `retry` (without one,
 * `start` is called once, with no time limit of its own); after that it
 * is a problem, never an exception: the release must run anyway, and the bots are judged after it.
 */
export async function startParts<T extends StartedPart>(
  parts: readonly Part[],
  start: (part: Part, startTimeoutMs?: number) => T,
  wait: (ms: number) => Promise<void>,
  spacingMs: number,
  retry?: StartRetry,
): Promise<{ running: Map<Part, T>; playing: Part[]; notStarted: Map<Part, string> }> {
  const running = new Map<Part, T>();
  const playing: Part[] = [];
  const notStarted = new Map<Part, string>();
  for (const part of parts) {
    if (running.size > 0) await wait(spacingMs);
    const first = retry?.now() ?? 0;
    const left = () => (retry === undefined ? 0 : first + retry.budgetMs - retry.now());
    const failures: string[] = [];
    for (;;) {
      const started = retry === undefined ? start(part) : start(part, Math.max(1, left()));
      running.set(part, started);
      const failure = await Promise.race([
        started.playing.then(() => null),
        started.run.then(
          (summary) => `their run ended${summary.problems.length > 0 ? ` (${summary.problems.join("; ")})` : ""}`,
          (error: unknown) => `their run failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
      ]);
      if (failure === null) {
        playing.push(part);
        break;
      }
      failures.push(failure);
      if (retry === undefined || failures.length >= retry.maxAttempts || left() <= retry.retryMs) {
        notStarted.set(
          part,
          `the ${part} bots did not start playing on staging's N (infrastructure): ${failures.join("; then ")}`,
        );
        break;
      }
      await wait(retry.retryMs);
    }
  }
  return { running, playing, notStarted };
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

/**
 * What the judgement found for one part: its bots never played on N (`notStarted`), its assertions
 * that failed, or a move into B it could not test (`untested`: N kept its room in a game).
 */
export interface Judgement {
  readonly notStarted: string | null;
  readonly failed: readonly string[];
  readonly untested: string | null;
}

/**
 * A failed assertion is `failed`. A part that judged nothing of B (its bots never played on N, or
 * N never moved its room) stays `unjudged`: the `form_b_rerelease` dispatch may lift that, never a
 * `failed` hold (form-b-rerelease.sh).
 */
export function verdictOf(judgement: Judgement): Verdict {
  if (judgement.failed.length > 0) return "failed";
  return judgement.notStarted !== null || judgement.untested !== null ? "unjudged" : "passed";
}

/**
 * `inGameMoves` from the text of a room server's `/health`: `null` when it is not a boolean there,
 * including an empty or non-JSON body (a build from before #206, or a server already going away).
 */
export function inGameMovesOfHealth(text: string): boolean | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const value = typeof body === "object" && body !== null && "inGameMoves" in body ? body.inGameMoves : null;
  return typeof value === "boolean" ? value : null;
}

/**
 * N kept the realtime room in its game: no bot moved and none is on B. That is N's side, never B's
 * (N moves a room whatever B does), usually N running without in-game moves because its VM booted
 * before the supervisor set `IN_GAME_MOVES` (ADR-0007 → Joiners during a drain). The move into B
 * is then untested; rule 1 (the room stays and plays on) is still checked.
 */
export function stayedOnN(
  bots: readonly { readonly moves: number; readonly url: string | null }[],
  target: string | null,
): boolean {
  // No B URL is B's fault (its manifest entry), not N keeping the room: the move assertions judge it.
  if (target === null) return false;
  return bots.length > 0 && bots.every((bot) => bot.moves === 0 && bot.url !== target);
}

/**
 * Each part's judgement from the run (`report`: both parts' bots, `null` for a part whose bots did
 * not play on N), the parts that did not start (`notStarted`, from `startParts`), and N's realtime
 * build's `/health` `inGameMoves` (`null`: not reported or not read).
 *
 * A realtime room N kept (`stayedOnN`) is judged by rule 1 instead of the move: the room stays and
 * plays on, so every bot must still be playing on N, with no error. If N reported in-game moves on,
 * keeping the room is a failure too; otherwise the move into B is untested (`unjudged`).
 */
export function judgeParts(
  report: StagingRun,
  parts: readonly Part[],
  notStarted: ReadonlyMap<Part, string>,
  nInGameMoves: boolean | null,
): Map<Part, Judgement> {
  const judged = new Map<Part, Judgement>();
  for (const part of parts) {
    const run = report[part];
    const why = notStarted.get(part);
    if (why !== undefined || run === null) {
      judged.set(part, { notStarted: why ?? `the ${part} bots did not play on N`, failed: [], untested: null });
      continue;
    }
    const stayed = part === "realtime" && report.sameSimVersion && stayedOnN(run.bots, report.targets.realtime);
    const failed = checkStaging({
      ...report,
      realtime: part === "realtime" ? run : null,
      lobby: part === "lobby" ? run : null,
      // N kept its room: rule 1 (it stays and plays on) instead of the move, checked there.
      sameSimVersion: stayed ? false : report.sameSimVersion,
    });
    if (!stayed) {
      judged.set(part, { notStarted: null, failed, untested: null });
      continue;
    }
    if (nInGameMoves === true)
      failed.push("N had in-game moves and still kept the realtime room in its game (assertion 4)");
    const untested =
      nInGameMoves === true
        ? null
        : `N kept the realtime room in its game, so the move into B is untested (N's /health inGameMoves: ${nInGameMoves === null ? "not reported" : "false"})`;
    judged.set(part, { notStarted: null, failed, untested });
  }
  return judged;
}

/**
 * Form B around one release, failing closed: the release's builds are held as `unjudged` before
 * anything else, so a run that dies later (a timeout, a cancel, a failed manifest read) leaves them
 * held and a retry cannot promote them unjudged; only a finished judgement replaces a hold, part by
 * part (`verdictOf`): a lobby that passed lifts the standard build's hold whatever the realtime
 * part found. A failed release is not judged: its builds never ran, so their hold is inert.
 * `beforeRelease` gets the parts whose bots play on N, after they started and before the release:
 * the moment N is up (the realtime VM boots for the game) and still runs.
 */
export async function formBSteps(steps: {
  readonly parts: readonly Part[];
  readonly record: (verdict: Verdict, parts: readonly Part[]) => Promise<void>;
  /** Starts the bots on N; returns the parts whose bots play there. */
  readonly start: () => Promise<readonly Part[]>;
  readonly beforeRelease: (playing: readonly Part[]) => Promise<void>;
  readonly release: () => Promise<number>;
  readonly judge: () => Promise<ReadonlyMap<Part, Judgement>>;
}): Promise<number> {
  await steps.record("unjudged", steps.parts);
  await steps.beforeRelease(await steps.start());
  const status = await steps.release();
  if (status !== 0) return status;
  const judged = await steps.judge();
  const verdicts = new Map(steps.parts.map((part) => [part, verdictOfPart(judged.get(part))]));
  for (const verdict of ["failed", "unjudged", "passed"] as const) {
    const parts = steps.parts.filter((part) => verdicts.get(part) === verdict);
    if (parts.length > 0) await steps.record(verdict, parts);
  }
  return [...verdicts.values()].every((verdict) => verdict === "passed") ? 0 : 1;
}

function verdictOfPart(judgement: Judgement | undefined): Verdict {
  return judgement === undefined ? "unjudged" : verdictOf(judgement);
}

/** The build id the release gives a part's room server: its own variable, else BUILD. */
export function partBuild(part: Part, env: Readonly<Record<string, string | undefined>>): string {
  const build = env[part === "lobby" ? "STANDARD_BUILD" : "REALTIME_BUILD"] ?? env["BUILD"] ?? "";
  if (build === "") throw new Error(`no build id for ${PART_DEPLOYABLE[part]} (BUILD)`);
  return build;
}

/** The release's room-server builds, `<deployable>=<build>`, for the parts Form B runs. */
export function partBuilds(parts: readonly Part[], env: Readonly<Record<string, string | undefined>>): string[] {
  return parts.map((part) => `${PART_DEPLOYABLE[part]}=${partBuild(part, env)}`);
}
