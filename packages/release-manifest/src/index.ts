// The release manifest (ADR-0007 → Releases, drain and lineages): one JSON object per lineage that
// names, for each deployable, the build that serves it (commit, build, image digest or web archive,
// URL) and optionally a `candidate` deployed dark for smoke and canary. Pure: parsing and the
// decisions the room servers, the pipelines and the VM supervisor make from it.
import { z } from "zod";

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
 * A build id: it becomes the Cloud Run tag `b-<build>` and the VM path `/b/<build>/`, so lowercase
 * letters, digits and inner hyphens, at most 40 characters.
 */
export const BUILD_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

const releaseSchema = z.strictObject({
  commit: z.string().regex(/^[0-9a-f]{7,40}$/),
  build: z.string().regex(BUILD_PATTERN),
  /** Image by digest: `<registry>/<repository>/<image>@sha256:<hex>` (room servers). */
  image: z
    .string()
    .regex(/^[a-z0-9.-]+\/[a-z0-9._/-]+@sha256:[0-9a-f]{64}$/)
    .optional(),
  /** Where the build serves: the revision's tag URL, the VM path, the web channel. */
  url: z.url({ protocol: /^https?$/ }).optional(),
  /** The web release archive: `gs://<bucket>/web/<build>.tar.gz`. */
  archive: z
    .string()
    .regex(/^gs:\/\/[a-z0-9._-]+\/.+$/)
    .optional(),
});

const entrySchema = releaseSchema.extend({ candidate: releaseSchema.optional() });

const manifestSchema = z.strictObject({
  version: z.literal(MANIFEST_VERSION),
  lineage: z.string().regex(/^(production|staging|pr-[1-9][0-9]*|local|ci)$/),
  deployables: z.strictObject({
    web: entrySchema.optional(),
    "room-server-standard": entrySchema.optional(),
    "room-server-realtime": entrySchema.optional(),
  }),
});

export type Release = z.infer<typeof releaseSchema>;
export type Entry = z.infer<typeof entrySchema>;
export type ReleaseManifest = z.infer<typeof manifestSchema>;

/** Parses a manifest's JSON text; throws with the reason when it is not one. */
export function parseManifest(text: string): ReleaseManifest {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("release manifest is not JSON");
  }
  const parsed = manifestSchema.safeParse(value);
  if (!parsed.success) throw new Error(`release manifest is invalid: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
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
