// Fork guard (#216): the repository is public, so anyone can open a pull request from a fork.
// Pure check over the workflow files (fork-guard-cli.ts reads them; tests: fork-guard.test.ts):
//   1. triggers come from an allow list: pull_request, push, schedule, workflow_dispatch,
//      workflow_call. pull_request_target, workflow_run, issue_comment and the like run with this
//      repository's secrets and write token while handling outside input, so they fail;
//   2. in a workflow triggered by pull_request (in any form of `on:`), every credentialed job has
//      GUARD as a top-level `&&` term of its job-level `if:`. Credentialed: `id-token: write` or
//      `write-all` in the job's or the workflow's `permissions`, a `secrets` expression in the job or
//      the workflow-level `env`, or `secrets:` (`inherit` or a map) on a reusable workflow call.
// GitHub already gives fork PRs no OIDC token and no secrets, and the workload identity provider
// accepts only this repository's id (infra/bootstrap/wif.tf); this keeps the jobs from trying.
// GUARD is false on push and schedule events, so a credentialed job that must run on those belongs
// in a workflow without pull_request (release.yml).
import { parse } from "yaml";

export const GUARD = "github.event.pull_request.head.repo.full_name == github.repository";
export const ALLOWED_TRIGGERS = ["pull_request", "push", "schedule", "workflow_dispatch", "workflow_call"];

export type WorkflowFile = { name: string; text: string };

type Map = Record<string, unknown>;
const isMap = (v: unknown): v is Map => typeof v === "object" && v !== null && !Array.isArray(v);
const SECRETS_EXPRESSION = /\$\{\{[^}]*\bsecrets\b/;

/** The trigger names of an `on:` value: a string, a list or a map. */
function triggersOf(on: unknown): string[] {
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.filter((t): t is string => typeof t === "string");
  if (isMap(on)) return Object.keys(on);
  return [];
}

/** Why these permissions credential a job, or null. */
function permissionsReason(permissions: unknown): string | null {
  if (permissions === "write-all") return "has permissions: write-all";
  if (isMap(permissions) && permissions["id-token"] === "write") return "asks for id-token: write";
  return null;
}

/** Splits `text` at `separator` where it is outside quotes and parentheses. */
function splitTopLevel(text: string, separator: "&&" | "||"): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'") quoted = !quoted; // '' inside a string toggles twice
    else if (quoted) continue;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (depth === 0 && text.startsWith(separator, i)) {
      parts.push(text.slice(start, i));
      start = i + separator.length;
      i++;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim());
}

/** Drops parentheses that wrap the whole term. */
function unwrap(term: string): string {
  let t = term.trim();
  while (t.startsWith("(") && t.endsWith(")") && balanced(t.slice(1, -1))) {
    t = t.slice(1, -1).trim();
  }
  return t;
}

/** Whether the parentheses of `text` (outside quotes) never close more than they opened. */
function balanced(text: string): boolean {
  let depth = 0;
  let quoted = false;
  for (const c of text) {
    if (c === "'") quoted = !quoted;
    else if (quoted) continue;
    else if (c === "(") depth++;
    else if (c === ")" && --depth < 0) return false;
  }
  return depth === 0;
}

/** Whether a job-level `if:` holds GUARD as a top-level `&&` term. */
export function hasGuard(condition: unknown): boolean {
  if (typeof condition !== "string") return false;
  let expr = condition.replace(/\s+/g, " ").trim();
  if (expr.startsWith("${{") && expr.endsWith("}}")) expr = expr.slice(3, -2).trim();
  // A `${{ }}` that does not wrap the whole value makes the `if:` a string template, always true.
  if (expr.includes("${{") || expr.includes("}}")) return false;
  if (splitTopLevel(expr, "||").length > 1) return false; // `a || b && c` is `a || (b && c)`
  return splitTopLevel(expr, "&&").some((term) => unwrap(term) === GUARD);
}

export function forkGuardProblems(files: WorkflowFile[]): string[] {
  const problems: string[] = [];
  for (const { name, text } of files) {
    if (!/\.ya?ml$/.test(name)) continue;
    let doc: unknown;
    try {
      doc = parse(text);
    } catch (error) {
      problems.push(
        `${name}: does not parse: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
      );
      continue;
    }
    if (!isMap(doc) || doc.on === undefined) {
      problems.push(`${name}: no on: triggers`);
      continue;
    }
    const triggers = triggersOf(doc.on);
    for (const t of triggers) {
      if (!ALLOWED_TRIGGERS.includes(t))
        problems.push(`${name}: trigger ${t} is not allowed (only ${ALLOWED_TRIGGERS.join(", ")})`);
    }
    if (!triggers.includes("pull_request")) continue;

    const workflowReasons = [
      permissionsReason(doc.permissions),
      SECRETS_EXPRESSION.test(JSON.stringify(doc.env ?? null)) ? "reads secrets (workflow env)" : null,
    ];
    const jobs = isMap(doc.jobs) ? doc.jobs : {};
    for (const [jobName, job] of Object.entries(jobs)) {
      if (!isMap(job)) continue;
      const reasons = [
        permissionsReason(job.permissions),
        ...workflowReasons,
        SECRETS_EXPRESSION.test(JSON.stringify(job)) ? "reads secrets" : null,
        job.secrets !== undefined ? "passes secrets to a reusable workflow" : null,
      ].filter((r): r is string => r !== null);
      if (reasons.length > 0 && !hasGuard(job.if)) {
        problems.push(
          `${name} → ${jobName}: ${[...new Set(reasons)].join(", ")} without ${GUARD} as an && term of its if:`,
        );
      }
    }
  }
  return problems;
}
