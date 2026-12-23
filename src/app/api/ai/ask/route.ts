import { NextRequest, NextResponse } from "next/server";
import {
  PromptBuilder,
  CitationValidator,
  createModelProvider,
  redactSecret,
  CodebaseKnowledgeBase,
  type AssistantLearningMode,
  type ConversationTurn,
  type ContextChunk
} from "@repopilot/ai";
import { ArchitectureAnalyzer } from "@repopilot/analysis";
import { extractSymbolsHeuristic } from "@repopilot/indexer";
import { SearchEngine } from "@repopilot/search";
import { generateMermaidDiagram } from "@/lib/mermaidGenerator";
import {
  retrieveGroundedCodeContext,
  extractBestCodeWindow,
  extractQueryTerms,
  type CodeHit,
  assessRetrievalConfidence
} from "@/lib/codeContextRetriever";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";
import {
  validateGitHubOwner,
  validateGitHubRepo,
  validateGitRevision,
  validateFilePath,
  validateAiEndpoint,
  sanitizeErrorMessage
} from "@/lib/security";
import { enforceRateLimit, readJsonWithSizeLimit } from "@/lib/rateLimiter";
import type { RepositoryFile, SourceReference, IndexedSymbol } from "@repopilot/core";

const MAX_ASK_PAYLOAD_BYTES = 262144; // 256 KB (closes chunked bypass & accommodates local snippets)
const MAX_CONTEXT_TREE_PATHS = 10000;

interface LocalContextFile {
  path: string;
  content?: string;
  language?: string;
  size?: number;
  lineCount?: number;
}

interface LocalContextPayload {
  repoKey?: string;
  files?: LocalContextFile[];
  symbols?: IndexedSymbol[];
}

function trimConversationHistory(history: unknown): ConversationTurn[] | undefined {
  if (!Array.isArray(history)) return undefined;
  const trimmed: ConversationTurn[] = [];
  for (const turn of history.slice(-10)) {
    if (!turn || typeof turn !== "object") continue;
    const role = (turn as any).role;
    const content = (turn as any).content;
    if ((role === "user" || role === "assistant") && typeof content === "string") {
      trimmed.push({ role, content: content.slice(0, 1200) });
    }
  }
  return trimmed.length > 0 ? trimmed : undefined;
}

function trimClientSymbols(symbols: unknown): IndexedSymbol[] {
  if (!Array.isArray(symbols)) return [];
  const bounded: IndexedSymbol[] = [];
  for (const sym of symbols.slice(0, 500)) {
    if (!sym || typeof sym !== "object") continue;
    const fp = (sym as any).filePath;
    const name = (sym as any).name;
    if (typeof fp !== "string" || !validateFilePath(fp) || typeof name !== "string") continue;
    bounded.push({
      ...(sym as IndexedSymbol),
      filePath: fp,
      name: name.slice(0, 160),
      signature: typeof (sym as any).signature === "string"
        ? (sym as any).signature.slice(0, 240)
        : undefined
    });
  }
  return bounded;
}

