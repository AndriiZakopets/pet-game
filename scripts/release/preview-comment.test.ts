import { describe, expect, it } from "vitest";
import { MARKER, commentBody, findComment, nextPage } from "./preview-comment.ts";

const facts = {
  head: "68e9f6dcec6a3ea7502892d383f7f86fc485f930",
  outcome: "success",
  runUrl: "https://github.com/o/r/actions/runs/1",
  webUrl: "https://p--pr-7-x.web.app",
  serverUrl: "https://pr-7---room-standard-1.europe-central2.run.app",
};

describe("commentBody", () => {
  it("starts with the marker and lists both URLs with the short head and the outcome", () => {
    const body = commentBody(facts);
    expect(body.startsWith(`${MARKER}\n`)).toBe(true);
    expect(body).toContain("**Preview** of 68e9f6d (success): https://github.com/o/r/actions/runs/1");
    expect(body).toContain(`- Web: ${facts.webUrl}`);
    expect(body).toContain(`- Room server: ${facts.serverUrl}`);
  });

  it("says the preview failed before it was deployed when there is no web URL", () => {
    expect(commentBody({ ...facts, outcome: "failure", webUrl: "", serverUrl: "" })).toBe(
      `${MARKER}\n**Preview** of 68e9f6d failed before it was deployed: ${facts.runUrl}`,
    );
  });

  it("keeps the web URL when the room server was not deployed", () => {
    expect(commentBody({ ...facts, outcome: "failure", serverUrl: "" })).toContain("- Room server: not deployed");
  });
});

describe("findComment", () => {
  it("finds the oldest comment that starts with the marker, not one that only quotes it", () => {
    const comments = [
      { id: 1, body: `quoting ${MARKER}` },
      { id: 2, body: `${MARKER}\nold` },
      { id: 3, body: `${MARKER}\nduplicate` },
    ];
    expect(findComment(comments)?.id).toBe(2);
    expect(findComment([{ id: 1, body: "hi" }])).toBeUndefined();
  });
});

describe("nextPage", () => {
  it("reads the next link of a GitHub Link header", () => {
    const link =
      '<https://api.github.com/repositories/1/issues/7/comments?per_page=100&page=2>; rel="next", ' +
      '<https://api.github.com/repositories/1/issues/7/comments?per_page=100&page=3>; rel="last"';
    expect(nextPage(link)).toBe("https://api.github.com/repositories/1/issues/7/comments?per_page=100&page=2");
  });

  it("has no next page on the last page or without the header", () => {
    expect(nextPage('<https://api.github.com/x?page=1>; rel="first"')).toBeUndefined();
    expect(nextPage(null)).toBeUndefined();
  });
});
