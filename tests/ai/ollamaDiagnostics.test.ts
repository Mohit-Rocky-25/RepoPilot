import { describe, it, expect, vi } from "vitest";
import { diagnoseOllamaConnection } from "@/lib/ollamaDiagnostics";

describe("diagnoseOllamaConnection (Phase 5)", () => {
  it("returns connected with detected models when /api/tags succeeds", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          models: [{ name: "qwen2.5-coder:1.5b" }, { name: "qwen2.5-coder:7b" }]
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const res = await diagnoseOllamaConnection("http://localhost:11434", {
      fetchImpl: mockFetch
    });

    expect(res.status).toBe("connected");
    expect(res.models).toEqual(["qwen2.5-coder:1.5b", "qwen2.5-coder:7b"]);
  });

  it("detects CORS / Private Network Access block on HTTPS origins", async () => {
    const mockFetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;

    const res = await diagnoseOllamaConnection("http://localhost:11434", {
      fetchImpl: mockFetch,
      currentProtocol: "https:",
      currentOrigin: "https://repo-pilot-git.vercel.app"
    });

    expect(res.status).toBe("cors_blocked");
    expect(res.corsCommands?.unix).toBe('OLLAMA_ORIGINS="https://repo-pilot-git.vercel.app" ollama serve');
    expect(res.corsCommands?.powershell).toBe('$env:OLLAMA_ORIGINS="https://repo-pilot-git.vercel.app"; ollama serve');
  });

  it("returns clean offline fallback confirmation on connection failure", async () => {
    const mockFetch = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;

    const res = await diagnoseOllamaConnection("http://localhost:11434", {
      fetchImpl: mockFetch,
      currentProtocol: "http:"
    });

    expect(res.status).toBe("offline");
    expect(res.message).toContain("100% functional without Ollama");
  });
});
