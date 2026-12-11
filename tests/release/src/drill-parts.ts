// The rollback drill's decisions (ADR-0011 → Rollback drill; scripts/release/rollback-drill.sh),
// pure: which parts it plays, and whether it passed. drill.ts is the shell around them.
import { DEPLOYABLES, type Entry, type ReleaseManifest } from "@pet-game/release-manifest";
import { type BotRun, checkKeptOnN } from "./check.ts";
import { PART_DEPLOYABLE, type Part, partsOf } from "./form-b-parts.ts";

/** The marker the room server answers an injected fault with (packages/room-server/src/fault.ts). */
export const FAULT_MARKER = "fault-injected";
/** The line release-lineage.sh writes before its canary. */
export const CANARY_MARKER = "release-lineage: canary";

/**
 * Follows the release's output, chunk by chunk: whether the injected fault showed after the canary
 * started (a fault in the first smoke is not the canary failing). A marker split across chunks counts.
 */
export function canaryFaultWatcher(): { readonly feed: (chunk: string) => void; readonly seen: () => boolean } {
  let tail = "";
  let canary = false;
  let fault = false;
  return {
    feed: (chunk) => {
      tail += chunk;
      if (!canary) {
        const at = tail.indexOf(CANARY_MARKER);
        if (at !== -1) {
          canary = true;
          tail = tail.slice(at + CANARY_MARKER.length);
        }
      }
      if (canary && tail.includes(FAULT_MARKER)) fault = true;
      tail = tail.slice(-Math.max(CANARY_MARKER.length, FAULT_MARKER.length));
    },
    seen: () => fault,
  };
}

/** The parts the drill plays: Form B's, for the room servers staging runs (both images go out again). */
export function drillParts(before: ReleaseManifest | null): Part[] {
  const image = (part: Part) => before?.deployables[PART_DEPLOYABLE[part]]?.image ?? "";
  return partsOf(before, { standard: image("lobby"), realtime: image("realtime") });
}

export interface DrillRun {
  /** The release command's exit status. */
  readonly status: number;
  /** Whether its output showed the injected fault after the canary started (`canaryFaultWatcher`). */
  readonly faultSeen: boolean;
  readonly before: ReleaseManifest;
  /** Staging's manifest after the release; `null`: not read. */
  readonly after: ReleaseManifest | null;
  /** The dark revision's Cloud Run tag, `b-<build>`. */
  readonly darkTag: string;
  /** room-standard's tags after the release (`deploy.sh tags`); `null`: not read. */
  readonly tagsAfter: readonly string[] | null;
  readonly parts: readonly Part[];
  /** Each part's bots, or why they did not start playing on N. */
  readonly bots: ReadonlyMap<Part, BotRun>;
  readonly notStarted: ReadonlyMap<Part, string>;
  /** The URL the lobby bots joined: staging's main room-standard URL. */
  readonly mainUrl: string;
  readonly maxResumeGapMs: number;
}

/** An entry without its candidate, keys sorted: what it releases to players. */
function released(entry: Entry | undefined): string {
  if (entry === undefined) return "none";
  const fields = Object.entries(entry).filter(([k, v]) => k !== "candidate" && v !== undefined);
  return JSON.stringify(Object.fromEntries(fields.toSorted(([a], [b]) => a.localeCompare(b))));
}

/**
 * The drill's problems; none: it passed. The release must fail on the injected fault (the
 * canary, after the smoke's room), staging's manifest must name exactly what it named before
 * (the same entries, no candidate left), the dark revision's tag must be gone, and every part's
 * bots must have kept playing on N.
 */
export function checkDrill(run: DrillRun): string[] {
  const problems: string[] = [];
  if (run.status === 0) problems.push("the release passed: the injected fault did not fail its canary");
  else if (!run.faultSeen)
    problems.push(
      `the release failed (exit ${run.status}), but not on the injected fault in its canary (${FAULT_MARKER})`,
    );

  if (run.after === null) problems.push("staging's manifest after the drill was not read");
  else {
    if (run.after.commit !== run.before.commit)
      problems.push(`staging's commit is ${String(run.after.commit)}, not ${String(run.before.commit)} as before`);
    for (const d of DEPLOYABLES) {
      const before = run.before.deployables[d];
      const after = run.after.deployables[d];
      if (after?.candidate !== undefined) problems.push(`${d} still has the candidate ${after.candidate.build}`);
      if (released(before) !== released(after))
        problems.push(`${d} is ${String(after?.build)}, not N's ${String(before?.build)} (or its entry changed)`);
    }
  }

  if (run.tagsAfter === null) problems.push("room-standard's tags after the drill were not read");
  else if (run.tagsAfter.includes(run.darkTag))
    problems.push(`room-standard still has the dark tag ${run.darkTag}: the rollback did not untag it`);

  for (const part of run.parts) {
    const why = run.notStarted.get(part);
    const group = run.bots.get(part);
    if (why !== undefined || group === undefined) {
      problems.push(`the ${part} bots did not play on N: ${why ?? "no report"}`);
      continue;
    }
    const nUrl = part === "lobby" ? run.mainUrl : (run.before.deployables["room-server-realtime"]?.url ?? "");
    problems.push(...checkKeptOnN(part, group, nUrl, run.maxResumeGapMs));
  }
  return problems;
}