function retrieveLocalGroundedContext(params: {
  question: string;
  repoKey: string;
  sha: string;
  targetFilePath?: string;
  tokenBudget: number;
  localFiles: LocalContextFile[];
  clientSymbols: IndexedSymbol[];
  manifestContent?: string;
}) {
  const { question, repoKey, sha, targetFilePath, tokenBudget, localFiles, clientSymbols, manifestContent } = params;
  const tree: RepositoryFile[] = [];
  const fileContentsMap = new Map<string, string>();
  const fileByPath = new Map<string, RepositoryFile>();

  for (const f of localFiles.slice(0, 2000)) {
    if (!f || typeof f.path !== "string" || !validateFilePath(f.path)) continue;
    const content = typeof f.content === "string" ? f.content.slice(0, 102400) : undefined;
    const repoFile: RepositoryFile = {
      path: f.path,
      size: typeof f.size === "number" ? f.size : content ? content.length : 0,
      type: "blob",
      isBinary: false,
      language: f.language,
      sha,
      lineCount: typeof f.lineCount === "number" ? f.lineCount : content ? content.split("\n").length : undefined
    };
    tree.push(repoFile);
    fileByPath.set(repoFile.path, repoFile);
    if (content !== undefined) {
      fileContentsMap.set(repoFile.path, content);
    }
  }

  const queryTerms = extractQueryTerms(question);
  const analysis = CodebaseKnowledgeBase.analyzeQuery(question, tree, manifestContent);
  const hydratedSymbols: IndexedSymbol[] = [...clientSymbols];
  const filesWithClientSymbols = new Set(clientSymbols.map((s) => s.filePath));

  for (const [filePath, content] of fileContentsMap.entries()) {
    if (!filesWithClientSymbols.has(filePath)) {
      const meta = fileByPath.get(filePath);
      hydratedSymbols.push(...extractSymbolsHeuristic(filePath, content, meta?.language));
    }
  }

  const engine = new SearchEngine({
    files: tree,
    symbols: hydratedSymbols,
    fileContents: fileContentsMap
  });
  const retrieval = engine.retrieveContext({
    query: question,
    targetFilePath,
    maxTokens: tokenBudget
  });
  const symbolMatches = queryTerms.length > 0
    ? engine.search({ query: question, type: "symbol", limit: 10 })
    : [];
  const textMatches = queryTerms.length > 0
    ? engine.search({ query: question, type: "text", limit: 15 })
    : [];

  const mergedScoreByFile = new Map<string, number>();
  const codeHits: CodeHit[] = [];
  for (const r of retrieval.rankedFiles) {
    mergedScoreByFile.set(r.filePath, (mergedScoreByFile.get(r.filePath) || 0) + r.score);
  }
  for (const sm of symbolMatches) {
    mergedScoreByFile.set(sm.filePath, (mergedScoreByFile.get(sm.filePath) || 0) + sm.score);
  }
  for (const tm of textMatches) {
    mergedScoreByFile.set(tm.filePath, (mergedScoreByFile.get(tm.filePath) || 0) + tm.score);
    codeHits.push({
      filePath: tm.filePath,
      lineNumber: tm.lineNumber,
      preview: tm.previewText,
      score: tm.score
    });
  }
  if (targetFilePath && fileContentsMap.has(targetFilePath)) {
    mergedScoreByFile.set(targetFilePath, (mergedScoreByFile.get(targetFilePath) || 0) + 100);
  }
  if (analysis.intent !== "general") {
    for (const af of analysis.relevantFiles) {
      mergedScoreByFile.set(af, (mergedScoreByFile.get(af) || 0) + 45);
    }
  }

  const orderedFiles = Array.from(mergedScoreByFile.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([fp]) => fp);
  const finalCandidatePaths =
    orderedFiles.length > 0
      ? orderedFiles
      : analysis.intent === "architecture"
      ? Array.from(fileContentsMap.keys())
      : [];

  const symbolsByFile = new Map<string, IndexedSymbol[]>();
  for (const sym of hydratedSymbols) {
    const arr = symbolsByFile.get(sym.filePath) || [];
    arr.push(sym);
    symbolsByFile.set(sym.filePath, arr);
  }

  const rawChunks: ContextChunk[] = [];
  for (const filePath of finalCandidatePaths.slice(0, 12)) {
    const content = fileContentsMap.get(filePath);
    if (!content) continue;
    rawChunks.push(extractBestCodeWindow(filePath, content, queryTerms, symbolsByFile.get(filePath) || [], 62));
  }

  const budgetResult = PromptBuilder.enforceBudget(rawChunks, tokenBudget);
  const chunks = budgetResult.includedChunks;
  const citations: SourceReference[] = chunks.map((c) => ({
    repoKey,
    commitSha: sha,
    filePath: c.filePath,
    startLine: c.startLine,
    endLine: c.endLine,
    codeSnippet: c.content.slice(0, 320)
  }));
  const matchedSymbols = hydratedSymbols
    .filter((s) => {
      if (queryTerms.length === 0) return fileContentsMap.has(s.filePath);
      const lower = s.name.toLowerCase();
      return queryTerms.some((t) => lower.includes(t));
    })
    .slice(0, 10);

  codeHits.sort((a, b) => b.score - a.score);
  const hasEvidence =
    chunks.length > 0 ||
    analysis.relevantFiles.length > 0 ||
    matchedSymbols.length > 0 ||
    codeHits.length > 0;

  return {
    tree,
    analysis,
    chunks,
    budgetResult,
    citations,
    matchedSymbols,
    codeHits: codeHits.slice(0, 10),
    fileContentsMap,
    hasEvidence
  };
}

