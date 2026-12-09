import { describe, expect, it } from "vitest";
import {
  type PullRequest,
  type Worktree,
  type WorktreeFacts,
  decide,
  formatDecisions,
  keptIgnoredPaths,
  parsePullRequests,
  parseWorktreeList,
  pullRequestFor,
  reviewPullRequestNumber,
} from "./plan.ts";

const worktree = (over: Partial<Worktree> = {}): Worktree => ({
  path: "/wt/a",
  head: "a".repeat(40),
  branch: "feat/1-a",
  bare: false,
  locked: false,
  prunable: false,
  ...over,
});

const pr = (number: number, state: PullRequest["state"], headRefName = "feat/1-a"): PullRequest => ({
  number,
  state,
  headRefName,
  headRefOid: "b".repeat(40),
});

const HOUR = 3_600_000;

const facts = (over: Partial<WorktreeFacts> = {}): WorktreeFacts => ({
  worktree: worktree(),
  isMain: false,
  isCurrent: false,
  idleMs: 48 * HOUR,
  dirty: false,
  keptIgnored: [],
  unpushed: false,
  onOriginMain: false,
  pullRequest: pr(1, "MERGED"),
  ...over,
});

describe("parseWorktreeList", () => {
  it("reads branches, detached and bare entries, locks and missing directories", () => {
    const porcelain = [
      "worktree D:/repos/pet-game",
      "HEAD 1111111111111111111111111111111111111111",
      "branch refs/heads/main",
      "",
      "worktree C:/wt/one two",
      "HEAD 2222222222222222222222222222222222222222",
      "detached",
      "locked in use by an agent",
      "",
      "worktree C:/wt/gone",
      "HEAD 3333333333333333333333333333333333333333",
      "branch refs/heads/t3/review-pr-7-x",
      "prunable gitdir file points to non-existent location",
      "",
      "worktree /srv/bare.git",
      "bare",
      "",
    ].join("\r\n");
    expect(parseWorktreeList(porcelain)).toEqual([
      { path: "D:/repos/pet-game", head: "1".repeat(40), branch: "main", bare: false, locked: false, prunable: false },
      { path: "C:/wt/one two", head: "2".repeat(40), branch: null, bare: false, locked: true, prunable: false },
      {
        path: "C:/wt/gone",
        head: "3".repeat(40),
        branch: "t3/review-pr-7-x",
        bare: false,
        locked: false,
        prunable: true,
      },
      { path: "/srv/bare.git", head: null, branch: null, bare: true, locked: false, prunable: false },
    ]);
  });

  it("returns nothing for empty output", () => {
    expect(parseWorktreeList("")).toEqual([]);
  });
});

describe("reviewPullRequestNumber", () => {
  it.each([
    ["t3/review-pr-133", 133],
    ["t3/review-pr-154-infra-as-code", 154],
    ["t3/review-pr-12-round-2", 12],
  ])("reads %s as PR %d", (branch, number) => {
    expect(reviewPullRequestNumber(branch)).toBe(number);
  });

  it.each(["feat/140-x", "t3/review-pr-", "t3/review-pr-x", "t3/review-pr-12x", "other/t3/review-pr-1"])(
    "is not a review branch: %s",
    (branch) => {
      expect(reviewPullRequestNumber(branch)).toBeNull();
    },
  );
});

describe("pullRequestFor", () => {
  const prs = [
    pr(10, "CLOSED", "feat/1-a"),
    pr(12, "MERGED", "feat/1-a"),
    pr(20, "OPEN", "feat/2-b"),
    pr(5, "MERGED", "x"),
  ];

  it("finds the reviewed PR by number for a review branch", () => {
    expect(pullRequestFor("t3/review-pr-20-b", prs)?.number).toBe(20);
    expect(pullRequestFor("t3/review-pr-99", prs)).toBeNull();
  });

  it("takes the newest PR of a branch", () => {
    expect(pullRequestFor("feat/1-a", prs)?.number).toBe(12);
  });

  it("prefers an open PR over newer closed ones", () => {
    expect(pullRequestFor("feat/2-b", [...prs, pr(30, "CLOSED", "feat/2-b")])?.number).toBe(20);
  });

  it("has no PR for a detached HEAD or an unknown branch", () => {
    expect(pullRequestFor(null, prs)).toBeNull();
    expect(pullRequestFor("feat/3-c", prs)).toBeNull();
  });
});

