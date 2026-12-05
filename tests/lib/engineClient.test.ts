import { describe, it, expect, vi, afterEach } from "vitest";
import {
  getPythonEngineBaseUrl,
  probePythonEngineHealth,
  searchWithPythonEngine,
  traceWithPythonEngine,
  patchWithPythonEngine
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
});
