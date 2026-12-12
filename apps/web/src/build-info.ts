// What the footer says about the running build (#270). Pure; vite.config.ts feeds it git and the
// environment at build time and bakes the result into the bundle (`BUILD_LABEL`), so the page never
// fetches it. The bundle is built once and promoted (ADR-0007), so it cannot know where it runs.
// It names a release only when it was built from the Release PR commit (release.yml sets
// RELEASE_BUILD from the gate; scripts/release/affected.ts makes that commit build the web);
// every other build, in staging, a preview or locally, names its commit.

export type BuildLabel =
  | { readonly kind: "release"; readonly version: string }
  | { readonly kind: "build"; readonly build: string };

export interface BuildLabelInput {
  /** `version` of the root package.json: release-please bumps it in the Release PR. */
  readonly packageVersion: string;
  /** `git rev-parse HEAD`, or the CI commit; `undefined` when neither is known. */
  readonly commit: string | undefined;
  /** This build is the Release PR commit's. */
  readonly release: boolean;
  /** `vite` (the dev server) rather than `vite build`. */
  readonly serve: boolean;
}

const SEMVER = /^\d+\.\d+\.\d+$/;
const COMMIT = /^[0-9a-f]{7,40}$/i;

export function resolveBuildLabel({ packageVersion, commit, release, serve }: BuildLabelInput): BuildLabel {
  if (release && !serve) {
    // A release build with no readable version must not ship a made-up one.
    if (!SEMVER.test(packageVersion))
      throw new Error(`release build, but the root package.json version is not X.Y.Z: "${packageVersion}"`);
    return { kind: "release", version: `v${packageVersion}` };
  }
  const short = commit !== undefined && COMMIT.test(commit) ? commit.slice(0, 7).toLowerCase() : "unknown";
  return { kind: "build", build: serve ? `${short}-dev` : short };
}