describe("decide: keep rules win over every remove rule", () => {
  it.each<[string, Partial<WorktreeFacts>, RegExp]>([
    ["the main checkout", { isMain: true }, /main checkout/],
    ["the current worktree", { isCurrent: true }, /runs from/],
    ["a bare entry", { worktree: worktree({ bare: true }) }, /bare/],
    ["a locked worktree", { worktree: worktree({ locked: true }) }, /locked/],
    ["uncommitted or untracked changes", { dirty: true }, /uncommitted or untracked/],
    [
      "a worktree used within the idle window",
      { idleMs: 23 * HOUR },
      /used 23\.0 h ago, within the 24\.0 h idle window/,
    ],
    [
      "ignored files that are not build output",
      { keptIgnored: [".env", ".local/"] },
      /not build output: \.env, \.local\//,
    ],
    ["unpushed commits", { unpushed: true }, /no remote branch/],
    [
      "unpushed commits on a detached HEAD",
      { unpushed: true, worktree: worktree({ branch: null }), onOriginMain: true },
      /no remote branch/,
    ],
  ])("keeps %s even when its PR is merged", (_name, over, reason) => {
    const d = decide(facts(over));
    expect(d.action).toBe("keep");
    expect(d.reason).toMatch(reason);
    expect(d.deleteBranch).toBe(false);
  });
});

describe("decide: branches", () => {
  it.each<[PullRequest["state"], string]>([
    ["MERGED", "PR #1 is merged"],
    ["CLOSED", "PR #1 is closed"],
  ])("removes a worktree whose PR is %s and deletes its branch", (state, reason) => {
    expect(decide(facts({ pullRequest: pr(1, state) }))).toEqual({
      path: "/wt/a",
      branch: "feat/1-a",
      action: "remove",
      reason,
      deleteBranch: true,
    });
  });

  it("removes a review worktree whose PR is merged and deletes its branch", () => {
    const d = decide(
      facts({ worktree: worktree({ branch: "t3/review-pr-7-x" }), pullRequest: pr(7, "MERGED", "feat/7-x") }),
    );
    expect(d).toMatchObject({ action: "remove", reason: "reviewed PR #7 is merged", deleteBranch: true });
  });

  it("keeps a worktree whose PR is open", () => {
    expect(decide(facts({ pullRequest: pr(1, "OPEN") }))).toMatchObject({ action: "keep", reason: "PR #1 is open" });
  });

  it("keeps a branch without a PR, and a review branch of an unknown PR", () => {
    expect(decide(facts({ pullRequest: null })).action).toBe("keep");
    expect(decide(facts({ pullRequest: null, worktree: worktree({ branch: "t3/review-pr-7" }) })).reason).toMatch(
      /unknown PR/,
    );
  });
});

describe("decide: detached HEAD", () => {
  it("removes a clean detached HEAD on origin/main without deleting a branch", () => {
    const d = decide(facts({ worktree: worktree({ branch: null }), onOriginMain: true, pullRequest: null }));
    expect(d).toMatchObject({ action: "remove", reason: "detached HEAD on origin/main", deleteBranch: false });
  });

  it("keeps a detached HEAD that is not on origin/main", () => {
    const d = decide(facts({ worktree: worktree({ branch: null }), onOriginMain: false, pullRequest: null }));
    expect(d).toMatchObject({ action: "keep", reason: "detached HEAD not on origin/main" });
  });
});

describe("decide: missing directory", () => {
  it("leaves it to git worktree prune", () => {
    expect(decide(facts({ worktree: worktree({ prunable: true }) }))).toMatchObject({
      action: "prune",
      deleteBranch: false,
    });
  });
});

