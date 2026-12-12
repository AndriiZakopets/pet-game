// What a release.yml run deploys (ADR-0008 → Deploy only what changed, as amended by ADR-0003):
// a deployable is released when Turborepo marks its app package affected since the commit staging
// last released, or when staging has no entry for it yet. release-please's own files mark nothing
// affected, except that the version bump in the root package.json marks the web: its footer shows
// the release version (#270), so the Release PR commit builds, stages and promotes the web bundle
// and nothing else. Pure; affected-cli.ts runs git and Turborepo.
import { DEPLOYABLES, type Deployable } from "@pet-game/release-manifest";

/** release-please's files (ADR-0003 → Versions); the root package.json counts only for a version-only change. */
export const RELEASE_PLEASE_FILES = ["CHANGELOG.md", ".release-please-manifest.json", "release-please-config.json"];

const APP_PACKAGES: Readonly<Record<string, Deployable>> = {
  "@pet-game/web": "web",
  "@pet-game/room-server-standard": "room-server-standard",
  "@pet-game/room-server-realtime": "room-server-realtime",
};

/**
 * Inputs a deployable's build or run reads outside its package graph, which Turborepo's
 * affectedness misses: the web build runs the license notices script (turbo.json →
 * "@pet-game/web#build"), the images' build context filter applies to both room servers, and the
 * realtime VM's supervisor runs the realtime builds (infra applies it; the VM runs it from its next
 * boot), so only a realtime release with its bots (Form B) puts a supervisor change through a game.
 * Two limits until #209: Form B tests the new supervisor only if staging's VM boots for its game
 * (merge while the VM is stopped), and production's VM runs it from its next boot whatever Form B
 * found. Each supervisor-only change also promotes a new realtime build of an unchanged image, which
 * drains production's live rooms to it.
 */
const OUTSIDE_INPUTS: readonly (readonly [string, readonly Deployable[]])[] = [
  ["scripts/licenses/", ["web"]],
  ["scripts/setup/pnpm.ts", ["web"]],
  [".dockerignore", ["room-server-standard", "room-server-realtime"]],
  ["apps/realtime-supervisor/", ["room-server-realtime"]],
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
  // The Release PR commit's version bump reaches the footer (#270): the web bundle is built once and
  // promoted, so the build at the release commit is the one that carries the new version.
  if (input.versionOnlyPackageJson && input.changedFiles.includes("package.json")) affected.add("web");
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
