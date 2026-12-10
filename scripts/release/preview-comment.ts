// The `preview` job's PR comment (ADR-0011 → Previews): one comment per PR, found by its marker
// and updated on each push, with the same text in the job summary.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR=<n> HEAD=<sha> OUTCOME=<job status> RUN_URL=…
//   [WEB_URL=… SERVER_URL=…] node scripts/release/preview-comment.ts
//
// Needs pull-requests: write (issue comments). Appends the body to $GITHUB_STEP_SUMMARY when set.
import { appendFileSync } from "node:fs";

export const MARKER = "<!-- preview -->";

export interface PreviewFacts {
  readonly head: string;
  readonly outcome: string;
  readonly runUrl: string;
  /** Empty when the run failed before the channel was deployed. */
  readonly webUrl: string;
  readonly serverUrl: string;
}

export function commentBody(facts: PreviewFacts): string {
  const head = facts.head.slice(0, 7);
  if (facts.webUrl === "") return `${MARKER}\n**Preview** of ${head} failed before it was deployed: ${facts.runUrl}`;
  return [
    `${MARKER}\n**Preview** of ${head} (${facts.outcome}): ${facts.runUrl}`,
    "",
    `- Web: ${facts.webUrl}`,
    `- Room server: ${facts.serverUrl === "" ? "not deployed" : facts.serverUrl}`,
    "",
    "Expires 7 days after the last push; removed when the PR closes.",
  ].join("\n");
}

export interface Comment {
  readonly id: number;
  readonly body: string;
}

/** The preview comment among all of a PR's comments, the oldest if there are several. */
export function findComment(comments: readonly Comment[]): Comment | undefined {
  return comments.find((c) => c.body.startsWith(MARKER));
}

/** The `next` URL of a GitHub `Link` header, if any. */
export function nextPage(link: string | null): string | undefined {
  if (link === null) return undefined;
  return /<([^>]+)>;\s*rel="next"/.exec(link)?.[1];
}

function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`${name} is not set`);
  return value;
}

async function request(url: string, method = "GET", body?: unknown): Promise<Response> {
  const response = await fetch(url, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${env("GITHUB_TOKEN")}`,
      "x-github-api-version": "2022-11-28",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`GitHub API ${method} ${url}: ${response.status} ${await response.text()}`);
  return response;
}

async function main(): Promise<void> {
  const api = `${env("GITHUB_API_URL", "https://api.github.com")}/repos/${env("GITHUB_REPOSITORY")}`;
  const pr = env("PR");
  const body = commentBody({
    head: env("HEAD"),
    outcome: env("OUTCOME"),
    runUrl: env("RUN_URL"),
    webUrl: env("WEB_URL", ""),
    serverUrl: env("SERVER_URL", ""),
  });
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined && summary !== "") appendFileSync(summary, `${body}\n`);

  let existing: Comment | undefined;
  for (let url: string | undefined = `${api}/issues/${pr}/comments?per_page=100`; url !== undefined && !existing;) {
    const response = await request(url);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the GitHub REST response shape (issue comments)
    existing = findComment((await response.json()) as Comment[]);
    url = nextPage(response.headers.get("link"));
  }
  if (existing) await request(`${api}/issues/comments/${existing.id}`, "PATCH", { body });
  else await request(`${api}/issues/${pr}/comments`, "POST", { body });
}

if (import.meta.main) await main();
