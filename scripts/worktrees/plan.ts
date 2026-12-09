// Pure core of the worktree prune (#159): reads `git worktree list --porcelain`, finds each
// worktree's pull request and decides which worktrees are safe to remove, with a reason for
// every decision. No I/O here; prune.ts gathers the facts and acts on the decisions.

export type Worktree = {
  readonly path: string;
  readonly head: string | null;
  /** Short branch name (`feat/1-x`), or null for a detached HEAD or a bare entry. */
  readonly branch: string | null;
  readonly bare: boolean;
  readonly locked: boolean;
  /** git reports the worktree's directory as missing; `git worktree prune` clears it. */
  readonly prunable: boolean;
};

export type PullRequestState = "OPEN" | "MERGED" | "CLOSED";

export type PullRequest = {
  readonly number: number;
  readonly state: PullRequestState;
  readonly headRefName: string;
  readonly headRefOid: string;
};

/** What the shell found out about one worktree. */
export type WorktreeFacts = {
  readonly worktree: Worktree;
  /** The repository's main checkout (the first entry git lists). */
  readonly isMain: boolean;
  /** The worktree the script runs from. */
  readonly isCurrent: boolean;
  /** Milliseconds since the newest of its HEAD log, HEAD, index and directory changed; null when not measured. */
  readonly idleMs: number | null;
  /** Uncommitted or untracked changes (`git status --porcelain` is not empty). */
  readonly dirty: boolean;
  /** Ignored files that are not rebuildable output (`keptIgnoredPaths`), which `git worktree remove` would delete. */
  readonly keptIgnored: readonly string[];
  /** HEAD has commits that are on no remote-tracking branch and not in its pull request's head. */
  readonly unpushed: boolean;
  /** HEAD is `origin/main` or one of its ancestors. */
  readonly onOriginMain: boolean;
  /** The pull request the worktree belongs to (`pullRequestFor`), if any. */
  readonly pullRequest: PullRequest | null;
};

export type Decision = {
  readonly path: string;
  readonly branch: string | null;
  /** remove: `git worktree remove`; prune: the directory is gone, `git worktree prune` clears it. */
  readonly action: "remove" | "keep" | "prune";
  readonly reason: string;
  /** Delete the local branch once the worktree is removed (its pull request is merged or closed). */
  readonly deleteBranch: boolean;
};

/** Parses `git worktree list --porcelain`: blank-line-separated records of `key value` lines. */
export function parseWorktreeList(porcelain: string): Worktree[] {
  const worktrees: Worktree[] = [];
  for (const record of porcelain.replace(/\r\n/g, "\n").split(/\n\n+/)) {
    const lines = record.split("\n").filter((line) => line !== "");
    const first = lines[0];
    if (first === undefined || !first.startsWith("worktree ")) continue;
    let head: string | null = null;
    let branch: string | null = null;
    let bare = false;
    let locked = false;
    let prunable = false;
    for (const line of lines.slice(1)) {
      const [key = "", ...rest] = line.split(" ");
      const value = rest.join(" ");
      if (key === "HEAD") head = value;
      else if (key === "branch") branch = value.replace(/^refs\/heads\//, "");
      else if (key === "bare") bare = true;
      else if (key === "locked") locked = true;
      else if (key === "prunable") prunable = true;
    }
    worktrees.push({ path: first.slice("worktree ".length), head, branch, bare, locked, prunable });
  }
  return worktrees;
}

function isPullRequest(value: unknown): value is PullRequest {
  return (
    typeof value === "object" &&
    value !== null &&
    "number" in value &&
    typeof value.number === "number" &&
    "state" in value &&
    (value.state === "OPEN" || value.state === "MERGED" || value.state === "CLOSED") &&
    "headRefName" in value &&
    typeof value.headRefName === "string" &&
    "headRefOid" in value &&
    typeof value.headRefOid === "string"
  );
}

/** Reads `gh pr list --json number,state,headRefName,headRefOid`; throws on anything else. */
export function parsePullRequests(json: string): PullRequest[] {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data) || !data.every(isPullRequest)) {
    throw new Error("gh pr list returned something other than a list of pull requests");
  }
  return data;
}

/** The PR number of a review branch: `t3/review-pr-<N>` or `t3/review-pr-<N>-<anything>`. */
export function reviewPullRequestNumber(branch: string): number | null {
  const match = /^t3\/review-pr-(\d+)(?:-.*)?$/.exec(branch);
  return match?.[1] === undefined ? null : Number(match[1]);
}

/**
 * The pull request a branch belongs to: PR N for a review branch; otherwise the PR whose head
 * is the branch, preferring an open one, then the newest.
 */
