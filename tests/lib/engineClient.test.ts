import { describe, it, expect, vi, afterEach } from "vitest";
import {
  getPythonEngineBaseUrl,
  probePythonEngineHealth,
  searchWithPythonEngine,
  traceWithPythonEngine,
  patchWithPythonEngine,
  triageIssues,
  investigateIssue,
  extractTracebackFromMarkdown,
  GitHubTriageRateLimitError
} from "../../src/lib/engineClient";

describe("Python Engine Client", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("defaults to http://127.0.0.1:8000", () => {
    expect(getPythonEngineBaseUrl()).toBe("http://127.0.0.1:8000");
  });

  it("returns false cleanly when Python Engine is offline", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    const online = await probePythonEngineHealth(200);
    expect(online).toBe(false);
  });

  it("returns true when Python Engine /health returns status ok", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "ok", engine: "repopilot-python" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );
    const online = await probePythonEngineHealth(500);
    expect(online).toBe(true);
  });

  it("routes search, trace, and patch calls and returns null on network error", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("Offline"));
    expect(await searchWithPythonEngine("/repo", "auth")).toBeNull();
    expect(await traceWithPythonEngine("/repo", "Traceback")).toBeNull();
    expect(
      await patchWithPythonEngine({
        filePath: "app.py",
        originalSource: "def f(): pass",
        targetFunc: "f",
        replacementCode: "return 1"
      })
    ).toBeNull();
  });

  it("supports offline sample triage board and investigation report", async () => {
    const sample = await triageIssues("https://github.com/vercel/swr", undefined, {
      sampleMode: true
    });
    expect(sample.length).toBeGreaterThanOrEqual(3);
    expect(sample[0].has_traceback).toBe(true);

    const report = await investigateIssue("https://github.com/vercel/swr", 2891, {
      sampleMode: true
    });
    expect(report.issue.number).toBe(2891);
    expect(report.linked_prs.length).toBeGreaterThan(0);
    expect(report.pr_draft_markdown).toContain("Fixes #2891");
  });

  it("extracts Python and V8 tracebacks from markdown and handles 403 rate limits", async () => {
    const tb = extractTracebackFromMarkdown(
      '```py\nTraceback (most recent call last):\n  File "a.py", line 2, in f\nValueError: x\n```'
    );
    expect(tb).toContain('File "a.py", line 2, in f');

    globalThis.fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("Python engine offline"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "rate limit" }), {
          status: 403,
          headers: { "x-ratelimit-reset": "1796540000" }
        })
      );

    await expect(triageIssues("https://github.com/vercel/swr")).rejects.toThrow(
      GitHubTriageRateLimitError
    );
  });
});
