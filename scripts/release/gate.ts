// The release gate (ADR-0008 → Release gate, narrowed by ADR-0003): release.yml deploys a commit
// on `main` only if a pull request merge produced it (a squash commit counts) and that PR's CI run
// passed. A Release PR commit has no PR CI run (release-please opens it with the default token),
// so it is gated on the `ci.yml` run of its push to `main`. A commit no PR produced raises the
// alarm. Pure: check-gate.ts gathers the facts with `gh` and acts on the decision.

/**
 * The branch release-please keeps its Release PR on (ADR-0003 → Branches). It has no component
 * suffix only because release-please-config.json sets `separate-pull-requests: false` (17.12.0
 * would otherwise default to separate PRs for a single package, on `…--components--pet-game`).
 */
export const RELEASE_PR_BRANCH = "release-please--branches--main";

export interface PullFacts {
  readonly number: number;
  readonly mergedAt: string | null;
  readonly mergeCommitSha: string | null;
  readonly baseRef: string;
  readonly headRef: string;
  readonly headSha: string;
}

export interface CiRun {
  readonly event: string;
  readonly headSha: string;
  /** `queued`, `in_progress`, `completed`, … */
  readonly status: string;
  /** `success`, `failure`, `cancelled`, … once completed. */
  readonly conclusion: string | null;
  readonly createdAt: string;
}

export type GateDecision =
  | { readonly kind: "deploy"; readonly pr: number; readonly releasePr: boolean; readonly reason: string }
  /** The CI run that decides is missing or still running: ask again later. */
  | { readonly kind: "wait"; readonly reason: string }
  /** A PR merge whose CI did not pass: the run fails, nothing deploys. */
  | { readonly kind: "refuse"; readonly reason: string }
  /** Not a PR merge at all: the run fails and an issue is opened. */
  | { readonly kind: "alarm"; readonly reason: string };

/** The `ci.yml` run that decides: the PR's last run on its head, or the push run of a Release PR commit. */
function decidingRun(runs: readonly CiRun[], event: string, headSha: string): CiRun | undefined {
  return runs
    .filter((r) => r.event === event && r.headSha === headSha)
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

/** The pull request whose merge into `main` produced `sha`, if any. */
function mergedPull(sha: string, pulls: readonly PullFacts[]): PullFacts | undefined {
  return pulls.find((p) => p.mergedAt !== null && p.mergeCommitSha === sha && p.baseRef === "main");
}

/**
 * Whether `ci.yml`'s push run of `sha` needs its jobs (#202; ci-scope.ts). Only a topic PR's
 * squash merge into `main` skips them: that PR's CI passed on the same tree (the merge checklist
 * rebases first). The Release PR's commit, whose push run the gate reads, and any commit with no
 * merged PR found (a direct push, or a merge GitHub does not list yet) run in full.
 */
export function pushRunNeeded(sha: string, pulls: readonly PullFacts[]): boolean {
  const pr = mergedPull(sha, pulls);
  return pr === undefined || pr.headRef === RELEASE_PR_BRANCH;
}

export function decideGate(sha: string, pulls: readonly PullFacts[], runs: readonly CiRun[]): GateDecision {
  const pr = mergedPull(sha, pulls);
  if (pr === undefined) return { kind: "alarm", reason: `commit ${sha} on main is not the merge of a pull request` };
  const releasePr = pr.headRef === RELEASE_PR_BRANCH;
  const what = releasePr ? `the ci.yml push run of Release PR #${pr.number}'s commit` : `PR #${pr.number}'s ci.yml run`;
  const run = releasePr ? decidingRun(runs, "push", sha) : decidingRun(runs, "pull_request", pr.headSha);
  if (run === undefined)
    return releasePr
      ? { kind: "wait", reason: `${what} has not started` }
      : { kind: "refuse", reason: `${what} is missing` };
  if (run.status !== "completed") return { kind: "wait", reason: `${what} is ${run.status}` };
  if (run.conclusion !== "success") return { kind: "refuse", reason: `${what} ended ${String(run.conclusion)}` };
  return { kind: "deploy", pr: pr.number, releasePr, reason: `${what} passed` };
}