function getPreRecordedSampleAnalysis(question: string, repoKey: string, budget: number) {
  const normalized = repoKey.trim().toLowerCase();
  const isFlask = normalized === "pallets/flask";
  const isGin = normalized === "gin-gonic/gin";
  const isSwr = normalized === "vercel/swr";

  if (!isFlask && !isGin && !isSwr) {
    return null;
  }

  let answer = "";
  let citations: SourceReference[] = [];
  let validatedCitations: any[] = [];

  if (isFlask) {
    answer = `In \`pallets/flask\`, the primary WSGI dispatch cycle is implemented in [src/flask/app.py:2060-2095#wsgi_app].

### Request Processing Architecture
1. **Context Push:** Each incoming HTTP request instantiates a \`RequestContext\` in [src/flask/ctx.py:310-345#RequestContext] and pushes it onto the thread-local context stack.
2. **Routing:** URL matching delegates to Werkzeug's \`MapAdapter\`.
3. **Dispatch:** View functions registered through Blueprints in [src/flask/blueprints.py:85-130#Blueprint] are resolved and executed.

> **Pre-recorded example:** Grounded answer pre-computed from pinned commit \`494dc50\` on \`pallets/flask\` for keyless demonstration.`;
    citations = [
      {
        repoKey: "pallets/flask",
        commitSha: "494dc50a255ee9885c490ff452bb193012920211",
        filePath: "src/flask/app.py",
        startLine: 2060,
        endLine: 2095,
        codeSnippet: "def wsgi_app(self, environ: dict, start_response: t.Callable):"
      },
      {
        repoKey: "pallets/flask",
        commitSha: "494dc50a255ee9885c490ff452bb193012920211",
        filePath: "src/flask/ctx.py",
        startLine: 310,
        endLine: 345,
        codeSnippet: "class RequestContext:"
      }
    ];
    validatedCitations = [
      {
        filePath: "src/flask/app.py",
        startLine: 2060,
        endLine: 2095,
        symbolName: "wsgi_app",
        isValid: true,
        supportStatus: "verified",
        isWeakSupport: false,
        rawTag: "[src/flask/app.py:2060-2095#wsgi_app]"
      },
      {
        filePath: "src/flask/ctx.py",
        startLine: 310,
        endLine: 345,
        symbolName: "RequestContext",
        isValid: true,
        supportStatus: "verified",
        isWeakSupport: false,
        rawTag: "[src/flask/ctx.py:310-345#RequestContext]"
      }
    ];
  } else if (isGin) {
    answer = `In \`gin-gonic/gin\`, request routing and zero memory allocation are coordinated through \`sync.Pool\` in [gin.go:580-610#ServeHTTP] and the radix tree in [tree.go:110-165#node].

### Performance Architecture
1. **Context Pooling:** \`engine.pool.Get()\` retrieves an allocated [context.go:45-80#Context] struct rather than creating heap allocations per request.
2. **Radix Trie Routing:** [tree.go:110-165#node] executes greedy prefix matching for HTTP routes.

> **Pre-recorded example:** Grounded answer pre-computed from pinned commit \`8a791a8\` on \`gin-gonic/gin\` for keyless demonstration.`;
    citations = [
      {
        repoKey: "gin-gonic/gin",
        commitSha: "8a791a8770c8901ebbe2a7a92df44f6974530467",
        filePath: "gin.go",
        startLine: 580,
        endLine: 610,
        codeSnippet: "func (engine *Engine) ServeHTTP(w http.ResponseWriter, req *http.Request)"
      },
      {
        repoKey: "gin-gonic/gin",
        commitSha: "8a791a8770c8901ebbe2a7a92df44f6974530467",
        filePath: "context.go",
        startLine: 45,
        endLine: 80,
        codeSnippet: "type Context struct {"
      }
    ];
    validatedCitations = [
      {
        filePath: "gin.go",
        startLine: 580,
        endLine: 610,
        symbolName: "ServeHTTP",
        isValid: true,
        supportStatus: "verified",
        isWeakSupport: false,
        rawTag: "[gin.go:580-610#ServeHTTP]"
      },
      {
        filePath: "context.go",
        startLine: 45,
        endLine: 80,
        symbolName: "Context",
        isValid: true,
        supportStatus: "verified",
        isWeakSupport: false,
        rawTag: "[context.go:45-80#Context]"
      }
    ];
  } else {
    // Explicit vercel/swr sample
    answer = `The core \`useSWR\` hook is defined in [core/use-swr.ts:45-88#useSWR]. It coordinates caching, deduplication, and automatic window revalidation.

### Key Architecture Components
1. **Cache Layer:** In-memory key-value cache initialization in [_internal/utils/cache.ts:28-60#initCache].
2. **Mutation & Invalidation:** Global mutation dispatch and optimistic updates handled by \`mutate()\` in [_internal/utils/mutate.ts:52-95#mutate].
3. **Concurrent Rendering:** Integrated with React 18's \`useSyncExternalStore\` for non-blocking concurrent rendering.

> **Pre-recorded example:** Grounded answer pre-computed from pinned commit \`5d80486\` on \`vercel/swr\` for keyless demonstration.`;
    citations = [
      {
        repoKey: "vercel/swr",
        commitSha: "5d80486fa0d15e2193b2169ebbb0829cb250bf59",
        filePath: "core/use-swr.ts",
        startLine: 45,
        endLine: 88,
        codeSnippet: "export function useSWR<Data = any, Error = any>(key: Key, fn: BareFetcher<Data> | null, config?: SWRConfiguration<Data, Error>): SWRResponse<Data, Error>"
      },
      {
        repoKey: "vercel/swr",
        commitSha: "5d80486fa0d15e2193b2169ebbb0829cb250bf59",
        filePath: "_internal/utils/cache.ts",
        startLine: 28,
        endLine: 60,
        codeSnippet: "export function initCache<Data>(provider: Cache<Data>): [Cache<Data>, MutatorCallback]"
      }
    ];
    validatedCitations = [
      {
        filePath: "core/use-swr.ts",
        startLine: 45,
        endLine: 88,
        symbolName: "useSWR",
        isValid: true,
        supportStatus: "verified",
        isWeakSupport: false,
        rawTag: "[core/use-swr.ts:45-88#useSWR]"
      },
      {
        filePath: "_internal/utils/cache.ts",
        startLine: 28,
        endLine: 60,
        symbolName: "initCache",
        isValid: true,
        supportStatus: "verified",
        isWeakSupport: false,
        rawTag: "[_internal/utils/cache.ts:28-60#initCache]"
      }
    ];
  }

  const included = citations.map((c) => c.filePath);
  return {
    answer,
    citations,
    validatedCitations,
    contextMeta: {
      tokenBudget: budget,
      includedFiles: included,
      droppedFiles: [],
      filesIncluded: included.length,
      filesDropped: 0
    },
    contextSummary: {
      includedFiles: included,
      droppedFiles: [],
      omittedCount: 0,
      filesIncluded: included.length,
      filesDropped: 0,
      tokenBudget: budget
    }
  };
}

