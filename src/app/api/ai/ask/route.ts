import { NextRequest, NextResponse } from "next/server";
import {
  PromptBuilder,
  CitationValidator,
  createModelProvider,
  redactSecret,
  CodebaseKnowledgeBase,
  type AssistantLearningMode,
  type ConversationTurn
} from "@repopilot/ai";
import { ArchitectureAnalyzer } from "@repopilot/analysis";
import { generateMermaidDiagram } from "@/lib/mermaidGenerator";
import { retrieveGroundedCodeContext } from "@/lib/codeContextRetriever";
import { createServerGitHubClient } from "@/lib/resolveServerGitHubAuth";
import {
  validateGitHubOwner,
  validateGitHubRepo,
  validateGitRevision,
  validateFilePath,
  validateAiEndpoint,
  sanitizeErrorMessage
} from "@/lib/security";
import { enforceRateLimit, checkPayloadSize } from "@/lib/rateLimiter";
import type { SourceReference, IndexedSymbol } from "@repopilot/core";

function getPreRecordedSampleAnalysis(question: string, repoKey: string, budget: number) {
  const isFlask = /flask/i.test(repoKey);
  const isGin = /gin/i.test(repoKey);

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
    // Default to vercel/swr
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
    // 1. DoS Defense: Request body size cap (64 KB)
    const sizeCheck = checkPayloadSize(req, 65536);
    if (sizeCheck) return sizeCheck;

    // 2. IP Rate Limiting (10 req/min for compute-heavy ask endpoint)
    const rateCheck = await enforceRateLimit(req, "ai");
    if (!rateCheck.allowed && rateCheck.response) {
      return rateCheck.response;
    }

    // 3. Read headers for BYO Key & Provider
    customApiKey = req.headers.get("x-ai-key") || undefined;
    const headerProvider = req.headers.get("x-ai-provider") as any;
    const headerBaseUrl = req.headers.get("x-ai-base-url") || undefined;
    const headerModel = req.headers.get("x-ai-model") || undefined;

    const body = await req.json();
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
      contextOnly = false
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
    };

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
    if (!validateGitHubOwner(owner) || !validateGitHubRepo(repo)) {
      return NextResponse.json(
        { error: "Invalid repository identifier. Owner and repo must be alphanumeric." },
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

    if (sha && !validateGitRevision(sha)) {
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

    // 5. SSRF Protection: Validate baseUrl (skip external endpoint validation in deterministic offline or hosted env mode)
    if (!isExplicitOffline && !isExplicitHosted) {
      const endpointValidation = await validateAiEndpoint(baseUrl, { allowLoopbackOllama: isLocalOllama });
      if (!endpointValidation.valid) {
        return NextResponse.json(
          { error: endpointValidation.reason || "Invalid AI endpoint (SSRF defense)." },
          { status: 400 }
        );
      }
    }

    const { client: ghClient } = await createServerGitHubClient(req);
    let activeSha = sha && sha !== "undefined" && sha !== "null" ? sha : "HEAD";
    let tree;
    try {
      tree = await ghClient.fetchTree(owner, repo, activeSha);
    } catch (treeErr) {
      if (activeSha !== "HEAD") {
        activeSha = "HEAD";
        tree = await ghClient.fetchTree(owner, repo, "HEAD");
      } else {
        throw treeErr;
      }
    }

    // Quality check for models under 7B
    const isUnder7B = /(1\.5b|0\.5b|1b|3b)/i.test(model);
    const qualityWarning = isUnder7B
      ? "Selected model has under 7B parameters. For grounded multi-file reasoning, a 7B+ model (e.g., qwen2.5-coder:7b) is recommended."
      : undefined;

    // Fetch manifest if available
    const manifestFile = tree.find((f) => f.path.toLowerCase() === "package.json");
    let manifestContent: string | undefined;
    if (manifestFile) {
      try {
        manifestContent = await ghClient.fetchFileContent(owner, repo, activeSha, manifestFile.path);
      } catch {
        // ignore manifest fetch failure
      }
    }

    // Comprehensive query intent & repository knowledge analysis
    const analysis = CodebaseKnowledgeBase.analyzeQuery(question, tree, manifestContent);

    // Prompt injection edge case defense
    if (analysis.isInjectionAttempt) {
      return NextResponse.json({
        success: true,
        answer: CodebaseKnowledgeBase.generateDeterministicAnswer(question, analysis, `${owner}/${repo}`),
        citations: [],
        validatedCitations: [],
        confidence: "high",
        modelUsed: "security-sandbox",
        qualityWarning,
        limitations: ["Prompt injection pattern detected and neutralized."]
      });
    }

    // Negative component check (e.g. asking for Docker, DB, Tests when none exist)
    if (analysis.negativeAssertion) {
      return NextResponse.json({
        success: true,
        answer: CodebaseKnowledgeBase.generateDeterministicAnswer(question, analysis, `${owner}/${repo}`),
        citations: [],
        validatedCitations: [],
        confidence: "high",
        modelUsed: "deterministic-knowledge-base",
        qualityWarning,
        limitations: [analysis.negativeAssertion]
      });
    }

    // 6. Select Model Provider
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
    const boundedClientSymbols = Array.isArray(clientSymbols) ? clientSymbols.slice(0, 500) : [];
    const retrievalResult = await retrieveGroundedCodeContext({
      question,
      tree,
      ghClient,
      owner,
      repo,
      sha: activeSha,
      targetFilePath,
      tokenBudget: resolvedBudget,
      clientSymbols: boundedClientSymbols,
      manifestContent
    });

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
        qualityWarning,
        limitations: ["No matching files, symbols, or source lines found in repository revision."],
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

    const rawChunks = chunks;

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

    const systemContext = CodebaseKnowledgeBase.buildSystemContext(analysis.summary, `${owner}/${repo}`);
    const { systemPrompt, userPrompt } = PromptBuilder.buildGroundedPrompt(
      question,
      chunks,
      `${owner}/${repo}`,
      systemContext,
      {
        learningMode: resolvedLearningMode,
        conversationHistory
      }
    );

    const deterministicFallbackAnswer = CodebaseKnowledgeBase.generateDeterministicAnswer(
      question,
      analysis,
      `${owner}/${repo}`,
      chunks,
      {
        learningMode: resolvedLearningMode,
        matchedSymbols,
        codeHits
      }
    );

    // Browser-Direct Ollama Context Mode: returns verified context & prompt for client-side localhost execution
    if (contextOnly) {
      const fileContentsEntries: Record<string, string> = {};
      for (const [fp, content] of fileContentsMap.entries()) {
        fileContentsEntries[fp] = content;
      }
      return NextResponse.json({
        success: true,
        contextOnly: true,
        systemPrompt,
        userPrompt,
        chunks,
        citations,
        matchedSymbols,
        treePaths: tree.slice(0, 1500).map((f) => f.path),
        fileContents: fileContentsEntries,
        deterministicAnswer: deterministicFallbackAnswer,
        qualityWarning,
        contextMeta,
        contextSummary,
        rateLimit: ghClient.lastRateLimit
      });
    }

    // 9. Deterministic / Diagram / Offline / Fallback path
    if (!status.available) {
      const isDiagramRequest =
        resolvedLearningMode === "diagram" ||
        /mermaid|diagram|architecture|flowchart|structure|graph|3d/i.test(question);

      if (isDiagramRequest) {
        const summary = ArchitectureAnalyzer.analyze(tree);
        const graph = ArchitectureAnalyzer.generateGraph(tree, repo);
        const mermaidCode = generateMermaidDiagram(summary, graph, "system", `${owner}/${repo}`);

        const answer = `### GitHub-Compatible Mermaid Architecture Diagram

Here is the deterministic architecture diagram generated for **${owner}/${repo}**:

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
          qualityWarning,
          contextMeta,
          contextSummary,
          limitations: []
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
        confidence: "high",
        modelUsed: "deterministic-knowledge-base",
        qualityWarning,
        contextMeta,
        contextSummary,
        limitations: [fallbackReason]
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
      modelUsed: isHostedFreeTierUsed ? `${activeModel} (hosted-free-tier)` : model,
      providerUsed: provider.name,
      isHostedFreeTier: isHostedFreeTierUsed,
      qualityWarning,
      contextMeta,
      contextSummary,
      rateLimit: ghClient.lastRateLimit
    });
  } catch (error: any) {
    const safeError = sanitizeErrorMessage(redactSecret(error.message || "Failed to process question.", customApiKey));
    return NextResponse.json(
      { error: safeError },
      { status: 500 }
    );
  }
}
