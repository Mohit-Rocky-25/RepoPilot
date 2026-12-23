import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchIssue } from "@/lib/githubIssue";

const issue = {
  number: 12,
  title: "Crash on empty cart",
  body: "It crashes",
  state: "open",
  html_url: "https://github.com/o/r/issues/12",
  labels: [{ name: "bug" }, "help wanted"],
  assignees: [{ login: "maya" }]
};
const reference = (number: number, state: string, repo = "o/r") => ({
  event: "cross-referenced",
  source: {
    issue: {
      number,
      state,
      title: `PR ${number}`,
      html_url: `https://github.com/${repo}/pull/${number}`,
      pull_request: {},
      repository: { full_name: repo }
    }
  }
});

function respond(routes: Record<string, { status?: number; body: unknown }>) {
  vi.stubGlobal("fetch", async (url: string) => {
    const hit = Object.entries(routes).find(([path]) => new URL(url).pathname === path)?.[1] ?? { status: 404, body: {} };
    return new Response(JSON.stringify(hit.body), { status: hit.status ?? 200 });
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("fetchIssue", () => {
  it("returns the text plus what a newcomer should know before starting", async () => {
    respond({
      "/repos/o/r/issues/12": { body: issue },
      "/repos/o/r/issues/12/timeline": {
        body: [reference(40, "open"), reference(41, "closed"), reference(42, "open", "someone/else"), { event: "labeled" }]
      }
    });
    expect(await fetchIssue("o", "r", 12, {})).toEqual({
      number: 12,
      title: "Crash on empty cart",
      body: "It crashes",
      state: "open",
      url: "https://github.com/o/r/issues/12",
      labels: ["bug", "help wanted"],
      assignees: ["maya"],
      openPullRequests: [{ number: 40, title: "PR 40", url: "https://github.com/o/r/pull/40" }]
    });
  });

  it("still works when the timeline cannot be read", async () => {
    respond({
      "/repos/o/r/issues/12": { body: { ...issue, body: null } },
      "/repos/o/r/issues/12/timeline": { status: 403, body: {} }
    });
    expect(await fetchIssue("o", "r", 12, {})).toMatchObject({ body: "", openPullRequests: null });
  });

  it("explains a pull request number, a missing issue and a rate limit", async () => {
    respond({ "/repos/o/r/issues/12": { body: { ...issue, pull_request: {} } } });
    await expect(fetchIssue("o", "r", 12, {})).rejects.toMatchObject({ status: 400, message: expect.stringContaining("pull request") });
    respond({});
    await expect(fetchIssue("o", "r", 12, {})).rejects.toMatchObject({ status: 404 });
    respond({ "/repos/o/r/issues/12": { status: 403, body: {} } });
    await expect(fetchIssue("o", "r", 12, {})).rejects.toMatchObject({ status: 429, message: expect.stringContaining("limit") });
  });
});
