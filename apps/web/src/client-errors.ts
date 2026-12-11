// Browser errors to the standard pool's `/api/client-errors` (ADR-0013 → Errors), which logs them
// for Error Reporting. The page sends at most `MAX_REPORTS_PER_PAGE` reports and each message once,
// so a loop of one error costs one request; the server samples and rate-limits again. Reports carry
// the page's first path segment only, never a room code, a nickname or the identity token.
import { loadConfig } from "./config.ts";

export const MAX_REPORTS_PER_PAGE = 5;
const MAX_MESSAGE = 1_000;
const MAX_STACK = 3_000;

export interface ClientErrorReport {
  readonly message: string;
  readonly stack?: string;
  readonly page: string;
}

/** `/room/ABCDEF` → `/room`: the page without its code or query. */
export function pageOf(pathname: string): string {
  const first = pathname.split("/")[1] ?? "";
  return /^[a-z-]{0,32}$/.test(first) ? `/${first}` : "/";
}

/** A value that is not an Error as text; never throws (circular objects, bigints). */
function describe(reason: unknown): string {
  if (typeof reason === "string") return reason;
  if (reason === undefined || reason === null) return "";
  if (typeof reason === "number" || typeof reason === "boolean" || typeof reason === "bigint") return String(reason);
  try {
    return JSON.stringify(reason) ?? "";
  } catch {
    return Object.prototype.toString.call(reason);
  }
}

/** `text` with the page's full path (which may hold a room code) replaced by its first segment. */
function withoutPath(text: string, pathname: string, page: string): string {
  return pathname.length > page.length ? text.replaceAll(pathname, page) : text;
}

/** The report of a thrown value or rejection reason, or `null` for one with nothing to say. */
export function errorReport(reason: unknown, pathname: string): ClientErrorReport | null {
  const page = pageOf(pathname);
  if (reason instanceof Error) {
    const message = withoutPath(`${reason.name}: ${reason.message}`, pathname, page).slice(0, MAX_MESSAGE);
    const stack =
      typeof reason.stack === "string" && reason.stack !== ""
        ? withoutPath(reason.stack, pathname, page).slice(0, MAX_STACK)
        : undefined;
    return stack === undefined ? { message, page } : { message, stack, page };
  }
  const message = withoutPath(describe(reason), pathname, page);
  return message === "" ? null : { message: message.slice(0, MAX_MESSAGE), page };
}

/** Reports each message once and at most `MAX_REPORTS_PER_PAGE` in all through `post`. */
export function createErrorReporter(post: (body: string) => void): (reason: unknown, pathname: string) => void {
  const seen = new Set<string>();
  return (reason, pathname) => {
    if (seen.size >= MAX_REPORTS_PER_PAGE) return;
    const report = errorReport(reason, pathname);
    if (report === null || seen.has(report.message)) return;
    seen.add(report.message);
    post(JSON.stringify(report));
  };
}

/** What `installErrorReporter` listens on: `window`, or a stand-in in tests. */
export interface ErrorSource {
  addEventListener(type: "error" | "unhandledrejection", listener: (event: ErrorLike) => void): void;
}

/** The parts of an `ErrorEvent` (`error`, `message`) and a `PromiseRejectionEvent` (`reason`) read here. */
export interface ErrorLike {
  readonly error?: unknown;
  readonly message?: string;
  readonly reason?: unknown;
}

/** Sends uncaught errors and unhandled rejections of the page to the standard pool. */
export function installErrorReporter(
  source: ErrorSource,
  pathname: () => string,
  post: (body: string) => void = postToRoomServer,
): void {
  const report = createErrorReporter(post);
  source.addEventListener("error", (event) => report(event.error ?? event.message, pathname()));
  source.addEventListener("unhandledrejection", (event) => report(event.reason, pathname()));
}

/** `text/plain`, so the cross-origin POST needs no preflight; failures are dropped. */
function postToRoomServer(body: string): void {
  void loadConfig()
    .then(({ roomServerUrl }) =>
      fetch(`${roomServerUrl}/api/client-errors`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body,
        keepalive: true,
      }),
    )
    .catch(() => undefined);
}
