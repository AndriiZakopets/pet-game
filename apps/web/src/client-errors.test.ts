import { describe, expect, it } from "vitest";
import {
  type ErrorLike,
  type ErrorSource,
  MAX_REPORTS_PER_PAGE,
  createErrorReporter,
  errorReport,
  installErrorReporter,
  pageOf,
} from "./client-errors.ts";

describe("pageOf", () => {
  it.each([
    ["/", "/"],
    ["/room/ABCDEF", "/room"],
    ["/join", "/join"],
    ["/ROOM/x", "/"],
    ["/%2e%2e", "/"],
  ])("%s → %s", (pathname, page) => {
    expect(pageOf(pathname)).toBe(page);
  });
});

describe("errorReport", () => {
  it("takes an Error's name, message and stack, and the page without its code", () => {
    const error = new TypeError("x is undefined");
    expect(errorReport(error, "/room/ABCDEF")).toEqual({
      message: "TypeError: x is undefined",
      stack: error.stack,
      page: "/room",
    });
  });

  it("takes a string or another value as the message, and skips an empty one", () => {
    expect(errorReport("boom", "/")).toEqual({ message: "boom", page: "/" });
    expect(errorReport(42, "/")).toEqual({ message: "42", page: "/" });
    expect(errorReport(undefined, "/")).toBeNull();
    expect(errorReport("", "/")).toBeNull();
  });

  it("never throws on a circular object or a bigint", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(errorReport(circular, "/")).toEqual({ message: "[object Object]", page: "/" });
    expect(errorReport(10n, "/")).toEqual({ message: "10", page: "/" });
  });

  it("removes the room path from the message and the stack", () => {
    const error = new Error("cannot join /room/ABCDEF");
    error.stack = "Error: cannot join /room/ABCDEF\n    at join (https://game.snailz3.com/room/ABCDEF:1:2)";
    const report = errorReport(error, "/room/ABCDEF");
    expect(report?.message).toBe("Error: cannot join /room");
    expect(report?.stack).not.toContain("ABCDEF");
    expect(errorReport("lost /room/ABCDEF", "/room/ABCDEF")?.message).toBe("lost /room");
  });

  it("caps the message at 1,000 and the stack at 3,000 characters (the server's limits)", () => {
    const error = new Error("x".repeat(2_000));
    error.stack = "y".repeat(5_000);
    const report = errorReport(error, "/");
    expect(report?.message).toHaveLength(1_000);
    expect(report?.stack).toHaveLength(3_000);
  });
});

describe("createErrorReporter", () => {
  it("posts each message once and at most 5 reports a page", () => {
    const posted: string[] = [];
    const report = createErrorReporter((body) => posted.push(body));
    report("boom", "/");
    report("boom", "/");
    for (let i = 0; i < 10; i++) report(`error ${i}`, "/");
    expect(posted).toHaveLength(MAX_REPORTS_PER_PAGE);
    expect(JSON.parse(posted[0] ?? "")).toEqual({ message: "boom", page: "/" });
  });
});

describe("installErrorReporter", () => {
  it("reports uncaught errors and unhandled rejections", () => {
    const listeners = new Map<string, (event: ErrorLike) => void>();
    const source: ErrorSource = {
      addEventListener: (type, listener) => {
        listeners.set(type, listener);
      },
    };
    const posted: unknown[] = [];
    installErrorReporter(
      source,
      () => "/room/ABCDEF",
      (body) => posted.push(JSON.parse(body)),
    );
    listeners.get("error")?.({ error: new RangeError("bad"), message: "Uncaught RangeError: bad" });
    listeners.get("error")?.({ message: "Script error." });
    listeners.get("unhandledrejection")?.({ reason: "lost" });
    expect(posted).toEqual([
      expect.objectContaining({ message: "RangeError: bad", page: "/room" }),
      { message: "Script error.", page: "/room" },
      { message: "lost", page: "/room" },
    ]);
  });
});
