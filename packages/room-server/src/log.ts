// Structured JSON logs (engineering.md → Observability): one line per event, `severity` and
// `message` as Cloud Logging reads them, times in UTC ISO 8601. Fields are chosen by the
// caller; never pass a token, a raw message or an IP address (security-privacy.md → Personal data 4).

/** A scalar, or an object of them: Error Reporting reads nested `serviceContext` and `context`. */
export type LogValue = string | number | boolean | null | { readonly [key: string]: LogValue };
export type LogFields = Readonly<Record<string, LogValue>>;
export type Severity = "INFO" | "WARNING" | "ERROR";

export interface Logger {
  log(severity: Severity, message: string, fields?: LogFields): void;
}

/** A logger writing JSON lines through `write` (stdout by default), with `base` fields on every line. */
export function jsonLogger(
  base: LogFields,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
  now: () => number = Date.now,
): Logger {
  return {
    log(severity, message, fields = {}) {
      write(JSON.stringify({ severity, time: new Date(now()).toISOString(), message, ...base, ...fields }));
    },
  };
}

/** Lets one line per key through every `intervalMs`: summaries instead of a line per message. */
export function throttle(intervalMs: number, now: () => number): (key: string) => boolean {
  const last = new Map<string, number>();
  return (key) => {
    const t = now();
    const previous = last.get(key);
    if (previous !== undefined && t - previous < intervalMs) return false;
    last.set(key, t);
    if (last.size > 10_000) last.clear(); // bounded memory under a flood of keys
    return true;
  };
}
