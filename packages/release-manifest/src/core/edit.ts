// The pipelines' edits of a release manifest (ADR-0007 → Releases, drain and lineages; the stages
// of docs/runbooks/release-and-rollback.md): deploy a build dark as an entry's candidate, promote
// or drop the candidates, and decide what production takes from staging. Pure core; release.yml
// and ci.yml call them through scripts/release/manifest.ts, which reads and writes the files.
import {
  DEPLOYABLES,
  type Deployable,
  type Entry,
  type FormBHold,
  type FormBHolds,
  MANIFEST_VERSION,
  type Release,
  type ReleaseManifest,
} from "./manifest.ts";

/** A lineage's first manifest: no entries, so no process drains. */
export function emptyManifest(lineage: string): ReleaseManifest {
  return { version: MANIFEST_VERSION, lineage, deployables: {} };
}

function withoutCandidate(entry: Entry): Release {
  const { candidate: _candidate, ...release } = entry;
  return release;
}

function mapEntries(manifest: ReleaseManifest, edit: (entry: Entry) => Entry): ReleaseManifest {
  const deployables: Partial<Record<Deployable, Entry>> = {};
  for (const deployable of DEPLOYABLES) {
    const entry = manifest.deployables[deployable];
    if (entry !== undefined) deployables[deployable] = edit(entry);
  }
  return { ...manifest, deployables: { ...manifest.deployables, ...deployables } };
}

/**
 * Stage 1, deploy dark: `release` becomes the deployable's candidate; the entry's build keeps
 * every new room. With no entry yet (the lineage's first release) the release is both the entry
 * and its candidate: there is no older build to keep serving.
 */
export function withCandidate(manifest: ReleaseManifest, deployable: Deployable, release: Release): ReleaseManifest {
  const entry = manifest.deployables[deployable];
  const next: Entry = entry === undefined ? { ...release, candidate: release } : { ...entry, candidate: release };
  return { ...manifest, deployables: { ...manifest.deployables, [deployable]: next } };
}

/** Stage 4, promote: every candidate becomes its entry's build; processes on the old builds drain. */
export function promoteCandidates(manifest: ReleaseManifest): ReleaseManifest {
  return mapEntries(manifest, (entry) => entry.candidate ?? withoutCandidate(entry));
}

/**
 * The candidates a manifest still names, `<deployable> <build>`. Between releases there are none:
 * one left over is a release that died before its rollback (a killed run), and the next release's
 * promote would make it a build, so release-lineage.sh refuses to start until it is dropped.
 */
export function pendingCandidates(manifest: ReleaseManifest): string[] {
  return DEPLOYABLES.flatMap((deployable) => {
    const build = manifest.deployables[deployable]?.candidate?.build;
    return build === undefined ? [] : [`${deployable} ${build}`];
  });
}

/**
 * Rollback scenario A (smoke or canary failed): the candidates go; the entries are as before the
 * release. A first release (`withCandidate` with no entry: the candidate's build is the entry's
 * own) leaves no entry at all, so the next release deploys that deployable again. Build ids are
 * unique per release run, so an existing entry never has its own build as a candidate.
 */
export function dropCandidates(manifest: ReleaseManifest): ReleaseManifest {
  const deployables: Partial<Record<Deployable, Entry>> = {};
  for (const deployable of DEPLOYABLES) {
    const entry = manifest.deployables[deployable];
    if (entry !== undefined && entry.candidate?.build !== entry.build)
      deployables[deployable] = withoutCandidate(entry);
  }
  const { deployables: _all, ...rest } = manifest;
  const unknown = Object.fromEntries(
    Object.entries(manifest.deployables).filter(([name]) => !DEPLOYABLES.some((d) => d === name)),
  );
  return { ...rest, deployables: { ...unknown, ...deployables } };
}

/** How many earlier web releases a web release carries the assets of: with its own, the last 3. */
export const CARRIED_WEB_RELEASES = 2;

/**
 * The archives a new web release (`archive`) carries the assets of: the entry's own archive, then
 * the ones the entry carried, newest first, without `archive` itself and without repeats, at most
 * `CARRIED_WEB_RELEASES`. A lineage's first web release carries nothing.
 */
