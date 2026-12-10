// release.yml's first job: applies the release gate (gate.ts) to the commit the run deploys.
// Exit 0 deploys; a refused commit exits 1; a commit no PR merge produced exits 1 and opens an
// issue (ADR-0008 → Alarm), once per commit. While the deciding CI run is missing or running it
// asks again every 30 s, for at most 40 minutes (ci.yml's longest path is about 30).
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo GITHUB_SHA=<sha> node scripts/release/check-gate.ts
//
// Talks to the GitHub REST API with the token (needs pull-requests: read, actions: read,
// issues: write); writes `pr` and `release_pr` to $GITHUB_OUTPUT when set.
import { appendFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { type CiRun, type PullFacts, decideGate } from "./gate.ts";

const WAIT_MS = 30_000;
const DEADLINE_MS = 40 * 60_000;

function env(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is not set`);
  return value;
}

const API = process.env["GITHUB_API_URL"] ?? "https://api.github.com";

async function api(path: string, init: { method?: string; body?: unknown } = {}): Promise<unknown> {
  const response = await fetch(`${API}/${path}`, {
    method: init.method ?? "GET",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${env("GITHUB_TOKEN")}`,
      "x-github-api-version": "2022-11-28",
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  if (!response.ok)
    throw new Error(`GitHub API ${init.method ?? "GET"} ${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

interface RawPull {
  number: number;
  merged_at: string | null;
  merge_commit_sha: string | null;
  base: { ref: string };
  head: { ref: string; sha: string };
}

interface RawRun {
  event: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
  created_at: string;
}

async function pullsOf(repo: string, sha: string): Promise<PullFacts[]> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the GitHub REST response shape (commits/{sha}/pulls)
  const raw = (await api(`repos/${repo}/commits/${sha}/pulls`)) as RawPull[];
  return raw.map((p) => ({
    number: p.number,
    mergedAt: p.merged_at,
    mergeCommitSha: p.merge_commit_sha,
    baseRef: p.base.ref,
    headRef: p.head.ref,
    headSha: p.head.sha,
  }));
}

async function ciRuns(repo: string, headSha: string): Promise<CiRun[]> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the GitHub REST response shape (workflow runs)
  const raw = (await api(`repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${headSha}&per_page=50`)) as {
    workflow_runs: RawRun[];
  };
  return raw.workflow_runs.map((r) => ({
    event: r.event,
    headSha: r.head_sha,
    status: r.status,
    conclusion: r.conclusion,
    createdAt: r.created_at,
  }));
}

async function raiseAlarm(repo: string, sha: string, reason: string): Promise<void> {
  const title = `Release gate alarm: ${sha.slice(0, 7)} on main is not a PR merge`;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the GitHub REST response shape (issues)
  const open = (await api(`repos/${repo}/issues?state=open&per_page=100`)) as { title: string }[];
  if (open.some((issue) => issue.title === title)) return;
  const run = `${process.env["GITHUB_SERVER_URL"] ?? "https://github.com"}/${repo}/actions/runs/${process.env["GITHUB_RUN_ID"] ?? ""}`;
  const body = [
    `release.yml refused \`${sha}\`: ${reason}.`,
    "",
    `Run: ${run}`,
    "",
    "Only commits that a pull request merge produced deploy (ADR-0008 → Release gate). Find out how the commit reached `main`, then revert it through a PR or merge its PR properly; the next green PR merge deploys.",
  ].join("\n");
  await api(`repos/${repo}/issues`, { method: "POST", body: { title, body } });
}

async function main(): Promise<number> {
  const repo = env("GITHUB_REPOSITORY");
  const sha = env("GITHUB_SHA");
  const deadline = Date.now() + DEADLINE_MS;
  for (;;) {
    const pulls = await pullsOf(repo, sha);
    const merged = pulls.find((p) => p.mergeCommitSha === sha);
    const runs = merged === undefined ? [] : [...(await ciRuns(repo, merged.headSha)), ...(await ciRuns(repo, sha))];
    const decision = decideGate(sha, pulls, runs);
    console.log(`release gate: ${decision.kind}: ${decision.reason}`);
    if (decision.kind === "deploy") {
      const output = process.env["GITHUB_OUTPUT"];
      if (output !== undefined) appendFileSync(output, `pr=${decision.pr}\nrelease_pr=${decision.releasePr}\n`);
      return 0;
    }
    if (decision.kind === "alarm") await raiseAlarm(repo, sha, decision.reason);
    if (decision.kind !== "wait") return 1;
    if (Date.now() > deadline) {
      console.log("release gate: gave up waiting");
      return 1;
    }
    await sleep(WAIT_MS);
  }
}

process.exitCode = await main();
