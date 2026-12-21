import { describe, it, expect } from "vitest";
import type { RepositoryFile } from "@repopilot/core";
import { HypothesisEngine } from "../../packages/debugging/src/hypothesisEngine";
import { extractTracebackFromMarkdown } from "@/lib/engineClient";
import {
  buildAiFixPrompt,
  buildFocusedFileContext,
  buildSampleTraces,
  exportCasesMarkdown,
  getCodeWindow,
  mapFramesAgainstInMemoryFiles,
  resolveBugQuery
} from "@/lib/debugWorkbench";
import { analyzeTraceInMemory } from "@/lib/debugAnalyzeLocal";

const MOCK_FILES: RepositoryFile[] = [
  {
    path: "src/core/use-swr.ts",
    type: "blob",
    size: 400,
    sha: "a1",
    isBinary: false,
    content: [
      "import { serialize } from './serialize';",
      "export function useSWRHandler(key: unknown, fetcher: (() => Promise<unknown>) | null) {",
      "  if (!key) return { data: undefined, error: undefined };",
      "  try {",
      "    const normalized = serialize(key);",
      "    return { data: normalized, error: null };",
      "  } catch (err) {",
      "    throw new Error('Failed to revalidate cache key');",
      "  }",
      "}"
    ].join("\n")
  },
  {
    path: "src/auth/token.ts",
    type: "blob",
    size: 280,
    sha: "a2",
    isBinary: false,
    content: [
      "export function verifyBearerToken(header?: string) {",
      "  if (!header) throw new Error('401 Unauthorized: missing bearer token');",
      "  return header.replace('Bearer ', '').trim();",
      "}"
    ].join("\n")
  },
  {
    path: "tests/use-swr.test.ts",
    type: "blob",
    size: 160,
    sha: "a3",
    isBinary: false,
    content: "import { useSWRHandler } from '../src/core/use-swr';\ntest('revalidate', () => {});\n"
  }
];