export function carriedArchives(entry: Entry | undefined, archive: string): string[] {
  const earlier = [entry?.archive, ...(entry?.carried ?? [])].filter(
    (a): a is string => a !== undefined && a !== archive,
  );
  return [...new Set(earlier)].slice(0, CARRIED_WEB_RELEASES);
}

/** Cloud Run tags to remove when `keep` serve (stage 6, retire): every other `b-<build>` tag. */
export function retiredTags(tags: readonly string[], keep: readonly string[]): string[] {
  return tags.filter((tag) => tag.startsWith("b-") && !keep.some((build) => tag === `b-${build}`));
}

/**
 * Records Form B on the room-server `builds` of one staging release (`FormBHolds`): `failed` or
 * `unjudged` holds each of them; `passed` lifts the holds of exactly those builds and no other.
 */
export function withFormB(
  manifest: ReleaseManifest,
  verdict: {
    readonly commit: string;
    readonly result: FormBHold | "passed";
    readonly builds: { readonly [D in Deployable]?: string | undefined };
  },
): ReleaseManifest {
  const held: Partial<Record<Deployable, { readonly build: string; readonly why: FormBHold }>> = {};
  for (const deployable of DEPLOYABLES) {
    const before = manifest.formB?.held[deployable];
    const build = verdict.builds[deployable];
    const now =
      build === undefined
        ? before
        : verdict.result !== "passed"
          ? { build, why: verdict.result }
          : before?.build === build
            ? undefined
            : before;
    if (now !== undefined) held[deployable] = now;
  }
  const holds: FormBHolds = { commit: verdict.commit, held };
  return { ...manifest, formB: holds };
}

/** Records that the lineage now runs everything of `commit` (see `ReleaseManifest.commit`). */
export function markReleased(manifest: ReleaseManifest, commit: string): ReleaseManifest {
  return { ...manifest, commit };
}

/** Deployables whose build in `source` (staging) differs from `target`'s (production): what a promotion deploys. */
export function changedDeployables(target: ReleaseManifest, source: ReleaseManifest): Deployable[] {
  return DEPLOYABLES.filter((d) => {
    const build = source.deployables[d]?.build;
    return build !== undefined && build !== target.deployables[d]?.build;
  });
}

/** The Form B holds on builds `staging` still runs; a hold on a build it replaced is inert. */
export function activeHolds(
  staging: ReleaseManifest,
): { readonly deployable: Deployable; readonly build: string; readonly why: FormBHold }[] {
  return DEPLOYABLES.flatMap((deployable) => {
    const hold = staging.formB?.held[deployable];
    return hold !== undefined && hold.build === staging.deployables[deployable]?.build
      ? [{ deployable, build: hold.build, why: hold.why }]
      : [];
  });
}

export type Promotable = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/**
 * ADR-0003 → Flow, step 4: production takes staging's builds only when staging passed at the
 * release tag's commit or its parent (the Release PR commit itself changes no deployable) and no
 * candidate is pending, which would mean a staging run is in progress or failed. A Form B hold
 * (failed or unjudged) refuses while staging still runs that build, so a retry or a later commit
 * that releases no room server cannot carry it to production.
 */
export function promotable(
  staging: ReleaseManifest,
  tag: { readonly commit: string; readonly parent: string },
): Promotable {
  const pending = DEPLOYABLES.filter((d) => staging.deployables[d]?.candidate !== undefined);
  if (pending.length > 0) return { ok: false, reason: `staging has candidates still pending: ${pending.join(", ")}` };
  if (staging.commit === undefined) return { ok: false, reason: "staging has not released a commit yet" };
  const held = activeHolds(staging).map((h) => `${h.deployable} ${h.build} (${h.why})`);
  if (held.length > 0)
    return { ok: false, reason: `deploy-during-game (Form B) holds ${held.join(", ")}, which staging still runs` };
  if (staging.commit !== tag.commit && staging.commit !== tag.parent)
    return {
      ok: false,
      reason: `staging last released ${staging.commit}, neither the tag commit ${tag.commit} nor its parent ${tag.parent}`,
    };
  return { ok: true };
}