export function pullRequestFor(branch: string | null, pullRequests: readonly PullRequest[]): PullRequest | null {
  if (branch === null) return null;
  const reviewed = reviewPullRequestNumber(branch);
  if (reviewed !== null) return pullRequests.find((pr) => pr.number === reviewed) ?? null;
  const own = pullRequests.filter((pr) => pr.headRefName === branch);
  const open = own.find((pr) => pr.state === "OPEN");
  if (open !== undefined) return open;
  return own.reduce<PullRequest | null>(
    (newest, pr) => (newest === null || pr.number > newest.number ? pr : newest),
    null,
  );
}

/** Default idle window: a worktree used within it may belong to a live session and is kept. */
export const DEFAULT_IDLE_HOURS = 24;

/**
 * Path segments of ignored output that a build, an install or a test run recreates, so
 * `git worktree remove` may delete it. Any other ignored file (`.env*`, keys, `*.tfstate*`,
 * `*.tfplan`, `.local/`, editor settings) keeps its worktree.
 */
const REBUILDABLE_SEGMENTS: ReadonlySet<string> = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".turbo",
  ".terraform",
  "playwright-report",
  "test-results",
  ".DS_Store",
  "Thumbs.db",
]);

/** The ignored paths (`git ls-files --others --ignored --exclude-standard --directory`) that are not rebuildable output. */
export function keptIgnoredPaths(ignored: readonly string[]): string[] {
  return ignored.filter((path) => {
    const segments = path.split("/").filter((segment) => segment !== "");
    const last = segments.at(-1) ?? "";
    return !segments.some((segment) => REBUILDABLE_SEGMENTS.has(segment)) && !last.endsWith(".tsbuildinfo");
  });
}

function formatAge(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : `${(minutes / 60).toFixed(1)} h`;
}

/**
 * Keep or remove one worktree. The keep rules come first, so no remove rule can override them.
 * A worktree used within `idleWindowMs` is kept whatever its PR: a live agent or reviewer may
 * still be in it.
 */
export function decide(facts: WorktreeFacts, idleWindowMs: number = DEFAULT_IDLE_HOURS * 3_600_000): Decision {
  const { worktree, pullRequest } = facts;
  const keep = (reason: string): Decision => ({
    path: worktree.path,
    branch: worktree.branch,
    action: "keep",
    reason,
    deleteBranch: false,
  });
  const remove = (reason: string, deleteBranch: boolean): Decision => ({
    path: worktree.path,
    branch: worktree.branch,
    action: "remove",
    reason,
    deleteBranch,
  });

  if (facts.isMain) return keep("the main checkout");
  if (facts.isCurrent) return keep("the worktree this runs from");
  if (worktree.bare) return keep("a bare repository");
  if (worktree.prunable) {
    return {
      path: worktree.path,
      branch: worktree.branch,
      action: "prune",
      reason: "its directory is gone",
      deleteBranch: false,
    };
  }
  if (worktree.locked) return keep("locked (git worktree unlock to release it)");
  if (facts.idleMs !== null && facts.idleMs < idleWindowMs) {
    return keep(`used ${formatAge(facts.idleMs)} ago, within the ${formatAge(idleWindowMs)} idle window`);
  }
  if (facts.dirty) return keep("uncommitted or untracked changes");
  if (facts.keptIgnored.length > 0) {
    const shown = facts.keptIgnored.slice(0, 3).join(", ");
    const more = facts.keptIgnored.length > 3 ? ` and ${facts.keptIgnored.length - 3} more` : "";
    return keep(`ignored files that are not build output: ${shown}${more}`);
  }
  if (facts.unpushed) return keep("commits that are on no remote branch");

  if (worktree.branch === null) {
    return facts.onOriginMain
      ? remove("detached HEAD on origin/main", false)
      : keep("detached HEAD not on origin/main");
  }
  const review = reviewPullRequestNumber(worktree.branch) !== null;
  if (pullRequest === null) return keep(review ? "review branch of an unknown PR" : "no pull request for this branch");
  if (pullRequest.state === "OPEN") return keep(`PR #${pullRequest.number} is open`);
  const state = pullRequest.state === "MERGED" ? "merged" : "closed";
  return remove(
    review ? `reviewed PR #${pullRequest.number} is ${state}` : `PR #${pullRequest.number} is ${state}`,
    true,
  );
}

/** One line per decision, removals first, for the dry run and the apply log. */
export function formatDecisions(decisions: readonly Decision[]): string[] {
  const order = { remove: 0, prune: 1, keep: 2 } as const;
  return decisions
    .toSorted((a, b) => order[a.action] - order[b.action])
    .map((d) => `${d.action.padEnd(6)} ${d.path}${d.branch === null ? "" : ` [${d.branch}]`}: ${d.reason}`);
}
