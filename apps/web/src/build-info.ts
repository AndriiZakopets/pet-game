// What the footer says about the running build (#270): the short commit it was built from.
// Pure; vite.config.ts feeds it git and the environment at build time and bakes the result into the
// bundle (`BUILD_NAME`), so the page never fetches it. The bundle is built once and promoted
// (ADR-0007), so it names the commit, not the environment it runs in, and not a release version
// (a Release PR commit builds no web bundle, so a version would need a redeploy per release).

export interface BuildEnvInput {
  /** The process environment of the build (`GITHUB_SHA`). */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Vite's command: `build` or `serve` (the dev server). */
  readonly command: "build" | "serve";
  /** `git rev-parse HEAD` when git answered; the CI's `GITHUB_SHA` is the fallback. */
  readonly gitCommit: string | undefined;
}

const COMMIT = /^[0-9a-f]{7,40}$/i;

/** `908b057`; `908b057-dev` under the dev server; `unknown` when no usable commit is known (no git, a tarball). */
export function buildName({ env, command, gitCommit }: BuildEnvInput): string {
  const commit = gitCommit ?? env["GITHUB_SHA"];
  const short = commit !== undefined && COMMIT.test(commit) ? commit.slice(0, 7).toLowerCase() : "unknown";
  return command === "serve" ? `${short}-dev` : short;
}