describe("Debugging Workbench & Enhanced Diagnostics", () => {
  it("classifies error categories, inspects crashing lines, and links related test files", () => {
    const snippets = new Map<string, string>([
      [MOCK_FILES[0].path, MOCK_FILES[0].content!],
      [MOCK_FILES[1].path, MOCK_FILES[1].content!]
    ]);

    const nullRes = HypothesisEngine.analyze(
      "vercel/swr",
      "sha123",
      "Null read crash",
      "",
      {
        errorType: "TypeError",
        errorMessage: "Cannot read properties of undefined (reading 'data')",
        frames: [
          {
            raw: "at useSWRHandler (src/core/use-swr.ts:5:10)",
            filePath: "src/core/use-swr.ts",
            lineNumber: 5,
            functionName: "useSWRHandler",
            isUserCode: true,
            isDependency: false,
            candidateFiles: ["src/core/use-swr.ts"]
          }
        ]
      },
      snippets,
      undefined,
      MOCK_FILES.map((f) => f.path)
    );

    expect(nullRes.errorCategory).toBe("Null / Undefined Dereference");
    expect(nullRes.crashingLineContent).toContain("serialize(key)");
    expect(nullRes.relatedTestFiles).toContain("tests/use-swr.test.ts");
    expect(nullRes.fixGuidance?.length).toBeGreaterThan(0);
    expect(nullRes.candidatePatch).toBeUndefined();
    expect(nullRes.hypotheses[0].explanation).toContain("serialize(key)");

    const authRes = HypothesisEngine.analyze(
      "org/app",
      "sha456",
      "401 failure",
      "",
      {
        errorType: "Error",
        errorMessage: "401 Unauthorized: missing bearer token",
        frames: [
          {
            raw: "at verifyBearerToken (src/auth/token.ts:2:18)",
            filePath: "src/auth/token.ts",
            lineNumber: 2,
            functionName: "verifyBearerToken",
            isUserCode: true,
            isDependency: false,
            candidateFiles: ["src/auth/token.ts"]
          }
        ]
      },
      snippets,
      undefined,
      MOCK_FILES.map((f) => f.path)
    );

    expect(authRes.errorCategory).toBe("Network / Auth / Rate-Limit");
  });

  it("extracts Go panics, Rust panics, and TypeScript compiler errors from markdown", () => {
    const goIssue = [
      "Repro:",
      "```go",
      "panic: runtime error: invalid memory address or nil pointer dereference",
      "goroutine 1 [running]:",
      "main.main()",
      "  main.go:42 +0x1a",
      "```"
    ].join("\n");
    const goExtracted = extractTracebackFromMarkdown(goIssue);
    expect(goExtracted).toContain("panic: runtime error");
    expect(goExtracted).toContain("main.go:42");

    const tsIssue =
      "src/core/use-swr.ts(12,5): error TS2345: Argument of type 'undefined' is not assignable.";
    expect(extractTracebackFromMarkdown(tsIssue)).toContain("error TS2345");
  });

  it("resolves natural-language bug queries deterministically with diagnostic tags", () => {
    const authHits = resolveBugQuery("auth token returning 401", MOCK_FILES);
    expect(authHits.length).toBeGreaterThan(0);
    expect(authHits[0].filePath).toBe("src/auth/token.ts");
    expect(authHits[0].tags).toContain("error-site");

    const cacheHits = resolveBugQuery("stale cache revalidate error", MOCK_FILES);
    expect(cacheHits.length).toBeGreaterThan(0);
    expect(cacheHits[0].filePath).toBe("src/core/use-swr.ts");
    expect(cacheHits[0].tags).toContain("catch-handler");
  });

  it("builds focused crash context windows keeping both imports and deep crash lines", () => {
    const lines = [
      "import x from 'y';",
      ...Array.from({ length: 220 }, (_, i) => `const v${i} = ${i};`)
    ];
    const focused = buildFocusedFileContext(lines.join("\n"), 180, 10);

    expect(focused).toContain("1: import x from 'y';");
    expect(focused).toContain("omitted");
    expect(focused).toContain("181: const v179 = 179;");
    expect(focused).not.toContain("100: const v98 = 98;");
  });

  it("maps frames against in-memory files and exports case reports", () => {
    const trace =
      "TypeError: Cannot read properties of undefined (reading 'key')\n" +
      "    at useSWRHandler (src/core/use-swr.ts:5:12)";
    const mapped = mapFramesAgainstInMemoryFiles(trace, MOCK_FILES);
    expect(mapped.length).toBe(1);
    expect(mapped[0].file_path).toBe("src/core/use-swr.ts");
    expect(mapped[0].crash_line).toBe(5);
    expect(mapped[0].source_snippet).toContain("serialize(key)");

    const local = analyzeTraceInMemory({
      repoKey: "local/app",
      commitSha: "LOCAL",
      title: "Key crash",
      description: "",
      stackTrace: trace,
      files: MOCK_FILES
    });
    expect(local.hypotheses[0].culpritFile).toBe("src/core/use-swr.ts");

    const win = getCodeWindow(MOCK_FILES[0].content!, 5, 2);
    expect(win.lines.some((l) => l.isTarget && l.number === 5)).toBe(true);

    const presets = buildSampleTraces("vercel/swr", MOCK_FILES);
    expect(presets.length).toBeGreaterThan(0);

    const prompt = buildAiFixPrompt({
      repoKey: "vercel/swr",
      commitSha: "5d80486",
      title: "Cache crash",
      stackTrace: trace,
      culpritFile: "src/core/use-swr.ts",
      crashLine: 5,
      fileContent: MOCK_FILES[0].content!,
      errorCategory: "Null / Undefined Dereference"
    });
    expect(prompt).toContain("--- a/src/core/use-swr.ts");
    expect(prompt).toContain("5d80486");

    const md = exportCasesMarkdown("vercel/swr", [
      {
        id: "c1",
        repoKey: "vercel/swr",
        commitSha: "5d80486",
        title: "Key crash",
        sourceType: "trace",
        severity: "critical",
        status: "investigating",
        culpritFile: "src/core/use-swr.ts",
        startLine: 5,
        summary: "Null dereference",
        createdAt: "2026-12-21T00:00:00Z",
        updatedAt: "2026-12-21T00:00:00Z"
      }
    ]);
    expect(md).toContain("Investigating");
    expect(md).toContain("src/core/use-swr.ts:5");
  });
});