export async function POST(req: NextRequest) {
  let customApiKey: string | undefined;

  try {
    // 1. DoS Defense: Request body size cap (256 KB, also enforced on chunked bodies without Content-Length)
    // 2. IP Rate Limiting (10 req/min for compute-heavy ask endpoint)
    const rateCheck = await enforceRateLimit(req, "ai");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    const { data: body, errorResponse: bodyError } = await readJsonWithSizeLimit<any>(
      req,
      MAX_ASK_PAYLOAD_BYTES
    );
    if (bodyError || !body || typeof body !== "object") {
      return (
        bodyError ||
        NextResponse.json({ error: "Invalid JSON request body.", code: "INVALID_JSON" }, { status: 400 })
      );
    }

    // 3. Read headers for BYO Key & Provider
    customApiKey = req.headers.get("x-ai-key") || undefined;
    const headerProvider = req.headers.get("x-ai-provider") as any;
    const headerBaseUrl = req.headers.get("x-ai-base-url") || undefined;
    const headerModel = req.headers.get("x-ai-model") || undefined;

    const {
      owner,
      repo,
      sha,
      question,
      targetFilePath,
      contextTokenBudget = body.contextTokenBudget || body.maxContextTokens,
      learningMode = "learn",
      conversationHistory,
      clientSymbols,
      contextOnly = false,
      isLocal = false,
      localContext
    } = body as {
      owner: string;
      repo: string;
      sha?: string;
      question: string;
      targetFilePath?: string;
      contextTokenBudget?: number | string;
      learningMode?: AssistantLearningMode;
      conversationHistory?: ConversationTurn[];
      clientSymbols?: IndexedSymbol[];
      contextOnly?: boolean;
      isLocal?: boolean;
      localContext?: LocalContextPayload;
    };

    const isLocalMode = Boolean(isLocal || owner === "local");
    const boundedHistory = trimConversationHistory(conversationHistory);
    const boundedClientSymbols = trimClientSymbols([
      ...(Array.isArray(clientSymbols) ? clientSymbols : []),
      ...(Array.isArray(localContext?.symbols) ? localContext!.symbols! : [])
    ]);

    const allowedModes: AssistantLearningMode[] = ["learn", "trace", "debug", "security", "diagram"];
    const resolvedLearningMode: AssistantLearningMode = allowedModes.includes(learningMode)
      ? learningMode
      : "learn";

    const rawBaseUrl = body.baseUrl || headerBaseUrl || process.env.OLLAMA_BASE_URL || "http://localhost:11434";
    const rawModel = body.model || headerModel || process.env.DEFAULT_MODEL || "qwen2.5-coder:7b";
    const rawProvider = body.providerType || body.provider || headerProvider;

    // Detect if the target is local Ollama (port 11434 or loopback host)
    const isLoopbackTarget = typeof rawBaseUrl === "string" && (
      rawBaseUrl.includes("localhost:11434") ||
      rawBaseUrl.includes("127.0.0.1:11434") ||
      rawBaseUrl.includes("[::1]:11434") ||
      rawBaseUrl.includes("0.0.0.0:11434") ||
      rawBaseUrl.endsWith(":11434") ||
      rawBaseUrl.includes("localhost") ||
      rawBaseUrl.includes("127.0.0.1")
    );

    const isExplicitHosted = rawProvider === "hosted";
    const isExplicitOffline = rawProvider === "offline";
    const isLocalOllama =
      !isExplicitHosted &&
      !isExplicitOffline &&
      (rawProvider === "ollama" || (!rawProvider && !customApiKey && isLoopbackTarget));

    const providerType = isExplicitOffline
      ? "offline"
      : isExplicitHosted
      ? "openai-compatible"
      : isLocalOllama
      ? "ollama"
      : (rawProvider || (customApiKey ? "openai-compatible" : "offline"));
    const baseUrl = rawBaseUrl;
    const model = rawModel;

    const resolvedBudget = PromptBuilder.resolveTokenBudget(contextTokenBudget);

    // 4. Sample Analysis Mode (Pre-computed grounded responses without API key)
    const isSampleAnalysis = Boolean(body.isSampleAnalysis || body.mode === "sample");
    if (isSampleAnalysis) {
      const sampleResult = getPreRecordedSampleAnalysis(question, `${owner}/${repo}`, resolvedBudget);
      if (!sampleResult) {
        return NextResponse.json(
          {
            error: `No pre-recorded sample analysis is available for "${owner}/${repo}". Supported sample repos: vercel/swr, pallets/flask, gin-gonic/gin.`,
            code: "SAMPLE_NOT_FOUND"
          },
          { status: 404 }
        );
      }
      return NextResponse.json({
        success: true,
        isSampleAnalysis: true,
        sampleBadge: "Pre-recorded example",
        answer: sampleResult.answer,
        citations: sampleResult.citations,
        validatedCitations: sampleResult.validatedCitations,
        weakCitations: [],
        uncitedClaims: [],
        confidence: "high",
        modelUsed: "sample-analysis (pre-recorded)",
        contextMeta: sampleResult.contextMeta,
        contextSummary: sampleResult.contextSummary,
        limitations: [
          "Pre-recorded example: generated from immutable commit SHA for zero-key evaluation."
        ]
      });
    }

    // 5. Strict Input Validation
    if (!isLocalMode && (!validateGitHubOwner(owner) || !validateGitHubRepo(repo))) {
      return NextResponse.json(
        { error: "Invalid repository identifier. Owner and repo must be alphanumeric." },
        { status: 400 }
      );
    }

    if (isLocalMode && (!localContext || !Array.isArray(localContext.files) || localContext.files.length === 0)) {
      return NextResponse.json(
        { error: "Local mode requires client-provided localContext.files snippets." },
        { status: 400 }
      );
    }

    if (!question || typeof question !== "string" || !question.trim()) {
      return NextResponse.json(
        { error: "Question is required." },
        { status: 400 }
      );
    }

    if (question.length > 2000) {
      return NextResponse.json(
        { error: "Question exceeds maximum allowed length (2,000 characters)." },
        { status: 400 }
      );
    }

    if (!isLocalMode && sha && !validateGitRevision(sha)) {
      return NextResponse.json(
        { error: "Invalid git revision or commit SHA format." },
        { status: 400 }
      );
    }

    if (targetFilePath && !validateFilePath(targetFilePath)) {
      return NextResponse.json(
        { error: "Invalid target file path (path traversal sequence detected)." },
        { status: 400 }
      );
    }

    // 5b. SSRF Protection: Validate baseUrl (skip external endpoint validation in deterministic offline or hosted env mode)
    if (!isExplicitOffline && !isExplicitHosted) {
      const endpointValidation = await validateAiEndpoint(baseUrl, { allowLoopbackOllama: isLocalOllama });
      if (!endpointValidation.valid) {
        return NextResponse.json(
          { error: endpointValidation.reason || "Invalid AI endpoint (SSRF defense)." },
          { status: 400 }
        );
      }
    }

    const repoFullName = isLocalMode
      ? localContext?.repoKey?.slice(0, 120) || `${(owner || "local").slice(0, 60)}/${(repo || "workspace").slice(0, 60)}`
      : `${owner}/${repo}`;

    let ghClient: Awaited<ReturnType<typeof createServerGitHubClient>>["client"] | null = null;
    let activeSha = isLocalMode ? "LOCAL" : (sha && sha !== "undefined" && sha !== "null" ? sha : "HEAD");
    let shaFallback = false;
    let shaFallbackWarning: string | undefined;
    let tree: RepositoryFile[];
    let manifestContent: string | undefined;

    if (isLocalMode) {
      const localFiles = localContext!.files!;
      manifestContent = localFiles.find(
        (f) => f && typeof f.path === "string" && f.path.toLowerCase() === "package.json" && typeof f.content === "string"
      )?.content;
      tree = localFiles
        .filter((f) => f && typeof f.path === "string" && validateFilePath(f.path))
        .slice(0, 2000)
        .map((f) => ({
          path: f.path,
          size: typeof f.size === "number" ? f.size : typeof f.content === "string" ? f.content.length : 0,
          type: "blob" as const,
          isBinary: false,
          language: f.language,
          sha: "LOCAL",
          lineCount: typeof f.lineCount === "number" ? f.lineCount : typeof f.content === "string" ? f.content.split("\n").length : undefined
        }));
    } else {
      const gh = await createServerGitHubClient(req);
      ghClient = gh.client;
      const requestedSha = activeSha;
      try {
        tree = await ghClient.fetchTree(owner, repo, activeSha);
      } catch (treeErr: any) {
        const status = treeErr?.status || treeErr?.response?.status;
        const msg = String(treeErr?.message || "");
        const isAuthOrRateError =
          status === 401 || status === 403 || status === 429 || /rate limit|unauthorized|forbidden/i.test(msg);
        if (requestedSha !== "HEAD" && !isAuthOrRateError) {
          activeSha = "HEAD";
          tree = await ghClient.fetchTree(owner, repo, "HEAD");
          shaFallback = true;
          shaFallbackWarning = `Pinned revision "${requestedSha}" could not be resolved; fell back to HEAD.`;
        } else {
          throw treeErr;
        }
      }

      // Fetch manifest if available
      const manifestFile = tree.find((f) => f.path.toLowerCase() === "package.json");
      if (manifestFile) {
        try {
          manifestContent = await ghClient.fetchFileContent(owner, repo, activeSha, manifestFile.path);
        } catch {
          // ignore manifest fetch failure
        }
      }
    }

    // Quality check for models under 7B
    const isUnder7B = /(1\.5b|0\.5b|1b|3b)/i.test(model);
    const qualityWarning = isUnder7B
      ? "Selected model has under 7B parameters. For grounded multi-file reasoning, a 7B+ model (e.g., qwen2.5-coder:7b) is recommended."
      : undefined;

    // Comprehensive query intent & repository knowledge analysis
    const analysis = CodebaseKnowledgeBase.analyzeQuery(question, tree, manifestContent);

    // Prompt injection edge case defense
    if (analysis.isInjectionAttempt) {
      return NextResponse.json({
        success: true,
        answer: CodebaseKnowledgeBase.generateDeterministicAnswer(question, analysis, repoFullName),
        citations: [],
        validatedCitations: [],
        confidence: "high",
        modelUsed: "security-sandbox",
        resolvedSha: activeSha,
        shaFallback: shaFallback || undefined,
        qualityWarning,
        limitations: [
          "Prompt injection pattern detected and neutralized.",
          ...(shaFallbackWarning ? [shaFallbackWarning] : [])
        ]
      });
    }

    // 6. Select Model Provider (evaluate availability before any negative_check shortcut
    // so negative_check never bypasses a live configured LLM)
    let activeApiKey = isLocalOllama || isExplicitOffline ? undefined : customApiKey;
    let activeBaseUrl = baseUrl;
    let activeModel = model;
    let activeProviderType = providerType;
    let isHostedFreeTierUsed = false;
    let hostedNotConfigured = false;

    // Optional server-side free tier provider behind env flags
    const isHostedFreeTierEnabled = process.env.ENABLE_HOSTED_AI_FREE_TIER === "true";
    const hasHostedEnvKey = Boolean(process.env.HOSTED_AI_API_KEY?.trim());
    if (!activeApiKey && !isExplicitOffline && (isExplicitHosted || providerType !== "ollama")) {
      if (isHostedFreeTierEnabled && hasHostedEnvKey) {
        // Strict per-IP rate limiting (3 req/hr per IP)
        const freeTierRateCheck = await enforceRateLimit(req, "hosted_free_tier");
        if (!freeTierRateCheck.allowed && freeTierRateCheck.response) {
          return freeTierRateCheck.response;
        }
        activeApiKey = process.env.HOSTED_AI_API_KEY;
        activeBaseUrl = process.env.HOSTED_AI_BASE_URL || "https://api.openai.com/v1";
        activeModel = process.env.HOSTED_AI_MODEL || "gpt-4o-mini";
        activeProviderType = "openai-compatible";
        isHostedFreeTierUsed = true;
      } else if (isExplicitHosted) {
        hostedNotConfigured = true;
        activeProviderType = "offline";
      }
    }

    const provider = createModelProvider({
      type: activeProviderType,
      baseUrl: activeBaseUrl,
      apiKey: activeApiKey,
      model: activeModel
    });

    const status =
      contextOnly || isExplicitOffline || hostedNotConfigured
        ? { available: false, error: undefined }
        : await provider.isAvailable();

    // 7. Deep Symbol-Aware Retrieval & Focused Code-Window Extraction
    const retrievalResult = isLocalMode
      ? retrieveLocalGroundedContext({
          question,
          repoKey: repoFullName,
          sha: activeSha,
          targetFilePath,
          tokenBudget: resolvedBudget,
          localFiles: localContext!.files!,
          clientSymbols: boundedClientSymbols,
          manifestContent
        })
      : await retrieveGroundedCodeContext({
          question,
          tree,
          ghClient: ghClient!,
          owner,
          repo,
          sha: activeSha,
          targetFilePath,
          tokenBudget: resolvedBudget,
          clientSymbols: boundedClientSymbols,
          manifestContent
        });

    const baseLimitations = shaFallbackWarning ? [shaFallbackWarning] : [];

    // Negative component check: ONLY short-circuit when offline AND symbol/content retrieval found nothing.
    // Never bypass a live configured LLM or grounded symbol/code matches.
    const hasSymbolOrCodeMatch =
      retrievalResult.matchedSymbols.length > 0 || retrievalResult.codeHits.length > 0;
    if (analysis.negativeAssertion && !status.available && !contextOnly && !hasSymbolOrCodeMatch) {
      return NextResponse.json({
        success: true,
        answer: CodebaseKnowledgeBase.generateDeterministicAnswer(question, analysis, repoFullName),
        citations: [],
        validatedCitations: [],
        confidence: "high",
        modelUsed: "deterministic-knowledge-base",
        resolvedSha: activeSha,
        shaFallback: shaFallback || undefined,
        qualityWarning,
        limitations: [analysis.negativeAssertion, ...baseLimitations]
      });
    }

    // 8. Refusal path: Refuse ONLY after checking paths, symbols, AND fetched file contents
    if (!retrievalResult.hasEvidence) {
      return NextResponse.json({
        success: true,
        answer:
          "Based on the indexed repository files, no relevant evidence was found for your query. RepoPilot does not guess or answer ungrounded questions from model memory.",
        citations: [],
        validatedCitations: [],
        refused: true,
        confidence: "uncertain",
        resolvedSha: activeSha,
        shaFallback: shaFallback || undefined,
        qualityWarning,
        limitations: [
          "No matching files, symbols, or source lines found in repository revision.",
          ...baseLimitations
        ],
        contextMeta: {
          tokenBudget: resolvedBudget,
          includedFiles: [],
          droppedFiles: [],
          filesIncluded: 0,
          filesDropped: 0
        },
        contextSummary: {
          includedFiles: [],
          droppedFiles: [],
          omittedCount: 0,
          filesIncluded: 0,
          filesDropped: 0,
          tokenBudget: resolvedBudget
        }
      });
    }

    const {
      chunks,
      budgetResult,
      citations,
      matchedSymbols,
      codeHits,
      fileContentsMap
    } = retrievalResult;

    const contextMeta = {
      tokenBudget: budgetResult.tokenBudget,
      includedFiles: budgetResult.includedFiles,
      droppedFiles: budgetResult.droppedFiles,
      filesIncluded: budgetResult.filesIncluded,
      filesDropped: budgetResult.filesDropped
    };
    const contextSummary = {
      includedFiles: budgetResult.includedFiles,
      droppedFiles: budgetResult.droppedFiles,
      omittedCount: budgetResult.filesDropped,
      filesIncluded: budgetResult.filesIncluded,
      filesDropped: budgetResult.filesDropped,
      tokenBudget: budgetResult.tokenBudget
    };

    const baseSystemContext = CodebaseKnowledgeBase.buildSystemContext(analysis.summary, repoFullName);
    const systemContext = analysis.negativeAssertion
      ? `${baseSystemContext}\n- File-tree note: ${analysis.negativeAssertion}`
      : baseSystemContext;
    const { systemPrompt, userPrompt } = PromptBuilder.buildGroundedPrompt(
      question,
      chunks,
      repoFullName,
      systemContext,
      {
        learningMode: resolvedLearningMode,
        conversationHistory: boundedHistory
      }
    );

    const deterministicFallbackAnswer = CodebaseKnowledgeBase.generateDeterministicAnswer(
      question,
      analysis,
      repoFullName,
      chunks,
      {
        learningMode: resolvedLearningMode,
        matchedSymbols,
        codeHits
      }
    );

    // Browser-Direct Ollama Context Mode: preserve valid citations past index 1,500
    if (contextOnly) {
      const fileContentsEntries: Record<string, string> = {};
      for (const [fp, content] of fileContentsMap.entries()) {
        fileContentsEntries[fp] = content;
      }
      const treePathSet = new Set<string>(tree.slice(0, MAX_CONTEXT_TREE_PATHS).map((f) => f.path));
      for (const fp of fileContentsMap.keys()) treePathSet.add(fp);
      for (const c of citations) treePathSet.add(c.filePath);
      for (const s of matchedSymbols) treePathSet.add(s.filePath);
      return NextResponse.json({
        success: true,
        contextOnly: true,
        systemPrompt,
        userPrompt,
        chunks,
        citations,
        matchedSymbols,
        treePaths: Array.from(treePathSet),
        fileContents: fileContentsEntries,
        deterministicAnswer: deterministicFallbackAnswer,
        resolvedSha: activeSha,
        shaFallback: shaFallback || undefined,
        qualityWarning,
        contextMeta,
        contextSummary,
        limitations: baseLimitations,
        rateLimit: ghClient?.lastRateLimit
      });
    }

    // 9. Deterministic / Diagram / Offline / Fallback path
    if (!status.available) {
      const isDiagramRequest =
        resolvedLearningMode === "diagram" ||
        /\b(mermaid|flowchart|sequence diagram|class diagram|er diagram|3d map)\b/i.test(question) ||
        /\b(draw|generate|create|show|render|build|give me)\b[^?]{0,30}\b(diagram|graph|chart|architecture map|flowchart)\b/i.test(
          question
        );

      if (isDiagramRequest) {
        const summary = ArchitectureAnalyzer.analyze(tree);
        const graph = ArchitectureAnalyzer.generateGraph(tree, repo || "workspace");
        const mermaidCode = generateMermaidDiagram(summary, graph, "system", repoFullName);

        const answer = `### GitHub-Compatible Mermaid Architecture Diagram

Here is the deterministic architecture diagram generated for **${repoFullName}**:

\`\`\`mermaid
${mermaidCode}
\`\`\`

#### System Architecture Overview
- **Primary Language:** ${summary.primaryLanguage}
- **Detected Frameworks:** ${summary.detectedFrameworks.join(", ") || "Standard Library"}
- **Identified Entry Points (${summary.entryPoints.length}):** ${summary.entryPoints.slice(0, 4).join(", ") || "None"}
- **Key Modules:** ${summary.keyModules.slice(0, 6).map((m) => `${m.directory}/ (${m.fileCount} files)`).join(", ")}

> **Tip:** Paste the \`\`\`mermaid block into your \`README.md\` or open all 8 interactive diagram types in [Architecture & 3D Map](/architecture).`;

        return NextResponse.json({
          success: true,
          answer,
          citations,
          confidence: "high",
          modelUsed: "deterministic-mermaid-engine",
          resolvedSha: activeSha,
          shaFallback: shaFallback || undefined,
          qualityWarning,
          contextMeta,
          contextSummary,
          limitations: baseLimitations
        });
      }

      const fallbackReason = hostedNotConfigured
        ? "Hosted Free AI is awaiting HOSTED_AI_API_KEY in server environment variables; answered using RepoPilot's grounded symbol & source retrieval engine."
        : isExplicitOffline
        ? "Offline Grounded Engine selected."
        : status.error
        ? `Provider "${provider.name}" unavailable: ${redactSecret(status.error, customApiKey)}`
        : "Selected AI provider is offline.";

      return NextResponse.json({
        success: true,
        answer: deterministicFallbackAnswer,
        citations,
        matchedSymbols,
        confidence: assessRetrievalConfidence(question, matchedSymbols),
        modelUsed: "deterministic-knowledge-base",
        resolvedSha: activeSha,
        shaFallback: shaFallback || undefined,
        qualityWarning,
        contextMeta,
        contextSummary,
        limitations: [fallbackReason, ...baseLimitations]
      });
    }

    // 10. Provider is available: Generate grounded synthesis
    const rawResponse = await provider.generate({
      model: activeModel,
      prompt: userPrompt,
      systemPrompt,
      signal: req.signal
    });

    // 11. Strict Citation Validation & Cleansing
    const extractedCitations = CitationValidator.extractCitations(rawResponse);
    const validationResult = CitationValidator.validate(
      extractedCitations,
      tree,
      matchedSymbols,
      fileContentsMap,
      rawResponse
    );
    const cleanedAnswer = validationResult.invalidCitations.length > 0
      ? CitationValidator.cleanInvalidCitations(rawResponse, validationResult.invalidCitations)
      : rawResponse;

    return NextResponse.json({
      success: true,
      answer: cleanedAnswer,
      citations: citations,
      validatedCitations: validationResult.validCitations,
      weakCitations: validationResult.weakCitations,
      uncitedClaims: validationResult.uncitedClaims,
      citationWarning: validationResult.warning,
      confidence: validationResult.validCitations.length > 0 ? "high" : "medium",
      modelUsed: isHostedFreeTierUsed ? `${activeModel} (hosted-free-tier)` : activeModel,
      providerUsed: provider.name,
      isHostedFreeTier: isHostedFreeTierUsed,
      resolvedSha: activeSha,
      shaFallback: shaFallback || undefined,
      qualityWarning,
      contextMeta,
      contextSummary,
      limitations: baseLimitations.length > 0 ? baseLimitations : undefined,
      rateLimit: ghClient?.lastRateLimit
    });
  } catch (error: any) {
    const rawStatus = Number(error?.status || error?.response?.status);
    const status = [400, 401, 403, 404, 429].includes(rawStatus) ? rawStatus : 500;
    const safeError = sanitizeErrorMessage(redactSecret(error.message || "Failed to process question.", customApiKey));
    return NextResponse.json(
      { error: safeError },
      { status }
    );
  }
}
