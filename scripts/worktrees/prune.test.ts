// The prune against real git: a throwaway origin, a clone and its worktrees, with the pull
// request states stubbed (no `gh`). Each worktree stands for one keep or remove rule.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PullRequest } from "./plan.ts";
import { prune } from "./prune.ts";

const savedEnv = { ...process.env };
let tmp = "";
let repo = "";
const wt = (name: string): string => join(tmp, "wt", name);
const prs: PullRequest[] = [];

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function commit(cwd: string, file: string): string {
  writeFileSync(join(cwd, file), `${file}\n`);
  git(cwd, "add", file);
  git(cwd, "commit", "-q", "-m", file);
  return git(cwd, "rev-parse", "HEAD");
}

/** A worktree on a new branch from main with one commit, pushed, with a stubbed PR. */
function branchWorktree(name: string, branch: string, pr: { number: number; state: PullRequest["state"] }): string {
  git(repo, "worktree", "add", "-q", "-b", branch, wt(name), "main");
  const head = commit(wt(name), `${name}.txt`);
  git(wt(name), "push", "-q", "origin", branch);
  prs.push({ number: pr.number, state: pr.state, headRefName: branch, headRefOid: head });
  return head;
}

/** Makes a worktree look unused for two days: its directory, HEAD, HEAD log and index. */
function age(name: string): void {
  const twoDaysAgo = new Date(Date.now() - 48 * 3_600_000);
  const gitDir = git(wt(name), "rev-parse", "--absolute-git-dir");
  for (const path of [wt(name), join(gitDir, "HEAD"), join(gitDir, "logs", "HEAD"), join(gitDir, "index")]) {
    if (existsSync(path)) utimesSync(path, twoDaysAgo, twoDaysAgo);
  }
}

function worktreePaths(): string[] {
  return git(repo, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice("worktree ".length));
}

beforeAll(() => {
  tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "worktree-prune-")));
  // Isolate from the user's git config (signing, hooks, default branch).
  const config = join(tmp, "gitconfig");
  writeFileSync(
    config,
    "[user]\n\tname = Test\n\temail = test@example.invalid\n[commit]\n\tgpgsign = false\n[core]\n\tautocrlf = false\n",
  );
  process.env["GIT_CONFIG_GLOBAL"] = config;
  process.env["GIT_CONFIG_NOSYSTEM"] = "1";

  const origin = join(tmp, "origin.git");
  repo = join(tmp, "repo");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git(repo, "remote", "add", "origin", origin);
  commit(repo, "README.md");
  writeFileSync(join(repo, ".gitignore"), ".env\nnode_modules/\n");
  git(repo, "add", ".gitignore");
  git(repo, "commit", "-q", "-m", "ignore");
  git(repo, "push", "-q", "-u", "origin", "main");

  // PR 1 squash-merged and its branch deleted on GitHub: its commits are only in the PR head.
  branchWorktree("merged", "feat/1-merged", { number: 1, state: "MERGED" });
  git(repo, "push", "-q", "origin", "--delete", "feat/1-merged");
  git(repo, "fetch", "-q", "--prune", "origin");
  // A review worktree of PR 1, on the PR's head.
  git(repo, "worktree", "add", "-q", "-b", "t3/review-pr-1-round-1", wt("review-merged"), "feat/1-merged");

  branchWorktree("closed", "feat/2-closed", { number: 2, state: "CLOSED" });
  const openHead = branchWorktree("open", "feat/3-open", { number: 3, state: "OPEN" });
  git(repo, "worktree", "add", "-q", "-b", "t3/review-pr-3", wt("review-open"), "feat/3-open");

  branchWorktree("dirty", "feat/4-dirty", { number: 4, state: "MERGED" });
  writeFileSync(join(wt("dirty"), "dirty.txt"), "changed\n");
  branchWorktree("untracked", "feat/5-untracked", { number: 5, state: "MERGED" });
  writeFileSync(join(wt("untracked"), "new.txt"), "new\n");
  branchWorktree("unpushed", "feat/6-unpushed", { number: 6, state: "MERGED" });
  commit(wt("unpushed"), "local-only.txt");
  branchWorktree("locked", "feat/7-locked", { number: 7, state: "MERGED" });
  git(repo, "worktree", "lock", wt("locked"));
  branchWorktree("current", "feat/8-current", { number: 8, state: "MERGED" });
  branchWorktree("gone", "feat/9-gone", { number: 9, state: "MERGED" });
  rmSync(wt("gone"), { recursive: true, force: true });
  git(repo, "worktree", "add", "-q", "-b", "feat/10-no-pr", wt("no-pr"), "main");

  git(repo, "worktree", "add", "-q", "--detach", wt("detached-main"), "main");
  git(repo, "worktree", "add", "-q", "--detach", wt("detached-other"), openHead);

  // Ignored files: a secret keeps the worktree, rebuildable output does not.
  branchWorktree("ignored-secret", "feat/11-ignored-secret", { number: 11, state: "MERGED" });
  writeFileSync(join(wt("ignored-secret"), ".env"), "TOKEN=x\n");
  branchWorktree("ignored-build", "feat/12-ignored-build", { number: 12, state: "MERGED" });
  mkdirSync(join(wt("ignored-build"), "node_modules", "pkg"), { recursive: true });
  writeFileSync(join(wt("ignored-build"), "node_modules", "pkg", "index.js"), "\n");

  // Every worktree was last used two days ago, except two used just now (a live session).
  for (const name of Object.keys(expected)) if (name !== "gone") age(name);
  git(repo, "worktree", "add", "-q", "--detach", wt("fresh-detached-main"), "main");
  branchWorktree("fresh-merged", "feat/13-fresh-merged", { number: 13, state: "MERGED" });
}, 120_000);

