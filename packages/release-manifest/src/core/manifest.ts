// The release manifest's shape and the decisions made from it (ADR-0007 → Releases, drain and
// lineages): which builds a pool keeps running, whether a room-server process drains, where the
// standard pool hands a starting game off. Pure core (engineering.md → Core paths); parsing and
// validation live in the shell, `../index.ts`.

export const MANIFEST_VERSION = 1;

export const DEPLOYABLES = ["web", "room-server-standard", "room-server-realtime"] as const;
export type Deployable = (typeof DEPLOYABLES)[number];

export type Pool = "standard" | "realtime";

/** The deployable that serves each room-server pool. */
export const POOL_DEPLOYABLE: Readonly<Record<Pool, Deployable>> = {
  standard: "room-server-standard",
  realtime: "room-server-realtime",
};

/**
 * A build id: it becomes the Cloud Run tag `b-<build>` and the VM path `/<lineage>/b/<build>`, so lowercase
 * letters, digits and inner hyphens, at most 40 characters.
 */
export const BUILD_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/**
 * One build of a deployable. Readers keep fields they do not know (`live-compatibility.md` rule 6:
 * build N reads what N+1 writes), so every object here may carry more.
 */
export interface Release {
  readonly commit: string;
  readonly build: string;
  /** Image by digest: `<registry>/<repository>/<image>@sha256:<hex>` (room servers). */
  readonly image?: string | undefined;
  /** Where the build serves: the revision's tag URL, the VM path, the web channel. */
  readonly url?: string | undefined;
  /** The web release archive: `gs://<bucket>/web/<build>.tar.gz`. */
  readonly archive?: string | undefined;
  /**
   * Web only: the archives of the earlier releases whose hashed assets this release also serves,
   * newest first (`live-compatibility.md` rule 4: a tab opened on an older release still loads
   * its lazy chunks). See `carriedArchives`.
   */
  readonly carried?: readonly string[] | undefined;
  /**
   * Realtime room servers: the `simVersion` of each game the build runs, by game id. A draining
   * build moves a room in a game only to a build that names the game's `simVersion` as its own,
   * because only that build can read the room snapshot (ADR-0017 → Versions; #142).
   */
  readonly simVersions?: Readonly<Record<string, number>> | undefined;
}

export interface Entry extends Release {
  /** Deployed dark for smoke and canary; gets no new rooms until promoted. */
  readonly candidate?: Release | undefined;
}

/** Why Form B holds a build: its assertions failed, or it was never judged (Form B did not finish). */
export type FormBHold = "failed" | "unjudged";

/**
 * Staging only: the deploy-during-game test's holds (Form B, ADR-0011; #142), written by
 * `tests/release/src/form-b.ts`. Before a release it judges, Form B holds each room-server build
 * the release brings as `unjudged`; its verdict then lifts the holds of the builds it passed or
 * marks them `failed`. A pass lifts only the builds it judged, so a later release of one room
 * server never lifts another's hold. `promotable` refuses production while a held build is one
 * staging runs; a new build of that deployable makes the hold inert. A release Form B skips (no
 * room server in it, or no earlier build on staging to start bots on) writes nothing.
 */
export interface FormBHolds {
  /** The commit of the last release Form B judged or started to. */
  readonly commit: string;
  readonly held: { readonly [D in Deployable]?: { readonly build: string; readonly why: FormBHold } | undefined };
}

export interface ReleaseManifest {
  readonly version: typeof MANIFEST_VERSION;
  readonly lineage: string;
  /**
   * The commit of `main` this lineage last released in full (release.yml writes it when a staging
   * run passes, with or without new builds). The next run's affected set is computed against it,
   * and production is promoted only when staging's is the release tag's commit or its parent.
   */
  readonly commit?: string | undefined;
  readonly deployables: { readonly [D in Deployable]?: Entry | undefined };
  readonly formB?: FormBHolds | undefined;
}

/** Builds that the entry wants running: its build, and its candidate's. */
export function wantedBuilds(entry: Entry | undefined): string[] {
  if (entry === undefined) return [];
  return entry.candidate === undefined || entry.candidate.build === entry.build
    ? [entry.build]
    : [entry.build, entry.candidate.build];
}

export interface PoolState {
  /** The manifest names another build for this pool: no new rooms here; rooms move at safe points. */
  readonly draining: boolean;
  /** Where this pool's rooms go: the entry's build. `null` when the manifest has no entry for the pool. */
  readonly target: Release | null;
}

/**
 * What a room-server process of `pool` running `build` does under `manifest` (ADR-0007 → Drain by
 * pull). It drains when the entry names neither its build nor, as the candidate, its build. A
 * lineage whose manifest has no entry for the pool yet drains nothing.
 */
export function poolState(manifest: ReleaseManifest, pool: Pool, build: string): PoolState {
  const entry = manifest.deployables[POOL_DEPLOYABLE[pool]];
  if (entry === undefined) return { draining: false, target: null };
  const { candidate: _candidate, ...target } = entry;
  return { draining: !wantedBuilds(entry).includes(build), target };
}

/**
 * Where the standard pool hands a starting realtime game off (ADR-0017 → Room runtime): the
 * realtime entry's build. A standard candidate hands off to the realtime candidate when there is
 * one, so smoke and canary run the dark builds together.
 */
export function handOffTarget(manifest: ReleaseManifest, standardBuild: string): Release | null {
  const realtime = manifest.deployables["room-server-realtime"];
  if (realtime === undefined) return null;
  const standard = manifest.deployables["room-server-standard"];
  const { candidate, ...current } = realtime;
  const isCandidate = standard?.candidate?.build === standardBuild && standard.build !== standardBuild;
  return isCandidate && candidate !== undefined ? candidate : current;
}
