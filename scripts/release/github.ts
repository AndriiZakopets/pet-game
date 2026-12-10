// The GitHub REST calls the release scripts share (check-gate.ts, ci-scope.ts): the imperative
// shell around gate.ts. Needs GITHUB_TOKEN; GITHUB_API_URL defaults to github.com's.
import type { PullFacts } from "./gate.ts";

export function env(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is not set`);
  return value;
}

const API = process.env["GITHUB_API_URL"] ?? "https://api.github.com";

/** How long one call may take: a hung call becomes an error the caller handles (ci-scope.ts runs in full). */
export const API_TIMEOUT_MS = 30_000;

export async function api(
  path: string,
  init: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<unknown> {
  const response = await fetch(`${API}/${path}`, {
    method: init.method ?? "GET",
    signal: AbortSignal.timeout(init.timeoutMs ?? API_TIMEOUT_MS),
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

/** The pull requests GitHub associates with a commit: the one it merged, and open ones containing it. */
export async function pullsOf(repo: string, sha: string): Promise<PullFacts[]> {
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
