import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { CLIENT_ERROR_MAX_BYTES, clientErrorEvent, clientErrorKey, parseClientError } from "./client-errors.ts";

const CHROME_STACK = "TypeError: x is undefined\n    at render (https://game.snailz3.com/assets/index-abc.js:1:2345)";

describe("parseClientError", () => {
  it("takes a message with an optional stack and page", () => {
    expect(parseClientError(JSON.stringify({ message: "boom" }))).toEqual({ message: "boom" });
    expect(parseClientError(JSON.stringify({ message: "boom", stack: CHROME_STACK, page: "/room" }))).toEqual({
      message: "boom",
      stack: CHROME_STACK,
      page: "/room",
    });
  });

  it("refuses anything else: not JSON, no message, extra fields, a page with a code or query", () => {
    for (const body of [
      "boom",
      "{}",
      JSON.stringify({ message: "" }),
      JSON.stringify({ message: "boom", ip: "1.2.3.4" }),
      JSON.stringify({ message: "boom", page: "/room/ABCDEF" }),
      JSON.stringify({ message: "boom", page: "/?code=ABCDEF" }),
      JSON.stringify({ message: "x".repeat(1_001) }),
      JSON.stringify({ message: "boom", stack: "x".repeat(3_001) }),
    ])
      expect(parseClientError(body)).toBeNull();
  });

  test.prop([fc.string({ maxLength: CLIENT_ERROR_MAX_BYTES })])("never throws on any body", (body) => {
    expect(() => parseClientError(body)).not.toThrow();
  });
});

describe("clientErrorKey", () => {
  it("is the same for repeats of one error and differs by message or first frame", () => {
    const a = { message: "boom", stack: `Error: boom\n    at f (a.js:1:1)\n    at g (a.js:2:2)` };
    expect(clientErrorKey(a)).toBe(clientErrorKey({ ...a }));
    expect(clientErrorKey(a)).not.toBe(clientErrorKey({ ...a, message: "other" }));
    expect(clientErrorKey(a)).not.toBe(clientErrorKey({ ...a, stack: "Error: boom\n    at h (a.js:9:9)" }));
    expect(clientErrorKey({ message: "boom", stack: "f@a.js:1:1" })).toContain("f@a.js:1:1");
  });
});

describe("clientErrorEvent", () => {
  it("is a ReportedErrorEvent of the web service whose message holds the stack", () => {
    const event = clientErrorEvent({ message: "TypeError: x is undefined", stack: CHROME_STACK, page: "/room" });
    expect(event).toEqual({
      "@type": "type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent",
      message: CHROME_STACK,
      component: "web-client",
      serviceContext: { service: "web" },
      context: { reportLocation: { filePath: "/room", lineNumber: 1, functionName: "browser" } },
    });
  });

  it("puts the message before a stack that lacks it, and stands alone without a stack", () => {
    expect(clientErrorEvent({ message: "boom", stack: "f@a.js:1:1" }).message).toBe("boom\nf@a.js:1:1");
    const event = clientErrorEvent({ message: "boom" });
    expect(event.message).toBe("boom");
    expect(event.context).toEqual({ reportLocation: { filePath: "/", lineNumber: 1, functionName: "browser" } });
  });
});