afterAll(() => {
  process.env = savedEnv;
  if (tmp !== "") rmSync(tmp, { recursive: true, force: true });
});

const expected: Record<string, [action: "remove" | "keep" | "prune", reason: RegExp]> = {
  merged: ["remove", /PR #1 is merged/],
  "review-merged": ["remove", /reviewed PR #1 is merged/],
  closed: ["remove", /PR #2 is closed/],
  "detached-main": ["remove", /detached HEAD on origin\/main/],
  open: ["keep", /PR #3 is open/],
  "review-open": ["keep", /PR #3 is open/],
  dirty: ["keep", /uncommitted or untracked/],
  untracked: ["keep", /uncommitted or untracked/],
  unpushed: ["keep", /no remote branch/],
  locked: ["keep", /locked/],
  current: ["keep", /runs from/],
  "no-pr": ["keep", /no pull request/],
  "detached-other": ["keep", /not on origin\/main/],
  "ignored-secret": ["keep", /ignored files that are not build output: \.env/],
  "ignored-build": ["remove", /PR #12 is merged/],
  gone: ["prune", /directory is gone/],
};

// Worktrees used just now: kept whatever their PR, and never aged.
const fresh: Record<string, [action: "keep", reason: RegExp]> = {
  "fresh-detached-main": ["keep", /within the 24\.0 h idle window/],
  "fresh-merged": ["keep", /within the 24\.0 h idle window/],
};
const all = { ...expected, ...fresh };

describe("prune", () => {
  it("dry run prints every worktree with its reason and removes nothing", () => {
    const before = worktreePaths();
    const lines: string[] = [];
    const result = prune({
      cwd: wt("current"),
      apply: false,
      fetch: true,
      idleHours: 24,
      now: Date.now(),
      listPullRequests: () => prs,
      log: (l) => lines.push(l),
    });

    expect(result.decisions.find((d) => d.path.endsWith("/repo") || d.path.endsWith("\\repo"))).toMatchObject({
      action: "keep",
      reason: "the main checkout",
    });
    const byName = (name: string) => result.decisions.find((d) => d.path.replace(/\\/g, "/").endsWith(`/wt/${name}`));
    const actual = Object.fromEntries(
      Object.entries(all).map(([name, [action]]) => [
        name,
        {
          action: byName(name)?.action,
          reason: byName(name)?.reason ?? "",
          printed: lines.some(
            (l) => l.startsWith(action) && l.includes(`/wt/${name}`) && l.endsWith(byName(name)?.reason ?? "?"),
          ),
        },
      ]),
    );
    expect(actual).toEqual(
      Object.fromEntries(
        Object.entries(all).map(([name, [action, reason]]) => [
          name,
          { action, reason: expect.stringMatching(reason), printed: true },
        ]),
      ),
    );
    expect(lines.at(-1)).toMatch(/Dry run: nothing removed/);
    expect(worktreePaths()).toEqual(before);
  }, 60_000);

  it("--apply removes the candidates, deletes their branches and prunes the missing ones", () => {
    const result = prune({
      cwd: wt("current"),
      apply: true,
      fetch: false,
      idleHours: 24,
      now: Date.now(),
      listPullRequests: () => prs,
      log: () => {},
    });
    expect(result.failed).toEqual([]);
    expect(result.branchFailed).toEqual([]);

    const present = Object.entries(all).filter(([name]) => name !== "gone");
    expect(Object.fromEntries(present.map(([name]) => [name, existsSync(wt(name))]))).toEqual(
      Object.fromEntries(present.map(([name, [action]]) => [name, action !== "remove"])),
    );
    const left = worktreePaths().map((p) => p.replace(/\\/g, "/"));
    expect(left.some((p) => p.endsWith("/wt/gone"))).toBe(false);
    expect(left).toHaveLength(1 + Object.values(all).filter(([a]) => a === "keep").length);

    const branches = git(repo, "branch", "--format=%(refname:short)").split("\n");
    expect(
      branches.filter((b) =>
        ["feat/1-merged", "t3/review-pr-1-round-1", "feat/2-closed", "feat/12-ignored-build"].includes(b),
      ),
    ).toEqual([]);
    expect(branches).toEqual(
      expect.arrayContaining([
        "main",
        "feat/3-open",
        "t3/review-pr-3",
        "feat/4-dirty",
        "feat/6-unpushed",
        "feat/8-current",
        "feat/11-ignored-secret",
        "feat/13-fresh-merged",
      ]),
    );
  }, 60_000);
});
