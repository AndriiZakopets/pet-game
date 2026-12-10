// What a release.yml run deploys (ADR-0008 → Deploy only what changed, as amended by ADR-0003):
// a deployable is released when Turborepo marks its app package affected since the commit staging
// last released, or when staging has no entry for it yet. release-please's own files mark nothing
// affected, so the Release PR commit deploys nothing new. Pure; affected-cli.ts runs git and Turborepo.
import { DEPLOYABLES, type Deployable } from "@pet-game/release-manifest";

/** release-please's files (ADR-0003 → Versions); the root package.json counts only for a version-only change. */
export const RELEASE_PLEASE_FILES = ["CHANGELOG.md", ".release-please-manifest.json", "release-please-config.json"];

const APP_PACKAGES: Readonly<Record<string, Deployable>> = {
  "@pet-game/web": "web",
  "@pet-game/room-server-standard": "room-server-standard",
  "@pet-game/room-server-realtime": "room-server-realtime",
};

/**
 * Inputs a deployable's build reads outside its package graph, which Turborepo's affectedness
 * misses: the web build runs the license notices script (turbo.json → "@pet-game/web#build"),
 * and the images' build context filter applies to both room servers.
 */
const OUTSIDE_INPUTS: readonly (readonly [string, readonly Deployable[]])[] = [
  ["scripts/licenses/", ["web"]],
  ["scripts/setup/pnpm.ts", ["web"]],
  [".dockerignore", ["room-server-standard", "room-server-realtime"]],
];

export interface AffectedInput {
  /** The commit staging last released; `null`: no release yet, so everything. */
  readonly base: string | null;
  /** Files changed between the base and the commit being released. */
  readonly changedFiles: readonly string[];
  /** The root package.json changed only in its `version` (release-please). */
  readonly versionOnlyPackageJson: boolean;
  /** Package names Turborepo marks affected since the base (`turbo ls --affected`). */
  readonly turboAffected: readonly string[];
  /** Deployables staging's manifest has an entry for. */
  readonly deployed: readonly Deployable[];
}

/** Changed files that can mark a deployable affected: all but release-please's. */
export function relevantFiles(changedFiles: readonly string[], versionOnlyPackageJson: boolean): string[] {
  return changedFiles.filter(
    (f) => !RELEASE_PLEASE_FILES.includes(f) && !(f === "package.json" && versionOnlyPackageJson),
  );
}

export function affectedDeployables(input: AffectedInput): Deployable[] {
  if (input.base === null) return [...DEPLOYABLES];
  const relevant = relevantFiles(input.changedFiles, input.versionOnlyPackageJson);
  const affected = new Set<Deployable>(DEPLOYABLES.filter((d) => !input.deployed.includes(d)));
  if (relevant.length > 0) {
    for (const name of input.turboAffected) {
      const deployable = APP_PACKAGES[name];
      if (deployable !== undefined) affected.add(deployable);
    }
    for (const [prefix, deployables] of OUTSIDE_INPUTS)
      if (relevant.some((f) => f.startsWith(prefix))) for (const d of deployables) affected.add(d);
  }
  return DEPLOYABLES.filter((d) => affected.has(d));
}

function withoutVersion(text: string): unknown {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null) return parsed;
  return Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== "version"));
}

/** Whether two versions of the root package.json differ only in `version`. */
export function versionOnlyChange(before: string, after: string): boolean {
  return before !== after && JSON.stringify(withoutVersion(before)) === JSON.stringify(withoutVersion(after));
}
