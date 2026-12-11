// Browser errors posted to the standard pool's `/api/client-errors` (ADR-0013 → Errors): validated
// here and turned into an Error Reporting event. Pure: the shell limits, samples and logs. The
// event never carries the client's IP address (security-privacy.md → Personal data 4).
import { z } from "zod";
import type { LogFields } from "./log.ts";

/** The largest accepted request body (ADR-0013: ≤ 4 KB). */
export const CLIENT_ERROR_MAX_BYTES = 4096;
/** The `component` of the logged events. */
export const CLIENT_ERROR_COMPONENT = "web-client";

export const clientErrorSchema = z
  .object({
    message: z.string().min(1).max(1_000),
    stack: z.string().max(3_000).optional(),
    /** The page's first path segment (`/room`), never a room code or a query. */
    page: z
      .string()
      .regex(/^\/[a-z-]{0,32}$/)
      .optional(),
  })
  .strict();

export type ClientError = z.infer<typeof clientErrorSchema>;

/** A posted body, or `null` when it is not a client error report. */
export function parseClientError(body: string): ClientError | null {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return null;
  }
  const parsed = clientErrorSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The key under which repeats of one error are sampled: its message and the stack's first frame. */
export function clientErrorKey(error: ClientError): string {
  const frame = error.stack?.split("\n").find((line) => /^\s*at\s|@/.test(line)) ?? "";
  return `${error.message.slice(0, 200)}|${frame.trim().slice(0, 200)}`;
}

/**
 * The log fields of an Error Reporting event (a `ReportedErrorEvent` log line). `message` holds the
 * stack when there is one, which Error Reporting groups by; `reportLocation` lets it take a report
 * whose stack it cannot parse (Firefox and Safari formats).
 */
export function clientErrorEvent(error: ClientError): LogFields {
  const stack = error.stack;
  const message =
    stack === undefined ? error.message : stack.includes(error.message) ? stack : `${error.message}\n${stack}`;
  return {
    "@type": "type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent",
    message,
    component: CLIENT_ERROR_COMPONENT,
    serviceContext: { service: "web" },
    context: { reportLocation: { filePath: error.page ?? "/", lineNumber: 1, functionName: "browser" } },
  };
}
