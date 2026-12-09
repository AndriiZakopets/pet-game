// Removes the git worktrees of this repository that are no longer used (#159): those of merged
// or closed pull requests, review worktrees of merged or closed PRs, and clean detached HEADs
// on origin/main. Dry run by default; `--apply` removes them with `git worktree remove` (never
// --force), deletes their local branches and runs `git worktree prune`. Rules: plan.ts.
//
//   node scripts/worktrees/prune.ts            # list what would go and what stays, with reasons
//   node scripts/worktrees/prune.ts --apply    # remove them
//   pnpm worktrees:prune [--apply]             # the same
//
// Needs only Node and `gh` (logged in) on PATH, no install, so it runs from any worktree.
// `--no-fetch` skips the `git fetch origin` that refreshes the remote branches first.
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import {
  type Decision,
  type PullRequest,
  type WorktreeFacts,
  decide,
  formatDecisions,
  parsePullRequests,
  parseWorktreeList,
  pullRequestFor,
} from "./plan.ts";

export type PruneOptions = {
  /** A directory inside the repository; the worktree it belongs to is never removed. */
  readonly cwd: string;
  readonly apply: boolean;
  readonly fetch: boolean;
  /** Every pull request of the repository, any state. */
  readonly listPullRequests: () => readonly PullRequest[];
  readonly log: (line: string) => void;
};

export type PruneResult = {
  readonly decisions: readonly Decision[];
  /** Worktrees actually removed (apply only). */
  readonly removed: readonly string[];
  /** Removals git refused (apply only), with its message. */
  readonly failed: readonly { path: string; error: string }[];
};

function git(cwd: string, args: readonly string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function gitSucceeds(cwd: string, args: readonly string[]): boolean {
  try {
    git(cwd, args);
    return true;
  } catch {
    return false;
  }
}

/** A path in one form for comparison: real path, forward slashes, case-folded on Windows. */
function samePathKey(path: string): string {
  let real = resolve(path);
  try {
    real = realpathSync.native(real);
  } catch {
    // A missing directory keeps its resolved path.
  }
  const slashed = real.replace(/\\/g, "/");
  return process.platform === "win32" ? slashed.toLowerCase() : slashed;
}

/** Commits of `head` that are on no remote-tracking branch and not in `prHead` (when known locally). */
function hasUnpushedCommits(cwd: string, head: string, prHead: string | null): boolean {
  const exclude = ["--remotes"];
  if (prHead !== null && gitSucceeds(cwd, ["cat-file", "-e", `${prHead}^{commit}`])) exclude.push(prHead);
  return git(cwd, ["rev-list", "-n", "1", head, "--not", ...exclude]).trim() !== "";
}

function gatherFacts(cwd: string, pullRequests: readonly PullRequest[]): WorktreeFacts[] {
  const current = samePathKey(git(cwd, ["rev-parse", "--show-toplevel"]).trim());
  const hasOriginMain = gitSucceeds(cwd, ["rev-parse", "--verify", "--quiet", "refs/remotes/origin/main"]);
  return parseWorktreeList(git(cwd, ["worktree", "list", "--porcelain"])).map((worktree, index) => {
    const isMain = index === 0;
    const isCurrent = samePathKey(worktree.path) === current;
    const pullRequest = pullRequestFor(worktree.branch, pullRequests);
    // Facts that need the directory are gathered only where a rule can still remove the worktree.
    const inspect =
      !isMain && !isCurrent && !worktree.bare && !worktree.prunable && !worktree.locked && worktree.head !== null;
    const head = worktree.head ?? "";
    const dirty = inspect && git(worktree.path, ["status", "--porcelain"]).trim() !== "";
    const unpushed = inspect && !dirty && hasUnpushedCommits(cwd, head, pullRequest?.headRefOid ?? null);
    const onOriginMain =
      inspect && hasOriginMain && gitSucceeds(cwd, ["merge-base", "--is-ancestor", head, "refs/remotes/origin/main"]);
    return { worktree, isMain, isCurrent, dirty, unpushed, onOriginMain, pullRequest };
  });
}

export function prune(options: PruneOptions): PruneResult {
  const { cwd, log } = options;
  if (options.fetch) git(cwd, ["fetch", "--quiet", "origin"]);
  const decisions = gatherFacts(cwd, options.listPullRequests()).map(decide);
  for (const line of formatDecisions(decisions)) log(line);

  const toRemove = decisions.filter((d) => d.action === "remove");
  const toPrune = decisions.filter((d) => d.action === "prune");
  const kept = decisions.length - toRemove.length - toPrune.length;
  log(`${decisions.length} worktrees: ${toRemove.length} to remove, ${toPrune.length} missing, ${kept} kept.`);
  if (!options.apply) {
    log("Dry run: nothing removed. Run again with --apply to remove them.");
    return { decisions, removed: [], failed: [] };
  }

  const removed: string[] = [];
  const failed: { path: string; error: string }[] = [];
  for (const d of toRemove) {
    try {
      git(cwd, ["worktree", "remove", d.path]);
      removed.push(d.path);
      if (d.deleteBranch && d.branch !== null) git(cwd, ["branch", "-D", d.branch]);
    } catch (error) {
      const message = error instanceof Error && "stderr" in error ? String(error.stderr).trim() : String(error);
      failed.push({ path: d.path, error: message });
      log(`failed ${d.path}: ${message}`);
    }
  }
  git(cwd, ["worktree", "prune"]);
  const left = parseWorktreeList(git(cwd, ["worktree", "list", "--porcelain"])).length;
  log(`Removed ${removed.length} worktrees, ${failed.length} failed; ${left} left.`);
  return { decisions, removed, failed };
}

/** Every pull request of the repository `cwd` belongs to, through the owner's `gh` login (ADR-0022). */
export function listPullRequestsWithGh(cwd: string): PullRequest[] {
  const out = execFileSync(
    "gh",
    ["pr", "list", "--state", "all", "--limit", "5000", "--json", "number,state,headRefName,headRefOid"],
    {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return parsePullRequests(out);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== "--apply" && a !== "--no-fetch");
  if (unknown.length > 0) {
    console.error(`Unknown argument: ${unknown.join(" ")}. Usage: prune.ts [--apply] [--no-fetch]`);
    process.exit(2);
  }
  const cwd = process.cwd();
  const result = prune({
    cwd,
    apply: args.includes("--apply"),
    fetch: !args.includes("--no-fetch"),
    listPullRequests: () => listPullRequestsWithGh(cwd),
    log: (line) => console.log(line),
  });
  if (result.failed.length > 0) process.exitCode = 1;
}
