// Removes the git worktrees of this repository that are no longer used (#159): those of merged
// or closed pull requests, review worktrees of merged or closed PRs, and clean detached HEADs
// on origin/main, once idle for the idle window. It sweeps every worktree of the repository,
// wherever it runs from. Dry run by default; `--apply` removes them with `git worktree remove` (never
// --force), deletes their local branches and runs `git worktree prune`. Rules: plan.ts.
//
//   node scripts/worktrees/prune.ts            # list what would go and what stays, with reasons
//   node scripts/worktrees/prune.ts --apply    # remove them
//   pnpm worktrees:prune [--apply]             # the same
//
// Needs only Node and `gh` (logged in) on PATH, no install, so it runs from any worktree.
// `--no-fetch` skips the `git fetch origin` that refreshes the remote branches first.
// `--idle-hours <n>` sets the idle window (default 24): a worktree used more recently is kept.
import { execFileSync } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  DEFAULT_IDLE_HOURS,
  type Decision,
  type PullRequest,
  type WorktreeFacts,
  decide,
  formatDecisions,
  keptIgnoredPaths,
  parsePullRequests,
  parseWorktreeList,
  pullRequestFor,
} from "./plan.ts";

export type PruneOptions = {
  /** A directory inside the repository; the worktree it belongs to is never removed. */
  readonly cwd: string;
  readonly apply: boolean;
  readonly fetch: boolean;
  /** Hours since a worktree's last use below which it is kept. */
  readonly idleHours: number;
  /** The current time in milliseconds (tests fix it). */
  readonly now: number;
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
  /** Local branches git refused to delete after their worktree was removed (apply only). */
  readonly branchFailed: readonly { branch: string; error: string }[];
};

// GIT_OPTIONAL_LOCKS=0: `git status` must not refresh another worktree's index or take its index.lock.
const gitEnv = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };

function git(cwd: string, args: readonly string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    env: gitEnv,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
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

function errorText(error: unknown): string {
  return error instanceof Error && "stderr" in error ? String(error.stderr).trim() : String(error);
}

/** Milliseconds since the worktree was last used: the newest of its HEAD log, HEAD, index and directory. */
function idleMs(path: string, now: number): number {
  const gitDir = git(path, ["rev-parse", "--absolute-git-dir"]).trim();
  const times = [join(gitDir, "logs", "HEAD"), join(gitDir, "HEAD"), join(gitDir, "index"), path].map(
    (file) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0,
  );
  return now - Math.max(...times);
}

function gatherFacts(cwd: string, pullRequests: readonly PullRequest[], now: number): WorktreeFacts[] {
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
    const idle = inspect ? idleMs(worktree.path, now) : null;
    const dirty = inspect && git(worktree.path, ["status", "--porcelain"]).trim() !== "";
    const ignored = inspect
      ? git(worktree.path, ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory"])
          .split("\n")
          .filter((line) => line !== "")
      : [];
    const unpushed = inspect && !dirty && hasUnpushedCommits(cwd, head, pullRequest?.headRefOid ?? null);
    const onOriginMain =
      inspect && hasOriginMain && gitSucceeds(cwd, ["merge-base", "--is-ancestor", head, "refs/remotes/origin/main"]);
    return {
      worktree,
      isMain,
      isCurrent,
      idleMs: idle,
      dirty,
      keptIgnored: keptIgnoredPaths(ignored),
      unpushed,
      onOriginMain,
      pullRequest,
    };
  });
}

export function prune(options: PruneOptions): PruneResult {
  const { cwd, log } = options;
  if (options.fetch) git(cwd, ["fetch", "--quiet", "origin"]);
  const idleWindowMs = options.idleHours * 3_600_000;
  const decisions = gatherFacts(cwd, options.listPullRequests(), options.now).map((f) => decide(f, idleWindowMs));
  for (const line of formatDecisions(decisions)) log(line);

  const toRemove = decisions.filter((d) => d.action === "remove");
  const toPrune = decisions.filter((d) => d.action === "prune");
  const kept = decisions.length - toRemove.length - toPrune.length;
  log(`${decisions.length} worktrees: ${toRemove.length} to remove, ${toPrune.length} missing, ${kept} kept.`);
  if (!options.apply) {
    log("Dry run: nothing removed. Run again with --apply to remove them.");
    return { decisions, removed: [], failed: [], branchFailed: [] };
  }

  const removed: string[] = [];
  const failed: { path: string; error: string }[] = [];
  const branchFailed: { branch: string; error: string }[] = [];
  for (const d of toRemove) {
    try {
      git(cwd, ["worktree", "remove", d.path]);
    } catch (error) {
      failed.push({ path: d.path, error: errorText(error) });
      log(`failed to remove ${d.path}: ${errorText(error)}`);
      continue;
    }
    removed.push(d.path);
    if (!d.deleteBranch || d.branch === null) continue;
    try {
      git(cwd, ["branch", "-D", d.branch]);
    } catch (error) {
      branchFailed.push({ branch: d.branch, error: errorText(error) });
      log(`removed ${d.path}, but failed to delete branch ${d.branch}: ${errorText(error)}`);
    }
  }
  git(cwd, ["worktree", "prune"]);
  const left = parseWorktreeList(git(cwd, ["worktree", "list", "--porcelain"])).length;
  log(
    `Removed ${removed.length} worktrees, ${failed.length} failed, ${branchFailed.length} branches not deleted; ${left} left.`,
  );
  return { decisions, removed, failed, branchFailed };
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
  const usage = "Usage: prune.ts [--apply] [--no-fetch] [--idle-hours <n>]";
  const args = process.argv.slice(2);
  let idleHours = DEFAULT_IDLE_HOURS;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--apply" || arg === "--no-fetch") continue;
    if (arg === "--idle-hours") {
      idleHours = Number(args[++i]);
      if (Number.isFinite(idleHours) && idleHours >= 0) continue;
      console.error(`--idle-hours needs a number of hours, 0 or more. ${usage}`);
    } else {
      console.error(`Unknown argument: ${arg}. ${usage}`);
    }
    process.exit(2);
  }
  const cwd = process.cwd();
  const result = prune({
    cwd,
    apply: args.includes("--apply"),
    fetch: !args.includes("--no-fetch"),
    idleHours,
    now: Date.now(),
    listPullRequests: () => listPullRequestsWithGh(cwd),
    log: (line) => console.log(line),
  });
  if (result.failed.length > 0 || result.branchFailed.length > 0) process.exitCode = 1;
}