describe("formatDecisions", () => {
  it("lists removals first, each with its branch and reason", () => {
    const lines = formatDecisions([
      decide(facts({ worktree: worktree({ path: "/wt/k" }), pullRequest: pr(2, "OPEN") })),
      decide(facts({ worktree: worktree({ path: "/wt/r", branch: null }), onOriginMain: true })),
    ]);
    expect(lines).toEqual(["remove /wt/r: detached HEAD on origin/main", "keep   /wt/k [feat/1-a]: PR #2 is open"]);
  });
});

describe("parsePullRequests", () => {
  it("reads gh pr list output", () => {
    const json = JSON.stringify([{ number: 3, state: "MERGED", headRefName: "feat/3-x", headRefOid: "c".repeat(40) }]);
    expect(parsePullRequests(json)).toEqual([
      { number: 3, state: "MERGED", headRefName: "feat/3-x", headRefOid: "c".repeat(40) },
    ]);
  });

  it.each(['{"number": 1}', '[{"number": 1, "state": "DRAFT", "headRefName": "a", "headRefOid": "b"}]', "[null]"])(
    "rejects %s",
    (json) => {
      expect(() => parsePullRequests(json)).toThrow(/list of pull requests/);
    },
  );
});

describe("decide: idle window", () => {
  const detachedOnMain = { worktree: worktree({ branch: null }), onOriginMain: true, pullRequest: null };

  it("keeps a fresh detached HEAD on origin/main: a live orchestrator or reviewer looks like that", () => {
    expect(decide(facts({ ...detachedOnMain, idleMs: 5 * 60_000 }))).toMatchObject({
      action: "keep",
      reason: "used 5 min ago, within the 24.0 h idle window",
    });
  });

  it("removes it once idle past the window", () => {
    expect(decide(facts({ ...detachedOnMain, idleMs: 25 * HOUR })).action).toBe("remove");
  });

  it("takes the window as a parameter; 0 turns it off", () => {
    expect(decide(facts({ idleMs: 2 * HOUR }), 1 * HOUR).action).toBe("remove");
    expect(decide(facts({ idleMs: 0 }), 0).action).toBe("remove");
    expect(decide(facts({ idleMs: 2 * HOUR }), 3 * HOUR).action).toBe("keep");
  });

  it("does not apply when the idle time was not measured", () => {
    expect(decide(facts({ idleMs: null })).action).toBe("remove");
  });
});

describe("keptIgnoredPaths", () => {
  it("drops rebuildable output", () => {
    expect(
      keptIgnoredPaths([
        "node_modules/",
        "apps/web/node_modules/",
        "apps/web/dist/",
        "packages/x/.turbo/",
        "coverage/",
        "build/",
        "infra/envs/nonprod/.terraform/",
        "apps/web/playwright-report/",
        "apps/web/test-results/",
        "packages/x/tsconfig.tsbuildinfo",
        ".DS_Store",
        "docs/Thumbs.db",
      ]),
    ).toEqual([]);
  });

  it("keeps secrets, state, plans, local data and editor settings", () => {
    const precious = [
      ".env",
      ".env.local",
      "infra/key.pem",
      "sa-key.json",
      "infra/envs/nonprod/terraform.tfstate",
      "infra/envs/nonprod/terraform.tfstate.backup",
      "infra/plan.tfplan",
      ".local/",
      ".claude/settings.local.json",
      ".idea/",
    ];
    expect(keptIgnoredPaths(["node_modules/", ...precious])).toEqual(precious);
  });

  it("does not mistake a name that only contains a build folder name", () => {
    expect(keptIgnoredPaths(["distribution.env", "my-build-notes.txt"])).toEqual([
      "distribution.env",
      "my-build-notes.txt",
    ]);
  });
});

describe("decide: rule order", () => {
  it("lists more than three kept ignored paths with a count", () => {
    expect(decide(facts({ keptIgnored: ["a", "b", "c", "d", "e"] })).reason).toBe(
      "ignored files that are not build output: a, b, c and 2 more",
    );
  });
});
