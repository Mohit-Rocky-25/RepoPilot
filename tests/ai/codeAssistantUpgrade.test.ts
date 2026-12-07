import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { extractBestCodeWindow, extractQueryTerms } from "../../src/lib/codeContextRetriever";
import { PromptBuilder, CodebaseKnowledgeBase } from "../../packages/ai/src";
import { GET as getCapabilities } from "../../src/app/api/ai/capabilities/route";
import { POST as askEndpoint } from "../../src/app/api/ai/ask/route";
import type { IndexedSymbol } from "@repopilot/core";

describe("Code Assistant Production Upgrade", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.ENABLE_HOSTED_AI_FREE_TIER;
    delete process.env.HOSTED_AI_API_KEY;
    delete process.env.HOSTED_AI_MODEL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("extracts focused line window around matched symbol rather than license headers", () => {
    const headerLines = Array.from({ length: 82 }, (_, i) => `// Header filler line ${i + 1}`);
    const bodyLines = [
      "export async function mutateCache(key: string, data: unknown) {",
      "  if (!key) return null;",
      "  const prev = cache.get(key);",
      "  cache.set(key, data);",
      "  return { prev, next: data };",
      "}",
      ...Array.from({ length: 30 }, (_, i) => `// Trailing line ${i + 1}`)
    ];
    const fullContent = [...headerLines, ...bodyLines].join("\n");
    const symbols: IndexedSymbol[] = [
      {
        id: "mutateCache-83",
        name: "mutateCache",
        kind: "function",
        filePath: "src/core/mutate.ts",
        startLine: 83,
        endLine: 88,
        signature: "export async function mutateCache(key: string, data: unknown)",
        confidence: "ast"
      }
    ];

    const terms = extractQueryTerms("How does mutateCache update the cache?");
    expect(terms).toContain("mutatecache");
    expect(terms).toContain("mutate");

    const chunk = extractBestCodeWindow("src/core/mutate.ts", fullContent, terms, symbols, 40);
    expect(chunk.startLine).toBeGreaterThan(70);
    expect(chunk.content).toContain("export async function mutateCache");
    expect(chunk.symbolName).toBe("mutateCache");
  });

  it("tailors PromptBuilder system directives to learningMode and safely includes history", () => {
    const { systemPrompt, userPrompt } = PromptBuilder.buildGroundedPrompt(
      "Trace the follow-up call",
      [{ filePath: "src/index.ts", startLine: 1, endLine: 5, content: "export function boot() { return true; }", symbolName: "boot" }],
      "owner/repo",
      undefined,
      {
        learningMode: "trace",
        conversationHistory: [
          { role: "user", content: "What does boot do?" },
          { role: "assistant", content: "boot returns true [src/index.ts:1-5]." }
        ]
      }
    );

    expect(systemPrompt).toContain("MODE: TRACE EXECUTION");
    expect(userPrompt).toContain("Recent conversation context");
    expect(userPrompt).toContain("What does boot do?");
    expect(userPrompt).toContain('symbol="boot"');
  });

  it("generates grounded symbol-aware answers for general code questions instead of generic overview", () => {
    const mockFiles = [
      { path: "src/core/mutate.ts", size: 500, type: "blob" as const, isBinary: false, language: "TypeScript", sha: "1" }
    ];
    const analysis = CodebaseKnowledgeBase.analyzeQuery("How does mutateCache work?", mockFiles);
    expect(analysis.intent).toBe("general");

    const answer = CodebaseKnowledgeBase.generateDeterministicAnswer(
      "How does mutateCache work?",
      analysis,
      "vercel/swr",
      [
        {
          filePath: "src/core/mutate.ts",
          startLine: 83,
          endLine: 88,
          content: "export async function mutateCache(key: string) {\n  return cache.set(key, true);\n}",
          symbolName: "mutateCache"
        }
      ],
      {
        learningMode: "trace",
        matchedSymbols: [
          {
            id: "1",
            name: "mutateCache",
            kind: "function",
            filePath: "src/core/mutate.ts",
            startLine: 83,
            endLine: 88,
            signature: "export async function mutateCache(key: string)",
            confidence: "ast"
          }
        ],
        codeHits: [{ filePath: "src/core/mutate.ts", lineNumber: 84, preview: "return cache.set(key, true);" }]
      }
    );

    expect(answer).toContain("Execution & Symbol Trace");
    expect(answer).toContain("[src/core/mutate.ts:83-88#mutateCache]");
    expect(answer).toContain("return cache.set(key, true);");
    expect(answer).not.toContain("Codebase Architecture & Structural Overview");
  });

  it("reports hosted free tier capability accurately without leaking API secrets", async () => {
    process.env.ENABLE_HOSTED_AI_FREE_TIER = "true";
    process.env.HOSTED_AI_API_KEY = "gsk_super_secret_test_value_12345";
    process.env.HOSTED_AI_MODEL = "llama-3.3-70b-versatile";

    const req = new NextRequest("http://localhost:3000/api/ai/capabilities", {
      headers: { "x-forwarded-for": "10.0.0.55" }
    });
    const res = await getCapabilities(req);
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.providers.hosted.available).toBe(true);
    expect(data.providers.hosted.configured).toBe(true);
    expect(data.providers.hosted.model).toBe("llama-3.3-70b-versatile");
    expect(JSON.stringify(data)).not.toContain("gsk_super_secret_test_value_12345");
    expect(data.activeMode).toBe("hosted");
  });

  it("supports contextOnly retrieval mode in /api/ai/ask for browser-direct Ollama execution", async () => {
    const { GitHubClient } = await import("@repopilot/github");
    vi.spyOn(GitHubClient.prototype, "fetchTree").mockResolvedValue([
      { path: "src/core/use-swr.ts", size: 900, type: "blob", isBinary: false, language: "TypeScript", sha: "abc" }
    ]);
    vi.spyOn(GitHubClient.prototype, "fetchFileContent").mockResolvedValue(
      "export function useSWRHandler(key: string) {\n  return { key, data: null };\n}"
    );

    const req = new NextRequest("http://localhost:3000/api/ai/ask", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "10.0.0.56"
      },
      body: JSON.stringify({
        owner: "vercel",
        repo: "swr",
        question: "How does useSWRHandler handle key?",
        learningMode: "learn",
        contextOnly: true
      })
    });

    const res = await askEndpoint(req);
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.success).toBe(true);
    expect(data.contextOnly).toBe(true);
    expect(data.systemPrompt).toContain("MODE: LEARN & ONBOARD");
    expect(data.userPrompt).toContain("useSWRHandler");
    expect(data.citations.length).toBeGreaterThan(0);
    expect(data.matchedSymbols.some((s: any) => s.name === "useSWRHandler")).toBe(true);
    expect(data.deterministicAnswer).toContain("Codebase Guided Explanation");
  });
});
