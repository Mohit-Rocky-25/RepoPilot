import { describe, expect, it } from "vitest";
import { githubLineUrl, guideToMarkdown, type GuideResponse } from "@/lib/issueGuideMarkdown";

const file = {
  filePath: "src/cart page.py",
  startLine: 8,
  endLine: 10,
  symbolName: "total",
  reasons: ["Defines total"],
  snippet: "def total(): ..."
};
const response: GuideResponse = {
  owner: "o",
  repo: "r",
  sha: "abc123",
  partial: false,
  issue: {
    number: 7,
    title: "Wrong total",
    state: "open",
    url: "https://github.com/o/r/issues/7",
    labels: [],
    assignees: [],
    openPullRequests: []
  },
  guide: { confidence: "medium", files: [file], readingOrder: [file.filePath], tests: ["tests/test_cart.py"], errors: [] }
};

describe("issue guide links and export", () => {
  it("links to the exact lines at the commit that was read", () => {
    expect(githubLineUrl(response, file)).toBe("https://github.com/o/r/blob/abc123/src/cart%20page.py#L8-L10");
    expect(githubLineUrl(response, { ...file, focusLine: 9 })).toBe("https://github.com/o/r/blob/abc123/src/cart%20page.py#L9");
  });

  it("writes a note with every file, its reason and the tests", () => {
    const text = guideToMarkdown(response);
    expect(text).toContain("[o/r#7](https://github.com/o/r/issues/7): Wrong total");
    expect(text).toContain("1. [src/cart page.py](https://github.com/o/r/blob/abc123/src/cart%20page.py#L8-L10), `total`");
    expect(text).toContain("Defines total");
    expect(text).toContain("tests/test_cart.py");
  });
});
